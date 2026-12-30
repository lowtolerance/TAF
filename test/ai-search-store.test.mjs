import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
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
