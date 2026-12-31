import {createRoom} from '../examples/craft/room.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const sqlite = await import('node:sqlite').catch(error => {
  if (error.code !== 'ERR_UNKNOWN_BUILTIN_MODULE') throw error;
});
const {openStore} = sqlite ? await import('../examples/craft/store.js') : {};
const check = (name, fn) => test(name, {skip:sqlite ? false : 'Requires node:sqlite'}, t => {
  const dir = mkdtempSync(join(tmpdir(), 'taf-craft-'));
  const path = join(dir, 'sunspire.sqlite');
  const stores = [];
  t.after(() => {
    for (const store of stores) store.close();
    rmSync(dir, {recursive:true,force:true});
  });
  fn(seed => {
    const store = openStore(path, seed);
    stores.push(store);
    return store;
  }, path);
});

const alice = {
  id:'alice', inventory:[0,0,0,2,0,1,0,0,1],
  player:{x:-0.5,y:12,z:0.5,yaw:1,pitch:-0.2,grounded:true,vy:0},
};
const bob = {...alice,id:'bob',inventory:[0,0,2,0,0,0,0,0,0]};
const hole = [0,12,4,0], wall = [-17,47,-9,2];

check('durable edits distinguish mined air from undo and persist independent callers', open => {
  const seed = -Number.MAX_SAFE_INTEGER;
  const game = open(seed);
  assert.deepEqual(game.load(), {profiles:[],edits:[]});
  game.commit({...alice,edit:hole});
  game.commit({...bob,edit:wall});
  game.close();
  const restart = open(seed);
  assert.deepEqual(restart.load(), {profiles:[alice,bob],edits:[wall,hole]});
  const moved = {...alice,player:{...alice.player,x:8.25}};
  restart.commit(moved);
  restart.commit({...bob,edit:[...wall.slice(0,3),null]});
  restart.close();
  assert.deepEqual(open(seed).load(), {profiles:[moved,bob],edits:[hole]});
});

check('a failed block write rolls back the inventory and revision before retry', open => {
  const game = open();
  game.commit({...alice,edit:hole});
  assert.throws(() => game.commit({...alice,inventory:bob.inventory,edit:[2,0,4,2]}), /CHECK constraint/);
  assert.deepEqual(open().load(), {profiles:[alice],edits:[hole]});
  game.commit({...bob,edit:wall});
  assert.deepEqual(game.load(), {profiles:[alice,bob],edits:[wall,hole]});
});

check('a second host cannot overwrite a newer generation with a stale profile', open => {
  const first = open(), second = open();
  first.load();
  second.load();
  first.commit({...alice,edit:hole});
  assert.throws(() => second.commit({...bob,edit:wall}), /another process/);
  assert.deepEqual(second.load(), {profiles:[alice],edits:[hole]});
  second.commit(bob);
  assert.throws(() => first.commit(alice), /another process/);
  assert.deepEqual(first.load(), {profiles:[alice,bob],edits:[hole]});
});

check('wrong seeds and future save versions fail without replacing the original', (open,path) => {
  const store = open(47);
  store.commit({...alice,edit:hole});
  store.close();
  assert.throws(() => open(48), /seed/);
  const same = open(47);
  assert.deepEqual(same.load(), {profiles:[alice],edits:[hole]});
  same.close();
  const db = new sqlite.DatabaseSync(path);
  try {
    db.exec('PRAGMA user_version=999');
    assert.throws(() => open(47), /version/);
    assert.equal(db.prepare('PRAGMA user_version').get().user_version,999);
    assert.equal(db.prepare('SELECT id FROM profiles').get().id,'alice');
  } finally { db.close(); }
});

check('an unrelated SQLite database is never adopted as a save', (open,path) => {
  const db = new sqlite.DatabaseSync(path);
  try {
    db.exec('CREATE TABLE unrelated (value TEXT)');
    assert.throws(() => open(), /Unrecognized/);
    assert.deepEqual(db.prepare('SELECT name FROM sqlite_schema').all().map(row=>row.name),['unrelated']);
  } finally { db.close(); }
});

check('real room reopens after an interrupted session and preserves edits, recipes and positions',open=>{
  const disk=open(), room=createRoom({store:disk});
  const a=room.join('a'), b=room.join('b');
  assert.equal(a.edit('mine').block,8);
  assert.equal(a.craft(0).amount,4);
  assert.equal(a.edit('place',7).block,7);
  b.player.x=-2.5;
  b.leave();
  // Stop without a graceful exit from A. Accepted edits are already durable.
  disk.close();
  const again=createRoom({store:open()});
  const first=again.join('a'), second=again.join('b');
  assert.equal(second.player.x,-2.5);
  assert.equal(second.inventory[7],0);
  assert.equal(first.inventory[8],0);
  assert.equal(first.inventory[2],3);
  assert.equal(first.inventory[7],3);
  assert.deepEqual([...again.world.changes()],[[0,12,4,7]]);
  assert.equal(first.edit('mine').block,7);
  assert.equal(first.inventory[7],4);
  first.leave();
  second.leave();
});

check('V6 save upgrades atomically and restores the V7 clock, hunger and terrain', (open,path)=>{
  const db=new sqlite.DatabaseSync(path);
  try {
    db.exec(`PRAGMA application_id=0x54414643;
      PRAGMA user_version=1;
      CREATE TABLE world(slot INTEGER PRIMARY KEY,seed INTEGER,revision INTEGER);
      INSERT INTO world VALUES(1,42,3);
      CREATE TABLE profiles(id TEXT PRIMARY KEY,inventory TEXT,player TEXT);
      CREATE TABLE edits(x INTEGER,y INTEGER,z INTEGER,block INTEGER,PRIMARY KEY(x,y,z));
      INSERT INTO edits VALUES(0,12,4,0);`);
    db.prepare('INSERT INTO profiles VALUES (?,?,?)').run('alice',JSON.stringify(alice.inventory),JSON.stringify(alice.player));
    assert.throws(()=>open(41),/different seed/);
    assert.equal(db.prepare('PRAGMA user_version').get().user_version,1);
  } finally { db.close(); }
  const store=open(42);
  const first=createRoom({store,automatic:false,startSeconds:330});
  const a=first.join('alice');
  assert.deepEqual(a.inventory,alice.inventory);
  assert.equal(a.survival.health,10);
  assert.equal(first.world.get(0,12,4),0);
  for(let i=0;i<237;i++) first.advance();
  a.leave();
  store.close();
  const next=createRoom({store:open(42),automatic:false});
  const b=next.join('alice');
  assert.equal(next.sky.seconds,377.4);
  assert.equal(next.sky.phase,'Night');
  assert.deepEqual(b.survival,{health:10,food:9,rations:2,elapsed:12});
  assert.equal(b.player.x,-.5);
  assert.equal(next.world.get(0,12,4),0);
  b.eat();
  const recovered=createRoom({store:open(42),automatic:false});
  assert.deepEqual(recovered.join('alice').survival,{health:10,food:10,rations:1,elapsed:0});
});
