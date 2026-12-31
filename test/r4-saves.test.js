import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createInventory,exchangeItems} from '@lowtolerance/taf/game/inventory';
import {BLOCK,createPlayer,createWorld} from '@lowtolerance/taf/voxel';
import {CAP,createRoom,RECIPES} from '../examples/craft/room.js';

const {STONE,LEAF,SAND,CRYSTAL}=BLOCK;
const profile=(id='Finch')=>({id,player:createPlayer(createWorld()),
  inventory:[0,0,2,0,0,0,4,995,2],survival:{health:10,food:9,rations:98,elapsed:7}});
const roomFor=store=>createRoom({store,automatic:false});

// Use the G10 exchange as a replay oracle only. Each material has a dedicated
// stack and rations have their own slot in the saved survival record.
test('Craft replays all five exact-fit exchanges without publishing refused writes',()=>{
  assert.equal(CAP,999);
  for(const [index,recipe] of [...RECIPES,{cost:{[LEAF]:2},output:'Ration',amount:1}].entries()) {
    const {cost,output,amount}=recipe;
    const saved=profile();
    saved.inventory.fill(0);
    Object.assign(saved.inventory,cost);
    const food=output==='Ration';
    const cap=food ? 99 : 999;
    if(!food) saved.inventory[output]=cap-amount;
    const stock={...cost,[output]:cap-amount};
    const items=Object.fromEntries(Object.keys(stock).map(k=>[k,{stack:k==='Ration'?99:999}]));
    const bag=createInventory({items,containers:{bag:Object.keys(items).length},stock:{bag:stock}});
    const expected=exchangeItems(bag,'bag',{take:cost,give:{[output]:amount}});
    let accept=false,writes=0;
    const room=roomFor({load:()=>({edits:[],profiles:[saved]}),commit(){writes++;return accept;}});
    const member=room.join(saved.id);
    const before=structuredClone(saved);
    saved.inventory.fill(0);
    saved.survival.rations=0;
    assert.throws(()=>{member.inventory[STONE]=999;},TypeError);
    assert.throws(()=>{member.survival.rations=99;},TypeError);
    assert.throws(()=>member.craft(index),/save rejected/);
    assert.deepEqual(member.inventory,before.inventory);
    assert.deepEqual(member.survival,before.survival);
    accept=true;
    assert.deepEqual(member.craft(index),{output,amount});
    for(const key of Object.keys(items)) {
      const units=key==='Ration' ? member.survival.rations : member.inventory[key];
      assert.equal(units,expected.stock.bag[key]??0);
    }
    assert.equal(member.craft(index).error,'Stack full');
    assert.equal(writes,2);
  }
});

test('invalid or missing material counts and excess rations fail before admission',()=>{
  for(const damage of [p=>{delete p.inventory[LEAF];},p=>{p.inventory[STONE]=1000;},
    p=>{p.survival.rations=100;}]) {
    const saved=profile();
    damage(saved);
    assert.throws(()=>roomFor({load:()=>({edits:[],profiles:[saved]})}),/Invalid saved player/);
  }
});

test('a failed landing cannot save the new position without the health cost on leave',()=>{
  const saved=profile();
  Object.assign(saved.player,{y:12.1,vy:-20,grounded:false});
  let accept=false;
  const room=roomFor({load:()=>({edits:[],profiles:[saved]}),commit(){return accept;}});
  const first=room.join(saved.id);
  assert.throws(()=>first.move({},1/30),/save rejected/);
  assert.deepEqual(first.player,saved.player);
  assert.deepEqual(first.survival,saved.survival);
  accept=true;
  first.leave();
  const back=room.join(saved.id);
  back.move({},1/30);
  assert.equal(back.player.y,12);
  assert.equal(back.survival.health,7);
  back.move({},1/30);
  assert.equal(back.survival.health,7);
});

test('a room tick cannot overwrite a newer login when a peer reconnects mid-tick',()=>{
  const saved=profile();
  saved.survival.elapsed=224;
  const writes=[];
  const room=roomFor({load:()=>({edits:[],profiles:[saved]}),commit:p=>writes.push(p)});
  let member;
  room.join('observer',event=>{
    if(event!=='pulse') return;
    member.leave();
    member=room.join(saved.id);
    assert.equal(member.craft(4).amount,1);
  });
  member=room.join(saved.id);
  room.advance();
  assert.equal(writes.length,2);
  assert.equal(writes.at(-1).inventory[LEAF],2);
  assert.equal(writes.at(-1).survival.rations,99);
});

const sqlite=await import('node:sqlite').catch(error=>{
  if(error.code!=='ERR_UNKNOWN_BUILTIN_MODULE') throw error;
});
const {openStore}=sqlite ? await import('../examples/craft/store.js') : {};
function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'taf-r4-saves-'));
  const path=join(dir,'world.sqlite');
  const handles=[];
  t.after(()=>{
    for(const handle of handles) handle.close();
    rmSync(dir,{recursive:true,force:true});
  });
  function open() {
    const store=openStore(path);
    handles.push(store);
    return store;
  }
  const store=open();
  const db=new sqlite.DatabaseSync(path);
  handles.push(db);
  const revision=()=>db.prepare('SELECT revision FROM world').get().revision;
  return {store,open,db,revision};
}
const sql={skip:sqlite ? false : 'Requires node:sqlite'};

test('SQLite abort restores the last committed account, clock and terrain before retry',sql,t=>{
  const {store,open,db,revision}=fixture(t);
  const first=profile(),second=profile('finch');
  second.inventory[STONE]=19;
  store.commit({...first,dayTick:600,edit:[0,12,4,BLOCK.AIR]});
  store.commit(second);
  const room=roomFor(store);
  const a=room.join('Finch'),b=room.join('finch');
  const checkpoint=store.load();
  a.player.x=-2.5;
  room.advance();
  // Fail inside the actual transaction, after both the revision and profile changed.
  db.exec(`CREATE TRIGGER fail AFTER UPDATE ON profiles WHEN NEW.id='Finch'
    BEGIN SELECT RAISE(ABORT,'profile fault'); END`);
  for(const index of [0,4]) assert.throws(()=>a.craft(index),/profile fault/);
  assert.equal(revision(),2);
  assert.deepEqual(open().load(),checkpoint);
  assert.deepEqual(a.inventory,first.inventory);
  assert.equal(a.survival.rations,98);
  assert.equal(b.craft(0).amount,4);
  assert.equal(revision(),3);
  assert.throws(()=>a.leave(),/profile fault/);
  assert.throws(()=>a.craft(0),/ended/);
  assert.equal(room.online,1);
  const back=room.join('Finch');
  assert.deepEqual(back.player,first.player);
  assert.deepEqual(back.survival,first.survival);
  db.exec('DROP TRIGGER fail');
  assert.equal(back.craft(0).amount,4);
  assert.equal(back.craft(4).amount,1);
  assert.equal(revision(),5);
  store.close();
  const restored=roomFor(open());
  assert.equal(restored.sky.seconds,120.2);
  assert.deepEqual([...restored.world.changes()],[[0,12,4,BLOCK.AIR]]);
  const one=restored.join('Finch'),two=restored.join('finch');
  assert.deepEqual(one.inventory,[0,0,1,0,0,0,2,999,1]);
  assert.equal(one.survival.rations,99);
  assert.deepEqual(two.inventory,[0,0,18,0,0,0,4,999,1]);
  assert.equal(two.survival.rations,98);
  for(const index of [0,4]) assert.equal(one.craft(index).error,'Stack full');
  assert.equal(revision(),5);
});

test('ignored profile, mined block and undo writes never publish half an edit',sql,t=>{
  const {store,open,db,revision}=fixture(t);
  const room=roomFor(store),events=[];
  const a=room.join('a');
  room.join('b',event=>events.push(event));
  function ignore(operation,attempt,error) {
    db.exec(`CREATE TRIGGER skip BEFORE ${operation} BEGIN SELECT RAISE(IGNORE); END`);
    const before=open().load(),token=revision();
    const inventory=a.inventory,count=events.length;
    assert.throws(attempt,error);
    assert.equal(revision(),token);
    assert.deepEqual(open().load(),before);
    assert.deepEqual([...room.world.changes()],before.edits);
    assert.deepEqual(a.inventory,inventory);
    assert.equal(events.length,count);
    db.exec('DROP TRIGGER skip');
  }
  ignore('INSERT ON profiles',()=>a.edit('mine'),/profile write failed/);
  ignore('INSERT ON edits',()=>a.edit('mine'),/edit write failed/);
  assert.equal(a.edit('mine').block,CRYSTAL);
  ignore('DELETE ON edits',()=>a.edit('place',CRYSTAL),/edit removal failed/);
  assert.equal(a.edit('place',CRYSTAL).block,CRYSTAL);
  assert.equal(a.inventory[CRYSTAL],0);
  assert.equal(revision(),2);
  assert.deepEqual(events,['edit','edit']);
  assert.deepEqual(open().load().edits,[]);
});

test('a stale host cannot replay a paid recipe even with space and spare inputs',sql,t=>{
  const {store,open,revision}=fixture(t);
  const saved=profile();
  saved.inventory[SAND]=0;
  store.commit(saved);
  const writer=roomFor(store).join(saved.id),stale=roomFor(open()).join(saved.id);
  assert.equal(writer.craft(0).amount,4);
  assert.throws(()=>stale.craft(0),/another process/);
  assert.throws(()=>stale.leave(),/another process/);
  assert.deepEqual(stale.inventory,saved.inventory);
  assert.deepEqual(roomFor(open()).join(saved.id).inventory,[0,0,1,0,0,0,4,4,1]);
  assert.equal(revision(),2);
});
