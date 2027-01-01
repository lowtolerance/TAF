import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {createPhysicsFactory,createPhysicsTimeline,createPhysicsStream,createPhysicsReplica,
  createDeformable,readPhysicsSnapshot,diffPhysicsSnapshots,applyPhysicsDelta} from '@lowtolerance/taf/physics';

const wire = value => JSON.parse(JSON.stringify(value));

for (const dimensions of [2,3]) {
  const v = (x=0,y=0,z=0) => [x,y,z].slice(0,dimensions);
  const factory = () => createPhysicsFactory({dimensions,gravity:v()});
  const jelly = world => createDeformable(world,{position:v(),size:v(3,1,1),
    resolution:v(4,2,2),kind:'jelly',mass:2});

  test(dimensions+'D loopback replicas recover a lost cut, replay the original mesh and clear the last fragment',async t => {
    const create = await factory(), world = create();
    t.after(() => world.free());
    const stream = createPhysicsStream({capacity:6});
    const server = createServer((request,response) => {
      response.writeHead(200,{'Content-Type':'application/json'});
      response.end(JSON.stringify(stream.packet(Number(request.url.slice(1)))));
    });
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    const url = 'http://127.0.0.1:' + server.address().port + '/';
    const pull = async peer => (await fetch(url+peer.sequence,{signal:AbortSignal.timeout(5000)})).json();
    const fast = createPhysicsReplica(), slow = createPhysicsReplica();

    const empty = stream.push(world.snapshot());
    assert.equal('deformables' in empty.snapshot,false);
    assert.ok(fast.receive(await pull(fast)));
    const mesh = jelly(world), intact = stream.push(world.snapshot());
    const add = await pull(fast);
    assert.deepEqual(add.delta.deformables,[mesh.snapshot()]);
    assert.ok(fast.receive(add));
    assert.ok(slow.receive(await pull(slow)));
    const before = intact.snapshot.deformables[0];
    assert.ok(before.cells.length > 0);
    assert.throws(() => { before.links[0][2] = 99; });
    assert.throws(() => { before.cells[0].pop(); });
    assert.throws(() => { before.nodes.splice(0,1); });
    add.delta.deformables[0].links.length = 0;
    assert.deepEqual(fast.current,intact);

    assert.ok(mesh.cut(0,0) > 0);
    assert.equal(mesh.groups().length,2);
    const split = stream.push(world.snapshot());
    const lost = await pull(slow);
    assert.deepEqual(lost.delta.bodies,[]); // paused edit
    assert.ok(lost.delta.deformables[0].links.length < before.links.length);
    assert.ok(lost.delta.deformables[0].cells.length < before.cells.length);
    assert.ok(fast.receive(await pull(fast)));
    assert.deepEqual(fast.current,split);

    mesh.nodes[0].applyImpulse(v(-.1));
    world.step();
    const moved = stream.push(world.snapshot()), motion = await pull(fast);
    assert.ok(motion.delta.bodies.length > 0);
    assert.equal('deformables' in motion.delta,false);
    assert.equal(slow.receive(motion),false);
    assert.ok(fast.receive(motion));
    const catchup = await pull(slow);
    assert.deepEqual(catchup.delta.deformables,moved.snapshot.deformables);
    assert.ok(slow.receive(catchup));
    assert.equal(slow.receive(lost),false);
    assert.deepEqual(slow.current,fast.current);
    assert.deepEqual(fast.current,moved);

    mesh.free();
    const cleared = stream.push(world.snapshot()), last = await pull(slow);
    assert.deepEqual(last.delta.deformables,[]);
    assert.ok(slow.receive(last));
    assert.deepEqual(slow.current,cleared);
    assert.deepEqual(cleared.snapshot.bodies,[]);
    assert.equal('deformables' in cleared.snapshot,false);
    assert.deepEqual(stream.frames()[1],intact);
    assert.deepEqual(readPhysicsSnapshot(wire(intact.snapshot)).deformables,[before]);
  });

  test(dimensions+'D malformed topology and dangling nodes cannot replace a replica baseline',async t => {
    const create = await factory(), world = create();
    t.after(() => world.free());
    const extra = world.box({size:v(1,1,1),position:v(5)});
    jelly(world);
    const stream = createPhysicsStream(), peer = createPhysicsReplica();
    const base = world.snapshot();
    stream.push(base);
    assert.ok(peer.receive(wire(stream.packet())));
    const first = peer.current;
    const next = world.snapshot();
    stream.push(next);
    const packet = wire(stream.packet(peer.sequence));
    const [mesh] = base.deformables, {nodes,links,cells} = mesh;
    const [a,b,length] = links[0], [u,v1] = cells[0];
    const missing = links.filter(([i,j]) => !(i===u && j===v1 || i===v1 && j===u));
    const edits = [
      {id:0}, {kind:'paper'}, {nodes:[]}, {nodes:[...nodes,nodes[0]]},
      {nodes:[...nodes,extra.id]}, {nodes:[...nodes,9999]}, {nodes:Array(1025).fill(a)},
      {links:[[a,b,0]]}, {links:[[a,a,length]]}, {links:[[a,extra.id,length]]},
      {links:[...links,[b,a,length]]}, {links:missing}, {links:Array(16385).fill(links[0])},
      {cells:[cells[0].slice(1)]}, {cells:[Array(dimensions+1).fill(a)]},
      {cells:[...cells,[...cells[0]].reverse()]}, {cells:Array(8193).fill(cells[0])}
    ];
    for (const deformables of [null,{},[mesh,{...mesh,id:mesh.id+1}],...edits.map(edit=>[{...mesh,...edit}])]) {
      assert.throws(() => readPhysicsSnapshot({...next,deformables}),/physics/);
      assert.equal(peer.receive({...packet,delta:{...packet.delta,deformables}}),false);
      assert.equal(peer.current,first);
    }
    // Omitting a cached graph cannot conceal an endpoint removal or a type change.
    const ball = base.bodies.find(body => body.id===a);
    for (const edit of [{removed:[a]},{bodies:[{...ball,sensor:true}]},
      {bodies:[{...ball,type:'kinematic',mass:null}]}]) {
      assert.equal(peer.receive({...packet,delta:{...packet.delta,...edit}}),false);
      assert.equal(peer.current,first);
    }
    assert.ok(peer.receive(packet));
    // A changed plastic rest length is visible even if every body is stationary.
    const dent = wire(next);
    dent.deformables[0].links[0][2] *= .8;
    const delta = diffPhysicsSnapshots(base,dent);
    assert.deepEqual(delta.bodies,[]);
    assert.deepEqual(applyPhysicsDelta(base,wire(delta)),dent);
  });

  test(dimensions+'D two-player correction replaces a predicted split, rebases viewers and resumes a saved cut',async t => {
    const create = await factory();
    const recipe = {
      id:'jelly-v1-'+dimensions,
      create() {
        const world = create();
        return {world,mesh:jelly(world)};
      },
      validate: input => input === 'cut' || input === 'push',
      step({world,mesh},commands) {
        for (const {input} of commands) {
          if (input === 'cut') mesh.cut(0,0);
          else mesh.nodes[0].applyImpulse(v(-.05));
        }
        world.step();
      }
    };
    const line = createPhysicsTimeline(recipe), stream = createPhysicsStream(), peer = createPhysicsReplica();
    t.after(() => line.free());
    const cmd = {tick:2,player:1,sequence:1,input:'cut'};
    assert.ok(line.predict(cmd));
    assert.ok(line.confirm({tick:1,player:2,sequence:1,input:'push'}));
    for (let i=0;i<8;i++) line.advance();
    assert.equal(line.model.mesh.groups().length,2);
    stream.push(line.model.world.snapshot());
    assert.ok(peer.receive(wire(stream.packet())));
    const correction = {...cmd,input:'push'};
    assert.ok(line.prepare(correction));
    assert.equal(line.catchUp(4),false);
    assert.equal(line.model.mesh.groups().length,2);
    assert.ok(line.catchUp(4));
    assert.ok(line.confirm(correction));
    assert.equal(line.rollbacks,1);
    assert.equal(line.model.mesh.groups().length,1);
    const repaired = stream.push(line.model.world.snapshot()), full = stream.packet(peer.sequence);
    assert.equal(full.kind,'full');
    assert.ok(peer.receive(wire(full)));
    assert.deepEqual(peer.current,repaired);

    assert.ok(line.confirm({...cmd,player:2,sequence:2,tick:10}));
    for (let i=0;i<12;i++) line.advance();
    const copy = createPhysicsTimeline({...recipe,saved:wire(line.save())});
    t.after(() => copy.free());
    for (let i=0;i<12;i++) {
      assert.equal(copy.model.mesh.groups().length,2);
      const expected = line.model.world.snapshot(), actual = copy.model.world.snapshot();
      assert.notEqual(actual.worldId,expected.worldId);
      assert.deepEqual({...actual,worldId:expected.worldId,revision:expected.revision},expected);
      line.advance();
      copy.advance();
    }
  });
}
