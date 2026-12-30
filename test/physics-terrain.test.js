import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhysicsWorld, createVoxelTerrain} from '@lowtolerance/taf/physics';
import {BLOCK, createWorld} from '@lowtolerance/taf/voxel/world';

function grid() {
  const data = new Map();
  return {
    get(x,y,z) { return data.get([x,y,z].join(',')) ?? 0; },
    set(x,y,z,id) {
      if (this.get(x,y,z) === id) return false;
      data.set([x,y,z].join(','), id);
      return true;
    },
  };
}

for (const dimensions of [2,3]) {
  const vec = (x,y,z=0) => [x,y,z].slice(0,dimensions);
  async function setup(t) {
    const world = await createPhysicsWorld({dimensions});
    t.after(() => world.free());
    return world;
  }

  test(dimensions+'D • a breached floor releases its load, closing the hole supports new loads', async t => {
    const world = await setup(t), source = grid();
    for (let x=-2; x<3; x++) source.set(x,0,0,2);
    const terrain = createVoxelTerrain(world, {source,min:vec(-2,0),size:vec(5,1,1)});
    assert.equal(terrain.cells.length, 5);
    assert.equal(world.bodies.length, 1);
    assert.deepEqual(terrain.cells[0].body.size, vec(5,1,1));
    const drop = () => world.ball({position:vec(.5,3,.5),radius:.28});
    const ball = drop();
    for (let i=0; i<200; i++) world.step();
    assert.ok(Math.abs(ball.position[1]-1.28) < .02 && ball.sleeping);
    const center = vec(.5,.5,.5);
    assert.deepEqual(terrain.destroy(center,.6), [{id:2,position:vec(0,0)}]);
    assert.equal(source.get(0,0,0), 0);
    assert.equal(world.bodies.length, 3);
    for (let i=0; i<60; i++) world.step();
    assert.ok(ball.position[1] < 0);
    assert.ok(terrain.set(vec(0,0),3));
    assert.equal(world.bodies.length, 2);
    const replacement = drop();
    for (let i=0; i<90; i++) world.step();
    assert.ok(Math.abs(replacement.position[1]-1.28) < .02);
    terrain.free();
    terrain.free();
    assert.deepEqual(world.bodies,[ball,replacement]);
    assert.equal(source.get(0,0,0),3);
    assert.throws(() => terrain.sync());
    assert.throws(() => terrain.set(vec(0,0),0));
  });

  test(dimensions+'D • external edits, protected bedrock and rejected writes preserve the source', async t => {
    const world = await setup(t), source = grid();
    source.set(-1,1,0,1);
    source.set(0,1,0,2);
    source.set(1,1,0,3);
    source.set(1,1,-1,4);
    const write = source.set.bind(source);
    source.set = (x,...rest) => x===0 ? false : write(x,...rest);
    const terrain = createVoxelTerrain(world, {
      source, min:vec(-1,1,-1), size:vec(3,2,2),
    });
    assert.equal(terrain.cells.length,dimensions===3 ? 4 : 3);
    assert.equal(terrain.set(vec(-1,1),0),false);
    assert.equal(terrain.set(vec(0,1),8),false);
    assert.equal(terrain.set(vec(1,1),1),false);
    assert.equal(terrain.set(vec(2,1),8),false);
    assert.equal(terrain.set(vec(1,1),3),false);
    const unchanged = terrain.cells.at(-1).body;
    write(1,2,0,6);
    terrain.sync();
    assert.equal(terrain.cells.at(-2).body,unchanged);
    assert.equal(terrain.cells.at(-1).id,6);
    const removed = terrain.destroy(vec(.5,1.5,.5),2);
    assert.deepEqual(removed.map(c=>c.id), dimensions===3 ? [4,3,6] : [3,6]);
    assert.deepEqual(terrain.cells.map(c=>c.id),[1,2]);
    assert.equal(source.get(-1,1,0),1);
    assert.equal(source.get(0,1,0),2);
    assert.equal(source.get(1,1,-1),dimensions===3 ? 0 : 4);
    assert.deepEqual(terrain.destroy(vec(0,1),10),[]);
    world.removeBody(terrain.cells[0].body);
    terrain.sync();
    assert.equal(world.bodies.length,1);
    assert.equal(world.bodies[0],terrain.cells[0].body);
    world.free();
    assert.throws(() => terrain.set(vec(0,1),0));
    terrain.free();
  });
}

test('terrain validates bounds and IDs before allocating or editing',async t => {
  const world = await createPhysicsWorld();
  t.after(() => world.free());
  const source = grid();
  const make = (options={}) => createVoxelTerrain(world,{source,min:[0,0],size:[3,2],...options});
  for (const size of [[3],[1,2,3],[2,-1],[0,1],[1.5,2],[256,256]]) assert.throws(()=>make({size}));
  for (const min of [[2**23,0],[1,NaN],[0.1,0]]) assert.throws(()=>make({min}));
  assert.throws(()=>make({source:{get(){return 0;}}}));
  source.set(0,0,0,3);
  source.set(1,1,0,256);
  assert.throws(()=>make());
  assert.equal(world.bodies.length,0);
  source.set(1,1,0,0);
  const terrain = make();
  assert.throws(()=>terrain.set([0,0],-1));
  assert.throws(()=>terrain.set([0,0,0],0));
  assert.throws(()=>terrain.destroy([0,Infinity],1));
  assert.throws(()=>terrain.destroy([0,0],-1));
  assert.equal(source.get(0,0,0),3);
  assert.equal(world.bodies.length,1);
});

test('TAF-Voxel • a blast across chunk edges drops a character and restoring the source repairs the floor', async t => {
  const world = await createPhysicsWorld({dimensions:3});
  t.after(() => world.free());
  const source = createWorld(1701);
  const terrain = createVoxelTerrain(world,{source, min:[-8,0,-8], size:[16,48,16]});
  const initial = terrain.cells.length;
  assert.ok(initial > 1024 && world.bodies.length < initial / 2);
  const position = [source.spawn.x, source.spawn.y + 1, source.spawn.z];
  const actor = world.character({position});
  for (let i=0; i<40; i++) world.step();
  assert.ok(actor.grounded);
  const start = actor.body.position[1];
  const removed = terrain.destroy([.5,11.5,.5],1.8);
  assert.equal(removed.length,18);
  assert.equal(terrain.cells.length,initial - removed.length);
  assert.equal([...source.changes()].length,removed.length);
  for (const cell of removed) assert.equal(source.get(...cell.position),BLOCK.AIR);
  for (let i=0; i<60; i++) world.step();
  assert.ok(actor.grounded && Math.abs(start - actor.body.position[1] - 2) < .02);
  world.removeBody(actor.body);

  for (const {position,id} of removed) assert.equal(source.set(...position,id),true);
  assert.deepEqual([...source.changes()],[]);
  terrain.sync();
  assert.equal(terrain.cells.length,initial);
  const next = world.character({position});
  for (let i=0; i<40; i++) world.step();
  assert.ok(next.grounded && Math.abs(start - next.body.position[1]) < .02);
  terrain.free();
  assert.deepEqual(world.bodies,[next.body]);
});
