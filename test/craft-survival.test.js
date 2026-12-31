import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCK, createPlayer, createWorld } from '@lowtolerance/taf/voxel';
import { createRoom } from '../examples/craft/room.js';

const ticks=(room,n)=>{for(let i=0;i<n;i++) room.advance();};
function fixture({commit=()=>{},survival}={}) {
  const profile={id:'hunter',player:createPlayer(createWorld()),
    inventory:[0,0,4,4,4,4,2,0,0],survival};
  return createRoom({automatic:false,store:{load:()=>({edits:[],profiles:[profile]}),commit}});
}

test('world time advances once for eight callers, wraps at dawn, and stops when empty',()=>{
  const room=createRoom({automatic:false,startSeconds:359});
  const peers=Array.from({length:8},(_,i)=>room.join('p'+i));
  ticks(room,5);
  assert.equal(room.sky.seconds,360);
  assert.equal(room.sky.phase,'Night');
  assert.ok(room.wildlife.animals.some(a=>a.kind==='Briar'));
  ticks(room,1200);
  assert.equal(room.sky.phase,'Dawn');
  assert.equal(room.sky.seconds,0);
  assert.ok(room.wildlife.animals.every(a=>a.kind==='Mote'));
  for(const peer of peers) {
    assert.equal(peer.survival.health,10);
    assert.equal(peer.survival.food,5);
    peer.leave();
  }
  room.advance();
  assert.equal(room.sky.seconds,0);
});

test('starvation, ration crafting, healing and stock limits are authoritative',()=>{
  const room=fixture(), a=room.join('hunter');
  assert.ok(a.eat().error);
  assert.equal(a.survival.rations,2);
  assert.deepEqual(a.craft(4),{output:'Ration',amount:1});
  assert.equal(a.inventory[BLOCK.LEAF],0);
  assert.ok(a.craft(4).error);
  assert.equal(a.survival.rations,3);
  ticks(room,2250);
  assert.equal(a.survival.food,0);
  assert.equal(a.survival.health,10);
  ticks(room,50);
  assert.equal(a.survival.health,9);
  a.eat();
  assert.deepEqual(a.survival,{health:10,food:4,rations:2,elapsed:0});
  a.leave();
  const max=fixture({survival:{health:10,food:10,rations:99,elapsed:0}}).join('hunter');
  assert.equal(max.craft(4).error,'Stack full');
  assert.equal(max.inventory[BLOCK.LEAF],2);
  assert.throws(()=>fixture({survival:{health:11,food:10,rations:2,elapsed:0}}),/Invalid saved player/);
});

test('jumping is harmless, falling hurts, and a lethal hunt requires explicit safe respawn',()=>{
  const room=createRoom({automatic:false,startSeconds:480}), a=room.join('walker');
  for(let i=0;i<35;i++) a.move({jump:i===0},1/30);
  assert.equal(a.survival.health,10);
  Object.assign(a.player,{y:20,grounded:false});
  for(let i=0;i<40;i++) a.move({},1/30);
  assert.ok(a.survival.health<10 && a.survival.health>0);
  Object.assign(a.player,{y:5,z:-21.5});
  ticks(room,60);
  assert.equal(a.survival.health,0);
  const last={...a.player};
  a.move({forward:1},1/30);
  assert.deepEqual(a.player,last);
  for(const operation of [()=>a.edit('mine'),()=>a.craft(4),a.eat,a.strike])
    assert.equal(operation().error,'Respawn first');
  a.leave();
  const back=room.join('walker');
  assert.equal(back.survival.health,0);
  room.world.set(0,12,0,BLOCK.WOOD);
  assert.equal(back.respawn(),true);
  assert.equal(back.player.y,13);
  assert.equal(back.survival.health,10);
  assert.deepEqual(back.inventory,a.inventory);
  assert.equal(back.respawn(),false);
  back.leave();
});

test('one kill earns one reward, with no HP, inventory or loot loss on failed writes',()=>{
  let fail=true;
  const room=fixture({commit(){if(fail) throw Error('disk full');}});
  const a=room.join('hunter'), b=room.join('friend');
  a.player.yaw=b.player.yaw=Math.atan2(-2,3);
  assert.throws(()=>a.strike(),/disk full/);
  assert.throws(()=>a.craft(4),/disk full/);
  assert.equal(a.inventory[BLOCK.LEAF],2);
  assert.equal(a.survival.rations,2);
  assert.equal(room.wildlife.focus(a.player).hp,1);
  fail=false;
  assert.deepEqual(a.strike(),{kind:'Mote',killed:true,loot:1});
  assert.ok(b.strike().error);
  assert.equal(a.survival.rations,3);
  assert.equal(b.survival.rations,2);
  a.leave();
  b.leave();
});
