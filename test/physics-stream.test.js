import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {createPhysicsWorld, createPhysicsStream, createPhysicsReplica} from '@lowtolerance/taf/physics';

async function scene(t,dimensions) {
  const world = await createPhysicsWorld({dimensions});
  t.after(() => world.free());
  world.ball({radius:1});
  return world;
}

test('stream keeps a bounded frozen replay independent of application and packet objects', async t => {
  for (const capacity of [0,-1,1.2,Infinity,4097]) assert.throws(() => createPhysicsStream({capacity}));
  const stream = createPhysicsStream({capacity:2});
  const replica = createPhysicsReplica();
  assert.equal(stream.packet(),null);
  assert.equal(replica.current,null);
  assert.equal(replica.sequence,0);
  assert.equal(replica.receive(null),false);
  const world = await scene(t,2);
  const meta = {players:[{id:1,name:'ember'}]};
  const initial = stream.push(world.snapshot(),meta);
  const frames = stream.frames();
  const packet = JSON.parse(JSON.stringify(stream.packet()));
  meta.players[0].name = 'thunder';
  assert.ok(replica.receive(packet));
  packet.meta.players[0].name = 'void';
  assert.equal(replica.current.meta.players[0].name,'ember');
  assert.deepEqual(replica.current,initial);
  assert.throws(() => { replica.current.meta.players[0].id = 2; });
  assert.throws(() => { frames.pop(); });
  for (const bad of [Infinity,new Date(),{value:undefined},[NaN]]) {
    assert.throws(() => stream.push(world.snapshot(),bad));
  }
  assert.equal(stream.packet(1),null);
  assert.throws(() => stream.packet(-1));
  for (let i=0;i<3;i++) {
    world.step();
    stream.push(world.snapshot());
  }
  assert.deepEqual(stream.frames().map(f=>f.sequence),[3,4]);
  assert.deepEqual(frames,[initial]);
  assert.equal(stream.packet(1).kind,'full');
  assert.equal(stream.packet(3).kind,'delta');
  assert.ok(replica.receive(stream.packet(1)));
  assert.deepEqual(replica.current,stream.frames().at(-1));
});

test('a world change requires a keyframe and changing authorities requires a new replica', async t => {
  const stream = createPhysicsStream(), other = createPhysicsStream(), viewer = createPhysicsReplica();
  const world = await scene(t,2), bay = await scene(t,3);
  stream.push(world.snapshot());
  assert.ok(viewer.receive(stream.packet()));
  stream.push(bay.snapshot());
  const fresh = stream.packet(viewer.sequence);
  assert.equal(fresh.kind,'full');
  assert.ok(viewer.receive(fresh));
  const accepted = viewer.current;
  for (let i=0;i<3;i++) other.push(world.snapshot());
  assert.equal(viewer.receive(other.packet()),false);
  assert.ok(createPhysicsReplica().receive(other.packet()));
  stream.push(bay.snapshot());
  const update = stream.packet(viewer.sequence);
  const cycle = {};
  cycle.next = cycle;
  for (const bad of [{kind:'missing'},{sequence:1},{sequence:NaN},{meta:cycle},{meta:{nan:NaN}},
    {baseSequence:0},{delta:null},{delta:{...update.delta,removed:[1000]}}]) {
    assert.equal(viewer.receive({...update,...bad}),false);
    assert.equal(viewer.current,accepted);
  }
  assert.ok(viewer.receive(update));
});

for (const dimensions of [2,3]) test(`${dimensions}D two loopback replicas recover a lost packet and a stale acknowledgement`, async t => {
  const world = await scene(t,dimensions), stream = createPhysicsStream({capacity:3});
  const server = createServer((request,response) => {
    const ack = Number(request.url.slice(1));
    response.writeHead(200,{'Content-Type':'application/json'});
    response.end(JSON.stringify(stream.packet(ack)));
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const pull = async sequence => (await fetch(url+sequence,{signal:AbortSignal.timeout(5000)})).json();
  const next = () => {
    world.step();
    return stream.push(world.snapshot(),{tick:world.tick});
  };
  const fast = createPhysicsReplica(), slow = createPhysicsReplica();
  next();
  assert.ok(fast.receive(await pull(0)));
  assert.ok(slow.receive(await pull(0)));
  next();
  assert.ok(fast.receive(await pull(fast.sequence)));
  const delayed = await pull(slow.sequence);
  const third = next();
  const wrong = await pull(fast.sequence);
  assert.ok(fast.receive(wrong));
  assert.equal(slow.receive(wrong),false);
  assert.equal(slow.sequence,1);
  const catchup = await pull(slow.sequence);
  assert.equal(catchup.kind,'delta');
  assert.ok(slow.receive(catchup));
  assert.equal(slow.receive(delayed),false);
  assert.deepEqual(fast.current,third);
  assert.deepEqual(slow.current,third);
  for (let i=0;i<3;i++) {
    next();
    assert.ok(fast.receive(await pull(fast.sequence)));
  }
  const keyframe = await pull(slow.sequence);
  assert.equal(keyframe.kind,'full');
  assert.ok(slow.receive(keyframe));
  assert.deepEqual(slow.current,fast.current);
  assert.equal(await pull(slow.sequence),null);
});

for (const dimensions of [2,3]) test(`${dimensions}D 200 viewers share packets by accepted baseline while terrain streams`, async t => {
  const world = await scene(t,dimensions), stream = createPhysicsStream({capacity:5});
  const vec = (...values) => values.slice(0,dimensions);
  const tile = x => world.box({type:'fixed',position:vec(x,-3,0),size:vec(1,1,1)});
  const left = tile(-1), center = tile(0), right = tile(1);
  const initial = stream.push(world.snapshot(),{score:[0]});
  const first = stream.packet();
  const viewers = Array.from({length:200}, () => createPhysicsReplica());
  for (const peer of viewers) {
    assert.equal(stream.packet(),first);
    assert.ok(peer.receive(first));
  }
  let delayed;
  for (let tick=1;tick<=6;tick++) {
    if (tick === 2) {
      world.removeBody(left);
      world.removeBody(right);
      tile(2);
    }
    world.step();
    const frame = stream.push(world.snapshot(),{score:[tick]});
    assert.equal(frame.snapshot.bodies.find(b => b.id === center.id),initial.snapshot.bodies[2]);
    const requests = new Map();
    for (const [i,peer] of viewers.entries()) {
      const ack = peer.sequence;
      const packet = stream.packet(ack);
      if (requests.has(ack)) assert.equal(packet,requests.get(ack));
      else requests.set(ack,packet);
      if (tick === 1) delayed = packet;
      if (tick === 2 && i === 0) {
        assert.deepEqual(packet.delta.removed,[left.id,right.id]);
        assert.deepEqual(packet.delta.bodies.map(b=>b.id),[1,right.id+1]);
        assert.throws(() => { packet.meta.score[0] = 999; });
        assert.throws(() => { packet.delta.bodies[0].position[0] = 3; });
        assert.throws(() => { packet.sequence = 1; });
      }
      // Four groups miss different numbers of frames, including a full
      // history window. Every viewer reconnects on the final capture.
      if (tick !== 6 && tick % [1,2,3,6][i%4]) continue;
      assert.ok(peer.receive(packet));
      assert.equal(peer.sequence,frame.sequence);
    }
    if (tick === 6) {
      assert.equal(requests.size,4);
      assert.equal(requests.get(1),stream.packet());
      assert.equal(requests.get(1).kind,'full');
      assert.equal(requests.get(6).kind,'delta');
    }
  }
  for (const peer of viewers) {
    assert.equal(peer.receive(delayed),false);
    assert.deepEqual(peer.current,stream.frames().at(-1));
  }
  assert.deepEqual(initial.snapshot.bodies[1].position,vec(-1,-3,0));
});

test('delta cache is bounded per capture and invalidated on paused edits and world changes', async t => {
  const world = await scene(t,2), next = await scene(t,3);
  const stream = createPhysicsStream({capacity:32});
  for (let i=0;i<20;i++) stream.push(world.snapshot(),{i});
  const full = stream.packet(), oldest = stream.packet(1);
  for (let ack=2;ack<20;ack++) {
    const packet = stream.packet(ack);
    assert.equal(packet.baseSequence,ack);
    assert.equal(stream.packet(ack),packet);
  }
  // Eviction only changes identity. Replay still provides the old baseline.
  assert.notEqual(stream.packet(1),oldest);
  assert.deepEqual(stream.packet(1),oldest);
  const cached = stream.packet(19);
  assert.throws(() => stream.push(world.snapshot(),{invalid:Infinity}));
  assert.equal(stream.packet(19),cached);
  assert.equal(stream.packet(),full);
  assert.equal(stream.packet(21),null);
  world.bodies[0].setVelocity([0,5]);
  stream.push(world.snapshot(),{i:20});
  assert.notEqual(stream.packet(),full);
  const edit = stream.packet(19);
  assert.equal(edit.sequence,21);
  assert.deepEqual(edit.delta.bodies[0].velocity,[0,5]);
  assert.deepEqual(edit.meta,{i:20});
  stream.push(next.snapshot());
  assert.equal(stream.packet(19).kind,'full');
  assert.equal(stream.packet(19),stream.packet());
  assert.equal(stream.packet(19).snapshot.dimensions,3);
});

test('metadata retains inert special keys and rejects invalid nested data',async t=>{
  const world=await scene(t,2), stream=createPhysicsStream();
  const meta=JSON.parse('{"__proto__":{"id":42},"constructor":7}');
  const copy=stream.push(world.snapshot(),meta).meta;
  assert.deepEqual(copy,meta);
  assert.equal(Object.getPrototypeOf(copy),Object.prototype);
  assert.ok(Object.isFrozen(copy.__proto__));
  assert.throws(()=>stream.push(world.snapshot(),{bad:NaN}));
});

for(const dimensions of [2,3]) test(dimensions+'D moving snapshots share only immutable geometry',async t=>{
  const world=await scene(t,dimensions);
  const body=world.box({size:Array(dimensions).fill(2),position:Array(dimensions).fill(5)});
  const first=world.snapshot().bodies.at(-1);
  world.step();
  const next=world.snapshot().bodies.at(-1);
  assert.equal(first.size,next.size);
  assert.ok(Object.isFrozen(next.size));
  assert.notDeepEqual(first.position,next.position);
  assert.deepEqual(next.position,body.position);
  assert.deepEqual(next.velocity,body.velocity);
});

test('Lab bounds in-flight deltas and repairs lost bases and final ACKs',async t=>{
  const {createLabTransport}=await import('../examples/physics-lab/transport.js');
  const world=await scene(t,2), stream=createPhysicsStream(), replica=createPhysicsReplica();
  const link=createLabTransport(stream,{limit:2,retryMs:100});
  const push=()=>{world.step();stream.push(world.snapshot());};
  push();
  assert.ok(replica.receive(link.next(0)));
  push();
  assert.equal(link.next(10).kind,'delta'); // dropped
  push();
  assert.equal(link.next(20),null);
  assert.equal(link.acknowledge(99,21),false);
  assert.ok(link.acknowledge(1,22));
  assert.equal(link.acknowledge(1,23),false);
  assert.equal(replica.receive(link.next(24)),false);
  assert.equal(link.next(122,70000),null);
  assert.ok(replica.receive(link.next(123)));
  assert.equal(link.acknowledge(2,124),false);
  assert.equal(link.next(222),null);
  const retry=link.next(223);
  assert.equal(retry.kind,'full');
  assert.equal(retry.sequence,replica.sequence);
  assert.equal(replica.receive(retry),false);
  assert.ok(link.acknowledge(replica.sequence,224));
  assert.equal(link.next(325),null);
  assert.equal(link.retries,2);
  push();assert.ok(replica.receive(link.next(326)));
  push();assert.ok(replica.receive(link.next(327)));
  assert.ok(link.acknowledge(5,328));
  assert.equal(link.acknowledge(4,329),false);
});

test('live display clock spaces bursts, discards stale work and resets after stalls',async()=>{
  const {createLabPlayout}=await import('../examples/physics-lab/transport.js');
  const clock=createLabPlayout({delayMs:50});
  const frame=tick=>({snapshot:{tick,worldId:'test'}});
  clock.push(frame(3),0);
  clock.push(frame(6),1);
  assert.equal(clock.take(49),undefined);
  assert.equal(clock.take(50).snapshot.tick,3);
  assert.equal(clock.take(99),undefined);
  assert.equal(clock.take(100).snapshot.tick,6);
  for(let i=3;i<=15;i++) clock.push(frame(3*i),50*i);
  assert.equal(clock.skipped,5);
  assert.equal(clock.take(800).snapshot.tick,45);
  assert.equal(clock.skipped,12);
  clock.push(frame(48),2000);
  assert.equal(clock.due,2050);
  clock.push(frame(0),2010);
  assert.equal(clock.take(2060).snapshot.tick,0);
  assert.equal(clock.due,undefined);
  clock.push(frame(3),3000);
  clock.push(frame(63),3001);
  assert.equal(clock.take(3051).snapshot.tick,63);
  assert.equal(clock.due,undefined);
});

test('redundant input paths apply commands once and never acknowledge gaps',async()=>{
  const {createLabControls}=await import('../examples/physics-lab/transport.js');
  const keys=[],receipts=[];
  const player={ack:0,submit(seq,key){
    if(key==='invalid') return false;
    this.ack=seq;
    keys.push(key);
    return true;
  }};
  const link=createLabControls(player,n=>receipts.push(n));
  assert.ok(link.receive(1,'left'));
  assert.equal(link.receive(1,'left'),false);
  assert.equal(link.receive(3,'right'),false);
  assert.equal(link.receive(2,'invalid'),false);
  assert.ok(link.receive(2,' '));
  assert.ok(link.receive(3,'right'));
  assert.equal(link.receive(2,' '),false);
  assert.deepEqual(keys,['left',' ','right']);
  assert.deepEqual(receipts,[1,2,3]);
});
