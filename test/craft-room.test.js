import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createConnection } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { BLOCK, createPlayer, createWorld } from '@lowtolerance/taf/voxel';
import { CAP, createRoom, RECIPES } from '../examples/craft/room.js';
import { host } from '../examples/craft/host.js';

function fixture(inventory,commit=()=>{}) {
  const player=createPlayer(createWorld());
  const profiles=[{id:'one',inventory,player}];
  return {load:()=>({profiles,edits:[]}),commit};
}

test('all recipes check costs, limits and missing inputs before charging',()=>{
  for(const [i,{cost,output,amount}] of RECIPES.entries()) {
    const stock=Object.assign(Array(9).fill(0),cost);
    stock[output]=CAP-amount;
    const member=createRoom({store:fixture(stock)}).join('one');
    assert.deepEqual(member.craft(i),{output,amount});
    assert.equal(member.inventory[output],CAP);
    for(const id of Object.keys(cost)) assert.equal(member.inventory[id],0);
    stock[output]++;
    const full=createRoom({store:fixture(stock)}).join('one');
    assert.equal(full.craft(i).error,'Stack full');
    assert.deepEqual(full.inventory,stock);
    stock[output]=0;
    stock[Object.keys(cost).at(-1)]--;
    const short=createRoom({store:fixture(stock)}).join('one');
    assert.equal(short.craft(i).error,'Need materials');
    assert.deepEqual(short.inventory,stock);
  }
});

test('no item loss on denied edits, failed storage, or a blocked spawn',()=>{
  const full=Array(9).fill(0);
  full[BLOCK.CRYSTAL]=CAP;
  const room=createRoom({store:fixture(full)});
  const one=room.join('one');
  assert.throws(()=>room.join('one'),/already online/);
  assert.equal(one.edit('mine').error,'Stack full');
  assert.equal(one.edit('place',BLOCK.WOOD).error,'Empty stack');
  assert.deepEqual([...room.world.changes()],[]);
  one.leave();
  room.world.set(0,12,0,BLOCK.WOOD);
  const back=room.join('one');
  assert.equal(back.player.y,13);
  assert.deepEqual(back.inventory,full);
  assert.throws(()=>one.edit('mine'),/ended/);
  const stock=[0,0,4,0,0,0,0,0,1];
  const bad=createRoom({store:fixture(stock,()=>{throw Error('disk full');})});
  const miner=bad.join('one');
  assert.throws(()=>miner.edit('mine'),/disk full/);
  assert.throws(()=>miner.craft(0),/disk full/);
  assert.deepEqual([...bad.world.changes()],[]);
  assert.deepEqual(miner.inventory,stock);
  assert.throws(()=>miner.leave(),/disk full/);
  assert.equal(bad.online,0);
});

test('corrupt profiles and invalid block overrides fail before hosting',()=>{
  assert.throws(()=>createRoom({store:fixture([1])}),/Invalid saved player/);
  assert.throws(()=>createRoom({store:{load:()=>({edits:[[0,0,0,2]]})}}),/Invalid saved block/);
});

test('two loopback Telnet connections share live blocks and clean up on carrier loss',async t=>{
  const room=createRoom(), server=await host(room,0);
  const {port,address}=server.address();
  const sockets=[];
  t.after(async()=>{
    for(const socket of sockets) socket.destroy();
    await new Promise(resolve=>server.close(resolve));
  });
  assert.equal(address,'127.0.0.1');
  async function until(check) {
    const end=performance.now()+5000;
    while(!check()) {
      if(performance.now()>end) assert.fail('Telnet session timed out');
      await delay(10);
    }
  }
  async function join(name) {
    const socket=createConnection(port,address);
    sockets.push(socket);
    let bytes='';
    socket.on('data',data=>{bytes+=data.toString('latin1');});
    await once(socket,'connect');
    socket.write(Buffer.from([255,252,24,255,252,31]));
    await until(()=>bytes.includes('Local') && bytes.includes('(1-12)'));
    socket.write(name+'\r\n');
    await until(()=>bytes.includes('CRYSTAL'));
    return socket;
  }
  const a=await join('Orchid'), b=await join('Finch');
  assert.equal(room.online,2);
  a.write('f');
  await until(()=>room.world.get(0,12,4)===BLOCK.AIR);
  b.write('4e');
  await until(()=>room.world.get(0,12,4)===BLOCK.WOOD);
  b.destroy();
  a.write('q');
  await until(()=>room.online===0);
  const back=room.join('finch');
  assert.equal(back.inventory[BLOCK.WOOD],3);
  back.leave();
});
