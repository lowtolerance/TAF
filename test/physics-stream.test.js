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
