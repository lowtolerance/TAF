import test from 'node:test';
import assert from 'node:assert/strict';
import {createGameStream,createGameReplica,createPredictor,createGameChannel}
  from '@lowtolerance/taf/game/multiplayer';

const wire=x=>JSON.parse(JSON.stringify(x));
const size=x=>Buffer.byteLength(JSON.stringify(x));
const row=(id,x=id,y=3)=>({id,x,y,team:id%2,gear:{items:['key',id]}});
const snap=(tick,...entities)=>({tick,entities,meta:{score:tick}});

test('interest is independent across streams and hidden entities disappear during interpolation',()=>{
  const odd=createGameStream(),all=createGameStream();
  const local=createGameReplica(), spectator=createGameReplica({streamId:all.streamId});
  const first=snap(3,row(3),row(1),row(2));
  const packet=odd.publish(first,e=>e.team===1);
  assert.equal(packet.base,0);
  assert.deepEqual(packet.entities.map(e=>e.id),[3,1]);
  assert.equal(spectator.apply(packet),false);
  assert.ok(spectator.apply(all.publish(first)));
  first.entities[0].gear.items[0]='new';
  first.meta.score=500;
  assert.equal(packet.entities[0].gear.items[0],'key');
  assert.equal(packet.meta.score,3);
  assert.throws(()=>packet.entities[0].gear.items.push('old'));
  assert.ok(local.apply(wire(packet)));
  assert.ok(odd.ack(local.revision));
  assert.deepEqual(local.state.entities.map(e=>e.id),[1,3]);
  const second=odd.publish(snap(4,row(1,7),row(2),row(3)),e=>e.id<3);
  assert.deepEqual(second.removed,[3]);
  assert.deepEqual(second.entities,[row(2)]);
  assert.deepEqual(second.moves,[[1,7,3]]);
  assert.ok(local.apply(wire(second)));
  assert.deepEqual(local.interpolate(.5),snap(4,row(1,4),row(2)));
  assert.deepEqual(local.interpolate(0),snap(4,row(1),row(2)));
  assert.equal(local.interpolate(1),local.state);
  assert.throws(()=>local.interpolate(-.1));
  assert.throws(()=>local.interpolate(Infinity));
  assert.equal(spectator.state.entities.length,3);
  assert.equal(spectator.apply(second),false);
});

test('position deltas carry 3D motion and use complete rows for attribute changes',()=>{
  const stream=createGameStream(), replica=createGameReplica();
  const full=stream.publish(snap(0,{...row(1),z:0},row(2),row(3)));
  assert.ok(replica.apply(full));
  stream.ack(full.revision);
  const changed={...row(2),gear:{items:['star']}};
  const delta=stream.publish(snap(1,{...row(1,5),z:6},changed,row(3)));
  assert.deepEqual(delta.moves,[[1,5,3,6]]);
  assert.deepEqual(delta.entities,[changed]);
  assert.ok(size(delta)<size(full));
  assert.ok(replica.apply(wire(delta)));
  assert.deepEqual(replica.interpolate(.25),snap(1,{...row(1,2),z:1.5},changed,row(3)));
  assert.equal(replica.state.entities[0].z,6);
  assert.ok(stream.ack(replica.revision));
  const flat=stream.publish(snap(1,row(1),changed,row(3)));
  assert.deepEqual(flat.entities,[row(1)]);
  assert.deepEqual(flat.moves,[]);
  assert.ok(replica.apply(flat));
  assert.deepEqual(replica.state,snap(1,row(1),changed,row(3)));
});

test('lost packets and lost ACKs never make the last sent frame the baseline',()=>{
  const stream=createGameStream({capacity:3}), replica=createGameReplica({capacity:3});
  const frame=n=>stream.publish(snap(n,row(1,n),row(2)));
  const first=frame(0);
  assert.ok(replica.apply(first));
  assert.ok(stream.ack(first.revision));
  const lost=frame(1);
  const accepted=frame(2);
  assert.equal(accepted.base,first.revision);
  assert.ok(replica.apply(accepted));
  assert.equal(replica.apply(lost),false);
  const after=frame(3);
  assert.equal(after.base,first.revision);
  assert.ok(replica.apply(wire(after)));
  assert.deepEqual(replica.state,snap(3,row(1,3),row(2)));
  assert.equal(stream.ack(999),false);
  assert.equal(stream.ack(first.revision),false);
  const fresh=frame(4);
  assert.equal(fresh.base,0);
  assert.ok(replica.apply(fresh));
  assert.ok(stream.ack(replica.revision));
  assert.equal(stream.ack(accepted.revision),false);
  replica.reset();
  assert.equal(replica.state,null);
  assert.equal(replica.interpolate(.5),null);
  assert.equal(replica.apply(first),false);
  assert.equal(replica.apply(frame(5)),false);
  stream.reset();
  assert.equal(stream.ack(fresh.revision),false);
  const restart=frame(6);
  assert.equal(restart.base,0);
  assert.ok(replica.apply(restart));
  assert.equal(replica.interpolate(.25),replica.state);
  assert.equal(replica.revision,7);
});

test('host and client reject malformed changes atomically and never invoke accessors',()=>{
  const stream=createGameStream(), replica=createGameReplica();
  let hits=0;
  const trap={get x(){ hits++; return 4; }};
  const one=stream.publish(snap(3,row(1),row(2)));
  assert.ok(replica.apply(one));
  stream.ack(1);
  for (const bad of [snap(2),snap(4,row(1),row(1)),snap(4,row(0)),snap(4,trap),
    snap(4,row(1,NaN)),snap(4,{...row(2),z:Infinity}),snap(4,{...row(1),tool:undefined}),
    snap(4,{...row(1),gear:JSON.parse('{"__proto__":42}')}),snap(4,...Array.from({length:4097},(_,i)=>row(i+1)))])
    assert.throws(()=>stream.publish(bad));
  assert.throws(()=>stream.publish(snap(4,row(1)),async()=>true));
  assert.throws(()=>stream.publish(snap(4,row(1)),()=>{
    assert.equal(stream.ack(1),false);
    assert.throws(()=>stream.reset());
    stream.publish(snap(5));
    return true;
  }));
  assert.equal(stream.revision,1);
  const delta=stream.publish(snap(4,row(1,2)));
  const before=replica.state;
  for (const bad of [null,undefined,{},trap,{...delta,streamId:'wrong'},
    {...delta,tick:0},{...delta,base:3},{...delta,removed:[1]},
    {...delta,removed:[2,2]},{...delta,removed:[9]},
    {...delta,entities:[row(1)]},{...delta,moves:[[6,1,2]]},
    {...delta,moves:[[1,2,3,4]]},{...delta,moves:[[1,3,4],[1,1,2]]},
    {...delta,meta:{bad:trap}},{...delta,meta:{bad:new Date()}}]) {
    assert.equal(replica.apply(bad),false);
    assert.equal(replica.revision,1);
    assert.equal(replica.state,before);
  }
  assert.equal(hits,0);
  assert.ok(replica.apply(delta));
  assert.deepEqual(replica.state,snap(4,row(1,2)));
  for (const capacity of [0,65,2.5]) {
    assert.throws(()=>createGameReplica({capacity}));
    assert.throws(()=>createGameStream({capacity}));
  }
});

test('reassembly enforces a whole snapshot budget across small additions',()=>{
  const stream=createGameStream(),replica=createGameReplica();
  const item={...row(1),art:'a'.repeat(600000)};
  const first=stream.publish(snap(0,item));
  assert.ok(replica.apply(first));
  const bad={...first,base:1,revision:2,tick:1,entities:[{...item,id:2}]};
  assert.equal(replica.apply(bad),false);
  assert.equal(replica.revision,1);
  assert.throws(()=>stream.publish(snap(1,item,{...item,id:2})));
});

test('lossy streams converge across camera changes, delayed ACKs and stale packets',()=>{
  const stream=createGameStream({capacity:6}), replica=createGameReplica({capacity:4});
  const inFlight=[];
  for (let tick=0;tick<120;tick++) {
    const rows=Array.from({length:40},(_,i)=>row(i+1,(i*3+tick)%64,i%7));
    const include=e=>e.x<=tick%13+20;
    const packet=stream.publish(snap(tick,...rows),include);
    if (tick%5===0) inFlight.push(packet);
    else if (replica.apply(wire(packet))) {
      assert.deepEqual(replica.state,snap(tick,...rows.filter(include)));
      if (tick%4===1) stream.ack(replica.revision);
      if (tick%8===1 && inFlight.length) assert.equal(replica.apply(inFlight.shift()),false);
    }
  }
  stream.reset();
  assert.ok(replica.apply(stream.publish(snap(120,row(2)))));
  assert.deepEqual(replica.state,snap(120,row(2)));
});

test('prediction restores authoritative position and replays only unsettled inputs',()=>{
  const visited=[];
  const initial={x:0};
  const predictor=createPredictor({initial,capacity:2,sequence:10,step:(state,input,sequence)=>{
    assert.ok(Object.isFrozen(state) && Object.isFrozen(input));
    visited.push(sequence);
    return {x:state.x+input.dx};
  }});
  initial.x=42;
  const input={dx:3};
  assert.ok(predictor.predict(11,{dx:2}));
  assert.ok(predictor.predict(12,input));
  input.dx=99;
  assert.equal(predictor.state.x,5);
  assert.equal(predictor.predict(13,{dx:4}),false);
  assert.equal(predictor.reconcile(13,{x:100}),false);
  assert.ok(predictor.reconcile(11,{x:1}));
  assert.equal(predictor.pending,1);
  assert.equal(predictor.state.x,4);
  assert.deepEqual(visited,[11,12,12]);
  assert.equal(predictor.predict(12,{dx:10}),false);
  assert.equal(predictor.reconcile(10,{x:10}),false);
  assert.ok(predictor.predict(13,{dx:1}));
  assert.ok(predictor.reconcile(13,{x:3}));
  assert.equal(predictor.pending,0);
  assert.equal(predictor.state.x,3);
});

test('a broken reducer or oversized input cannot partially commit a prediction',()=>{
  const predictor=createPredictor({initial:0,step:(state,input)=>{
    assert.equal(predictor.predict(5,0),false);
    if (state===10) throw Error('invalid state');
    return state+input;
  }});
  assert.ok(predictor.predict(1,1));
  assert.ok(predictor.predict(2,2));
  assert.throws(()=>predictor.reconcile(1,10),/invalid state/);
  assert.equal(predictor.pending,2);
  assert.equal(predictor.state,3);
  assert.throws(()=>predictor.predict(3,'É'.repeat(3000)));
  assert.throws(()=>predictor.predict(3,NaN));
  assert.ok(predictor.predict(3,5));
  assert.equal(predictor.state,8);
});

test('reliable FIFO retries unacked messages, disposable cues expire on flush and stale arrivals',()=>{
  const a=createGameChannel({capacity:2}),b=createGameChannel({capacity:2});
  const cue=name=>a.send(name,{reliable:false});
  const payload={notice:'ready'};
  assert.equal(a.send(payload),1);
  payload.notice='late mutation';
  cue('lost');
  const dropped=a.flush();
  assert.equal(a.send('begin'),2);
  assert.equal(a.send('full'),0);
  cue('obsolete'); cue('one'); cue('two');
  const arrived=a.flush();
  assert.deepEqual(b.receive(wire(arrived)),[{notice:'ready'},'begin','one','two']);
  assert.deepEqual(b.receive(dropped),[]);
  assert.deepEqual(b.receive(a.flush()),[]);
  assert.equal(a.pending,2);
  assert.ok(b.send('reply'));
  assert.deepEqual(a.receive(wire(b.flush())),['reply']);
  assert.equal(a.pending,0);
  assert.equal(b.pending,1);
  assert.deepEqual(b.receive(a.flush()),[]);
  assert.equal(b.pending,0);
});

test('forged ACKs, gaps and invalid disposable messages cannot clear reliable queues',()=>{
  const a=createGameChannel(),b=createGameChannel();
  a.send('launch');
  assert.equal(a.receive({ack:1,reliable:[],disposable:[]}),null,'not flushed');
  b.receive(a.flush());
  b.send('reply');
  const incoming=b.flush();
  for (const frame of [null,{...incoming,ack:2},{...incoming,reliable:[{sequence:2,payload:1}]},
    {...incoming,disposable:[{sequence:1,payload:{n:Infinity}}]},
    {...incoming,disposable:[{sequence:1,payload:'a'},{sequence:1,payload:'b'}]}]) {
    assert.equal(a.receive(frame),null);
    assert.equal(a.pending,1);
  }
  assert.deepEqual(a.receive(incoming),['reply']);
  assert.equal(a.pending,0);
  assert.deepEqual(a.receive(incoming),[]);
});
