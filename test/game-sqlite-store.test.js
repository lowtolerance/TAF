import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {execFileSync} from 'node:child_process';
import {openGameStore} from '@lowtolerance/taf/game/sqlite-store';

function fixture(t) {
  const directory=mkdtempSync(join(tmpdir(),'taf-game-store-'));
  const path=join(directory,'game.sqlite'),handles=new Set();
  function track(handle) { handles.add(handle); return handle; }
  t.after(()=>{
    for (const handle of handles) handle.close();
    rmSync(directory,{recursive:true,force:true});
  });
  return {path,open:options=>track(openGameStore(path,options)),raw:()=>track(new DatabaseSync(path))};
}

test('SQLite round-trips detached values, stored null and independent namespaces on restart',t=>{
  const {open}=fixture(t);
  const a=open(),b=open({namespace:'arcade/2'});
  const original={map:['光','x\0y'],coins:3};
  assert.equal(a.load('tide:1'),null);
  assert.ok(a.commit('tide:1',0,original));
  original.coins=42;
  assert.ok(a.commit('tide:2',0,null));
  assert.equal(b.load('tide:1'),null);
  assert.ok(b.commit('tide:1',0,'other'));
  a.close();
  a.close();
  assert.throws(()=>a.load('tide:1'),/closed/);
  assert.throws(()=>a.commit('tide:1',1,{}),/closed/);
  const c=open();
  const saved=c.load('tide:1');
  assert.deepEqual(saved,{version:1,value:{map:['光','x\0y'],coins:3}});
  assert.throws(()=>saved.value.map.push('extra'));
  assert.deepEqual(c.load('tide:2'),{version:1,value:null});
  assert.deepEqual(b.load('tide:1'),{version:1,value:'other'});
});

test('SQLite two writers cannot both create or replace the same version',t=>{
  const {open}=fixture(t);
  const a=open(),b=open();
  assert.equal(a.load('hold'),null);
  assert.equal(b.load('hold'),null);
  assert.ok(a.commit('hold',0,0));
  assert.equal(b.commit('hold',0,22),false);
  const first=a.load('hold'),second=b.load('hold');
  assert.ok(b.commit('hold',second.version,second.value+1));
  assert.equal(a.commit('hold',first.version,first.value+5),false);
  const retry=a.load('hold');
  assert.ok(a.commit('hold',retry.version,retry.value+5));
  assert.deepEqual(b.load('hold'),{version:3,value:6});
  assert.equal(a.commit('missing',4,99),false);
  assert.equal(b.load('missing'),null);
});

test('SQLite an acknowledged commit from a second process survives abrupt exit',t=>{
  const {path,open}=fixture(t);
  const host=open();
  assert.ok(host.commit('hold',0,'start'));
  const source=import.meta.resolve('@lowtolerance/taf/game/sqlite-store');
  const program=`
    import {openGameStore} from ${JSON.stringify(source)};
    const store=openGameStore(process.argv[1]);
    process.exit(store.commit('hold',1,'away')?0:1);
  `;
  execFileSync(process.execPath,['--input-type=module','--eval',program,path],{timeout:20000});
  assert.equal(host.commit('hold',1,'stale'),false);
  assert.deepEqual(host.load('hold'),{version:2,value:'away'});
});

test('SQLite writer timeout and a blocked COMMIT release all locks and roll back',t=>{
  const {open,raw}=fixture(t);
  const host=open({busyMs:5}),other=raw();
  other.exec('PRAGMA journal_mode=DELETE');
  assert.ok(host.commit('hold',0,'before'));
  other.exec('BEGIN IMMEDIATE');
  assert.throws(()=>host.commit('hold',1,'busy'),/locked|busy/i);
  assert.deepEqual(host.load('hold'),{version:1,value:'before'});
  other.exec('ROLLBACK');
  // A reader permits BEGIN IMMEDIATE and the UPDATE, but blocks COMMIT.
  other.exec('BEGIN; SELECT * FROM taf_game_store');
  assert.throws(()=>host.commit('hold',1,'partial'),/locked|busy/i);
  other.exec('ROLLBACK');
  assert.deepEqual(host.load('hold'),{version:1,value:'before'});
  assert.ok(host.commit('hold',1,'after'));
  assert.deepEqual(open().load('hold'),{version:2,value:'after'});
});

test('SQLite validates keys, quotas, input structure and versions without changing the save',t=>{
  const {open}=fixture(t);
  const host=open();
  assert.ok(host.commit('key',0,42));
  for (const name of ['',null,'a b','a\0b','v'.repeat(129),{},'a\n']) {
    assert.throws(()=>open({namespace:name}));
    assert.throws(()=>host.load(name));
    assert.throws(()=>host.commit(name,0,'x'));
  }
  for (const busyMs of [-1,5001,.5,Infinity]) assert.throws(()=>open({busyMs}));
  for (const expected of [-1,.5,Number.MAX_SAFE_INTEGER,NaN,'1']) assert.throws(()=>host.commit('key',expected,'x'));
  const cyclic={};
  cyclic.child=cyclic;
  let consulted=false;
  for (const next of [cyclic,[,1],Infinity,undefined,1n,JSON.parse('{"__proto__":1}'),
    {get id(){ consulted=true; return 7; }},{toJSON(){ consulted=true; return {}; }},
    'ü'.repeat(4*1024*1024)]) assert.throws(()=>host.commit('key',1,next));
  assert.equal(consulted,false);
  assert.deepEqual(host.load('key'),{version:1,value:42});
});

test('SQLite damaged records never silently become missing or get replaced',t=>{
  const {open,raw}=fixture(t);
  const host=open(),other=raw();
  host.commit('key',0,'ok');
  for (const damage of [Buffer.from('{'),Buffer.from('{"n":2,"n":3}'),Buffer.from('{"prototype":2}'),
    Buffer.from([34,0xff,34]),Buffer.from('1e400')]) {
    other.prepare('UPDATE taf_game_store SET value=?').run(damage);
    assert.throws(()=>host.load('key'),/record/);
    for (const expected of [0,1]) assert.throws(()=>host.commit('key',expected,'replacement'),/record/);
    assert.ok(damage.equals(other.prepare('SELECT value FROM taf_game_store').get().value));
    assert.equal(host.load('another'),null);
  }
});

test('SQLite rejects unrelated databases, altered schema and future formats without rewriting them',t=>{
  const {open,raw}=fixture(t);
  const db=raw();
  db.exec("CREATE TABLE existing(x); INSERT INTO existing VALUES('untouched')");
  assert.throws(()=>open(),/Incompatible/);
  assert.equal(db.prepare('SELECT x FROM existing').get().x,'untouched');
  assert.equal(db.prepare('PRAGMA application_id').get().application_id,0);
  db.exec('DROP TABLE existing');
  const host=open();
  host.commit('save',0,'here');
  db.exec('PRAGMA user_version=99');
  assert.throws(()=>open(),/Incompatible/);
  assert.throws(()=>host.load('save'),/Incompatible/);
  assert.throws(()=>host.commit('save',1,0),/Incompatible/);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,99);
  db.exec('PRAGMA user_version=1; CREATE TRIGGER wrong AFTER UPDATE ON taf_game_store BEGIN DELETE FROM taf_game_store; END');
  assert.throws(()=>host.commit('save',1,0),/Incompatible/);
  assert.throws(()=>open(),/Incompatible/);
  db.exec('DROP TRIGGER wrong');
  assert.deepEqual(host.load('save'),{version:1,value:'here'});
});
