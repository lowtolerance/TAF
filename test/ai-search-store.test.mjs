import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {createSearchIndex} from '@lowtolerance/taf/ai/search';
import {createInvocation} from '@lowtolerance/taf/host';
import {createSettings,sqliteSettings} from '@lowtolerance/taf/settings';
import {createSearchStore} from '../src/ai/search-store.js';

const {DatabaseSync} = await import('node:sqlite').catch(error=>{
  if (error.code !== 'ERR_UNKNOWN_BUILTIN_MODULE') throw error;
  return {};
});
const key = {tenant:'test',app:'mail',owner:'reader',id:'item:1'};
const shared = {...key,owner:''};
const data = {kind:'document',title:'Jazz',text:'A songbook',model:'example',vectors:[[1,0],[0,1]]};
const keyword = {kind:'message',title:'Reminder',text:'Doors open at six',model:null,vectors:null};
const conflict = {code:'SEARCH_CONFLICT'};

for (const disk of [false,true]) test((disk?'SQLite':'memory')+' index separates callers and discards stale writes',t=>{
  if (disk && !DatabaseSync) return t.skip('Requires node:sqlite');
  const db = disk ? new DatabaseSync(':memory:') : undefined;
  if (db) t.after(()=>db.close());
  const store = createSearchStore(db);
  const alice = {...key,owner:'alice'};
  const otherApp = {...key,app:'forum'};
  const otherTenant = {...key,tenant:'other'};
  assert.equal(store.revision(key),0);
  assert.equal(store.reserve(key),0);
  assert.equal(store.get(key),undefined);
  for (const scope of [alice,otherApp,otherTenant,shared]) assert.equal(store.put(scope,0,keyword),1);
  assert.equal(store.put(key,0,data),1);
  assert.throws(()=>store.put(key,0,keyword),conflict);
  assert.equal(store.reserve(key),1);
  const rows = store.list(key.tenant,key.app,key.owner);
  assert.deepEqual(rows.map(r=>r.owner).sort(),['','reader']);
  assert.equal(rows.every(r=>r.tenant === key.tenant && r.app === key.app),true);
  rows.find(row=>row.owner).vectors[0][0] = 100;
  assert.deepEqual(store.get(key),{...key,...data,revision:1});
  assert.equal(store.put(key,1,keyword),2);
  assert.equal(store.get(key).vectors,null);
  assert.equal(store.remove(key),true);
  assert.equal(store.remove(key),false);
  assert.equal(store.get(key),undefined);
  assert.equal(store.revision(key),4);
  assert.throws(()=>store.put(key,2,data),conflict);
  const vacant = {...key,id:'vacant'};
  assert.equal(store.remove(vacant),false);
  assert.throws(()=>store.put(vacant,0,data),conflict);
  const pending = {...key,id:'first'};
  const reserved = store.reserve(pending);
  assert.equal(store.put(key,4,data),5);
  assert.equal(store.clear(key.tenant,key.app,key.owner),1);
  assert.equal(store.revision(key),6);
  assert.equal(store.get(key),undefined);
  assert.throws(()=>store.put(pending,reserved,data),conflict);
  assert.equal(store.clear(key.tenant,key.app,key.owner),0);
  for (const scope of [alice,otherApp,otherTenant,shared]) assert.deepEqual(store.get(scope),{...scope,...keyword,revision:1});
});

test('SQLite refuses to start embedding without a durable reservation',async t=>{
  if (!DatabaseSync) return t.skip('Requires node:sqlite');
  const database = new DatabaseSync(':memory:');
  t.after(()=>database.close());
  const host = createInvocation({tenant:key.tenant,app:key.app,user:key.owner,generation:1});
  t.after(host.dispose);
  let calls = 0;
  const index = createSearchIndex({database,enabled:true,provider:{id:'test',embed(){calls++;return [1,0];}}});
  const writer = index.writer(host.identity);
  database.exec('CREATE TRIGGER skip_insert BEFORE INSERT ON taf_ai_search BEGIN SELECT RAISE(IGNORE); END');
  await assert.rejects(writer.put({id:key.id,kind:'document',title:'Guide',text:'Open at noon'}),conflict);
  assert.equal(calls,0);
  assert.equal(writer.clear(),0);
});

for (const state of ['live','reserved','removed']) test('SQLite clear rolls back an ignored '+state+' row before retry',async t=>{
  if (!DatabaseSync) return t.skip('Requires node:sqlite');
  const database = new DatabaseSync(':memory:');
  t.after(()=>database.close());
  const host = createInvocation({tenant:key.tenant,app:key.app,user:key.owner,generation:1});
  t.after(host.dispose);
  const pending = Promise.withResolvers();
  const index = createSearchIndex({database,enabled:true,provider:{id:'slow',embed:()=>pending.promise}});
  const writer = index.writer(host.identity);
  const search = index.open(host.identity,{semantic:false});
  const doc = {id:key.id,kind:'document',title:'Guide',text:'Open at noon'};
  const second = {...doc,id:'item:2'};
  await writer.put(doc,{semantic:false});
  if (state==='live') await writer.put(second,{semantic:false});
  if (state==='removed') writer.remove(second.id);
  const {hits} = await search.query('noon');
  database.exec(`CREATE TRIGGER skip_row BEFORE UPDATE ON taf_ai_search
    WHEN OLD.id='item:2' AND NEW.payload IS NULL BEGIN SELECT RAISE(IGNORE); END;`);
  const delayed = writer.put(second).catch(error=>error.code);
  database.exec('BEGIN');
  assert.throws(()=>writer.clear(),conflict);
  for (const hit of hits) assert.equal(search.resolve(hit),hit);
  assert.deepEqual((await search.query('noon')).hits,hits);
  database.exec('DROP TRIGGER skip_row');
  assert.equal(writer.clear(),state==='live' ? 2 : 1);
  database.exec('COMMIT');
  pending.resolve([1,0]);
  assert.equal(await delayed,conflict.code);
  assert.deepEqual((await search.query('noon')).hits,[]);
  assert.equal(writer.clear(),0);
});

for (const disk of [false,true]) test((disk?'SQLite':'memory')+' hit stays stale after same-ID replacement or reinsertion',async t=>{
  if (disk && !DatabaseSync) return t.skip('Requires node:sqlite');
  const database = disk ? new DatabaseSync(':memory:') : undefined;
  if (database) t.after(()=>database.close());
  const host = createInvocation({tenant:key.tenant,app:key.app,user:key.owner,generation:1});
  t.after(host.dispose);
  const index = createSearchIndex({database});
  const writer = index.writer(host.identity), search = index.open(host.identity);
  const doc = {id:key.id,kind:'document',title:'Guide',text:'Open at noon'};
  await writer.put(doc);
  for (const change of ['replace','remove','clear']) {
    const [hit] = (await search.query('noon')).hits;
    assert.equal(search.resolve(hit),hit);
    if (change==='remove') writer.remove(doc.id);
    if (change==='clear') writer.clear();
    await writer.put(doc);
    const [fresh] = (await search.query('noon')).hits;
    assert.deepEqual(fresh,hit);
    assert.equal(search.resolve(hit),undefined);
    assert.equal(search.resolve(fresh),fresh);
  }
});

test('SQLite peers, restart, host transactions and settings coexist',t=>{
  if (!DatabaseSync) return t.skip('Requires node:sqlite');
  const dir = mkdtempSync(join(tmpdir(),'taf-search-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file = join(dir,'search.db');
  const db = new DatabaseSync(file);
  const peer = new DatabaseSync(file);
  const scope = {tenant:key.tenant,app:key.app,user:key.owner};
  try {
    createSettings({adapter:sqliteSettings(db)}).open(scope).update(1,()=>({display:'compact'}));
    const a = createSearchStore(db), b = createSearchStore(peer);
    const first = a.reserve(key);
    b.clear(key.tenant,key.app,key.owner);
    assert.throws(()=>a.put(key,first,data),conflict);
    const before = b.reserve(key);
    a.put(key,before,data);
    assert.throws(()=>b.put(key,before,keyword),conflict);
    b.put(shared,0,keyword);
    db.exec('BEGIN');
    a.clear(key.tenant,key.app,key.owner);
    db.exec('ROLLBACK');
    assert.equal(b.get(key).title,data.title);
    a.remove(shared);
  } finally {
    db.close();
    peer.close();
  }
  const fresh = new DatabaseSync(file);
  try {
    const index = createSearchStore(fresh);
    assert.deepEqual(index.get(key),{...key,...data,revision:2});
    assert.equal(index.get(shared),undefined);
    assert.equal(index.revision(shared),2);
    assert.deepEqual(createSettings({adapter:sqliteSettings(fresh)}).open(scope).read().data,{display:'compact'});
  } finally { fresh.close(); }
});

test('stored content cannot be reassigned by swapping the payload of another caller',t=>{
  if (!DatabaseSync) return t.skip('Requires node:sqlite');
  const db = new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const store = createSearchStore(db);
  store.put(key,0,data);
  store.put(shared,0,keyword);
  db.exec("UPDATE taf_ai_search SET payload=(SELECT payload FROM taf_ai_search WHERE owner='reader') WHERE owner=''");
  assert.throws(()=>store.list(key.tenant,key.app,'anyone'),{message:'Invalid search record'});
  assert.throws(()=>store.get(shared),{message:'Invalid search record'});
  db.exec("UPDATE taf_ai_search SET payload='private malformed payload' WHERE owner=''");
  assert.throws(()=>store.get(shared),{message:'Invalid search record'});
  assert.equal(store.remove(shared),true);
  assert.deepEqual(store.list(key.tenant,key.app,'anyone'),[]);
});
