import test from 'node:test';
import assert from 'node:assert/strict';
import {createGameServer,createGameReplica,createMatchmaker,replayGame} from '@lowtolerance/taf/game/multiplayer';

const rules={
  game:'arena/1',capacity:2,historyTicks:3,perTick:2,reconnectTicks:2,
  initial:{entities:[{id:1,x:0,y:0},{id:2,x:3,y:0}],meta:{hits:0,private:'host'}},
  validate:v=>['move','tag'].includes(v),
  update(state,{commands,at}) {
    const entities=state.entities.map(e=>({...e}));
    const meta={...state.meta};
    for (const {player,seen,data} of commands) {
      if (data==='move') entities[player-1].x++;
      if (data==='tag' && at(seen).entities[1].x===3) meta.hits++;
    }
    return {entities,meta};
  },
};

test('headless authority orders inputs, rewinds a tag and independently replays every tick',()=>{
  const room=createGameServer(rules);
  const a=room.join('a'), b=room.join('b'), live=[];
  assert.ok(b.input(1,'move'));
  assert.ok(a.input(1,'move'));
  assert.ok(a.input(2,'move'));
  assert.equal(a.input(3,'move'),false);
  live.push(room.step());
  assert.equal(a.processed,2);
  assert.equal(b.processed,1);
  assert.equal(room.state.entities[1].x,4);
  assert.ok(a.input(3,'tag',0));
  live.push(room.step());
  assert.equal(room.state.meta.hits,1);
  assert.equal(room.state.entities[1].x,4);
  for (let i=0;i<2;i++) live.push(room.step());
  assert.equal(room.at(0),null);
  assert.equal(a.input(4,'tag',0),false);
  assert.equal(a.input(4,'tag',5),false);
  const save=JSON.parse(JSON.stringify(room.recordingData()));
  assert.deepEqual(save.frames[0].commands.map(c=>c.player),[1,1,2]);
  room.close();
  const rebuilt=[];
  const final=replayGame(save,{...rules,onFrame:s=>rebuilt.push(s)});
  assert.deepEqual(rebuilt,live);
  assert.deepEqual(final,live.at(-1));
  assert.throws(()=>replayGame(save,{...rules,game:'arena/2'}));
  save.frames[1].commands[0].sequence=2;
  assert.throws(()=>replayGame(save,rules));
});

test('seats stay bound to a host principal across disconnects and revoke stale handles',()=>{
  const room=createGameServer(rules);
  const a=room.join('a'), b=room.join('b');
  assert.equal(room.join('a'),null);
  assert.equal(room.resume('a'),null);
  assert.ok(a.input(1,'move'));
  assert.ok(a.disconnect());
  assert.equal(a.input(2,'move'),false);
  assert.equal(room.join('c'),null);
  assert.equal(room.resume('unknown'),null);
  room.step();
  const again=room.resume('a');
  assert.equal(again.id,a.id);
  assert.equal(again.next,2);
  assert.equal(again.processed,1);
  assert.equal(again.read().base,0);
  assert.equal(a.leave(),false);
  assert.equal(a.read(),null);
  assert.ok(b.disconnect());
  room.step();
  room.step();
  assert.equal(room.resume('b'),null);
  assert.equal(room.players,1);
  assert.equal(room.join('c').id,3);
  room.close();
  assert.equal(again.active,false);
  assert.equal(room.join('d'),null);
  assert.throws(()=>room.step());
});

test('a delayed spectator receives filtered historical metadata and cannot move a player',()=>{
  const room=createGameServer({...rules,spectatorDelay:2,spectators:1,
    include:(viewer,e)=>e.id===(viewer.spectator?1:viewer.id),
    describe:(viewer,s)=>({hits:s.meta.hits})});
  const a=room.join('a'), observer=room.join('o',{spectator:true});
  assert.equal(room.join('o2',{spectator:true}),null);
  assert.equal(observer.input(1,'move'),false);
  assert.equal(observer.read(),null);
  a.input(1,'move');
  room.step();
  assert.equal(observer.read(),null);
  room.step();
  const client=createGameReplica(),packet=observer.read();
  assert.ok(client.apply(packet));
  assert.deepEqual(client.state,{tick:0,entities:[{id:1,x:0,y:0}],meta:{hits:0}});
  assert.ok(observer.ack(packet.revision));
  room.step();
  assert.ok(client.apply(observer.read()));
  assert.equal(client.state.entities[0].x,1);
  observer.resync();
  assert.equal(observer.read().base,0);
  assert.ok(observer.disconnect());
  assert.equal(room.spectators,0);
});

test('bad inputs, reentrant updates and failed ticks never consume a sequence twice',()=>{
  let broken=true;
  const room=createGameServer({...rules,update:(s,f)=>{
    assert.throws(()=>room.step());
    if (broken) throw Error('simulation');
    return rules.update(s,f);
  }});
  const player=room.join('p');
  for (const value of ['other',NaN,'x'.repeat(4097),{},()=>1,{get key(){assert.fail();}}])
    assert.equal(player.input(1,value),false);
  assert.equal(player.input(2,'move'),false);
  assert.equal(player.next,1);
  assert.ok(player.input(1,'move'));
  assert.equal(player.input(1,'move'),false);
  assert.throws(()=>room.step(),/simulation/);
  assert.equal(player.processed,0);
  assert.equal(room.state.tick,0);
  broken=false;
  assert.equal(room.step().entities[0].x,1);
  assert.equal(player.processed,1);
  assert.equal(room.step().entities[0].x,1);
});

test('recording exhaustion is explicit, live state is immutable and inputs are copied',()=>{
  const room=createGameServer({...rules,recordBytes:320,validate:undefined,
    update:(s,{commands})=>({entities:s.entities,meta:commands[0]?.data??null})});
  const input={text:'é'.repeat(120)};
  assert.ok(room.join('p').input(1,input));
  input.text='edited';
  assert.equal(room.step().meta.text.length,120);
  assert.equal(room.recording,false);
  assert.equal(room.recordingData(),null);
  assert.throws(()=>{room.state.meta.text='tamper';});
  assert.equal(room.step().tick,2);
});

test('ready lobbies match by mode and arrival, retaining unready and unmatched players',()=>{
  const q=createMatchmaker({size:3,minimum:2,capacity:5});
  for (const id of ['a','b','c','d','e']) assert.ok(q.join(id,id==='b'?'duel':'raid'));
  assert.equal(q.join('z'),false);
  assert.equal(q.join('a','duel'),false);
  for (const id of ['a','b','d','e']) q.ready(id);
  assert.equal(q.take('duel'),null);
  q.ready('d',false);
  assert.deepEqual(q.take('raid'),['a','e']);
  q.leave('c');
  assert.equal(q.size,2);
  assert.ok(q.join('z','duel'));
  q.ready('z');
  assert.deepEqual(q.take('duel'),['b','z']);
});

test('replays enforce live command quotas per player and reject unauthorised fields',()=>{
  const room=createGameServer({...rules,perTick:1});
  const a=room.join('first');
  room.join('second');
  a.input(1,'move');
  room.step();
  const save=structuredClone(room.recordingData());
  const commands=save.frames[0].commands;
  commands.push({...commands[0],sequence:2});
  assert.throws(()=>replayGame(save,rules),/quota/);
  commands.pop();
  commands[0].secret=42;
  assert.throws(()=>replayGame(save,rules));
});

test('recordings use UTF-8 byte limits and input copies reject inherited serializers',()=>{
  const room=createGameServer({...rules,validate:undefined,recordBytes:3600,
    update:(s,{commands})=>({entities:s.entities,meta:commands.length})});
  const a=room.join('a');
  let called=false;
  class Wrapped extends Array { toJSON(){ called=true; return 'move'; } }
  assert.equal(a.input(1,new Wrapped()),false);
  assert.equal(called,false);
  assert.ok(a.input(1,Array(1500).fill(0)));
  const state=room.step();
  const save=room.recordingData();
  assert.ok(Buffer.byteLength(JSON.stringify(save))<=3600);
  assert.deepEqual(replayGame(save,{game:rules.game,
    update:(s,{commands})=>({entities:s.entities,meta:commands.length})}),state);
});
