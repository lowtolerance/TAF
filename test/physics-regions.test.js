import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhysicsWorld,createPhysicsRegions} from '@lowtolerance/taf/physics';

for (const dimensions of [2,3]) {
  const vec = (x=0,y=0,z=0) => [x,y,z].slice(0,dimensions);
  const width = 8, depth = dimensions===3 ? 3 : 1;
  const slab = (x,z) => ({position:vec(x*width+4,-.5,z*width+4),size:vec(width,1,width),
    material:'stone',friction:0});
  async function setup(t) {
    const world = await createPhysicsWorld({dimensions});
    t.after(()=>world.free());
    return world;
  }

  test(dimensions+'D regions deduplicate overlapping windows and retain the shared strip',async t=>{
    const world = await setup(t), calls = [];
    const terrain = createPhysicsRegions(world,{size:width,maxRegions:4*depth,
      generate(x,z) {calls.push([x,z]); return [slab(x,z)];}});
    const left = vec(-.01,9), right = vec(1,-.01);
    assert.equal(terrain.update([right,left,right]),true);
    const first = terrain.regions, stats = terrain.stats;
    assert.equal(first.length,4*depth);
    assert.deepEqual(calls,first.map(({x,z})=>[x,z]));
    assert.deepEqual(calls,[...calls].sort(([x,z],[a,b])=>x-a||z-b));
    assert.equal(first[0].x,-2);
    assert.equal(first[0].z,dimensions===2?0:-1);
    assert.equal(terrain.update([left,vec(7,500)]),false);
    assert.equal(terrain.regions,first);
    assert.equal(terrain.stats,stats);
    assert.equal(calls.length,4*depth);
    // Budget checks run before calling even one region generator.
    assert.throws(()=>terrain.update([right,vec(500)]),/budget/);
    assert.equal(calls.length,4*depth);
    assert.equal(terrain.regions,first);
    assert.ok(terrain.update([vec(8),right]));
    assert.equal(terrain.regions[0],first[depth]);
    assert.equal(terrain.regions[0].bodies[0].material,'stone');
    assert.throws(()=>first[0].bodies[0].position);
    assert.equal(calls.length,5*depth);
    assert.deepEqual(terrain.stats,{active:4*depth,bodies:4*depth,loaded:5*depth,evicted:depth});
    assert.equal(terrain.update([]),true);
    assert.equal(terrain.update([]),false);
    assert.equal(world.bodies.length,0);
    assert.equal(terrain.stats.evicted,5*depth);
  });

  test(dimensions+'D streamed floor carries a moving ball across seams and handles long jumps',async t=>{
    const world = await setup(t);
    const terrain = createPhysicsRegions(world,{size:width,generate:(x,z)=>[slab(x,z)]});
    // A fast ball can bounce on the edge of a slab. Check every tick against
    // the same tiled floor with all the slabs resident from the start.
    const reference = await setup(t);
    const launch = w=>w.ball({radius:.5,position:vec(-37,.51,3),velocity:vec(18,0),friction:0,ccd:true});
    const ball = launch(world), other = launch(reference);
    for (let x=-6; x<=7; x++) reference.box({...slab(x,0),type:'fixed'});
    for (let i=0; i<300; i++) {
      terrain.update([ball.position]);
      world.step();
      assert.equal(world.bodies.length,3*depth+1);
      reference.step();
      assert.ok(ball.position[1]>.45);
      assert.deepEqual(ball.position,other.position);
    }
    assert.ok(ball.position[0]>45 && terrain.stats.evicted>=10*depth);
    const far = vec(1000004,6,-1000004);
    terrain.update([far]);
    assert.equal(terrain.stats.active,3*depth);
    const hit = world.raycast({origin:far,direction:vec(0,-1),maxDistance:10});
    assert.equal(hit.distance,6);
    assert.equal(world.raycast({origin:vec(49,6,3),direction:vec(0,-1),maxDistance:10}),null);
    terrain.free();
    terrain.free();
    assert.deepEqual(world.bodies,[ball]);
    assert.equal(terrain.stats.active,0);
    assert.throws(()=>terrain.update([far]),/freed/);
  });

  test(dimensions+'D refreshing a region preserves adjacent handles and regenerates edits on return',async t=>{
    const world = await setup(t);
    let gap = false;
    const terrain = createPhysicsRegions(world,{size:width,generate:(x,z)=>
      gap && x===0 && z===0 ? [] : [slab(x,z)]});
    const spawn = vec(4,1,4);
    terrain.update([spawn]);
    const neighbor = terrain.regions[0];
    const ball = world.ball({radius:.5,position:spawn});
    for (let i=0; i<180; i++) world.step();
    assert.ok(ball.sleeping);
    gap = true;
    assert.equal(terrain.refresh(99),false);
    assert.equal(terrain.refresh(0),true);
    assert.equal(terrain.regions[0],neighbor);
    assert.equal(terrain.stats.bodies,3*depth-1);
    for (let i=0; i<60; i++) world.step();
    assert.ok(ball.position[1]<-1);
    terrain.update([vec(4000)]);
    terrain.update([spawn]);
    assert.equal(terrain.stats.bodies,3*depth-1);
    gap = false;
    terrain.refresh(0);
    assert.equal(terrain.stats.bodies,3*depth);
    assert.ok(Object.isFrozen(terrain.stats) && Object.isFrozen(terrain.regions));
    assert.ok(Object.isFrozen(neighbor) && Object.isFrozen(neighbor.bodies));
    world.free();
    assert.throws(()=>terrain.refresh(0),/freed/);
    terrain.free();
  });

  test(dimensions+'D bad region data and recursive generators cannot partially change the scene',async t=>{
    const world = await setup(t);
    let callback = ()=>[];
    const terrain = createPhysicsRegions(world,{size:width,
      generate:(x,z)=>x===0 ? callback() : [slab(x,z)]});
    terrain.update([vec(80)]);
    const before = terrain.regions, bodies = world.bodies, stats = terrain.stats;
    for (const patch of [{size:vec(-1,1,1)}, {position:undefined}, {velocity:vec(1)},
      {type:'dynamic'}, {mass:0}, {ccd:1}, {rotation:dimensions===2?NaN:[0,0,0,0]},
      {mask:-1}, {material:'unknown'}, {position:vec(1,Infinity)}]) {
      callback = ()=>[slab(0,0),{...slab(0,0),...patch}];
      assert.throws(()=>terrain.update([vec()]));
    }
    for (callback of [()=>null,()=>new Array(16385),()=>terrain.update([]),()=>terrain.free(),
      ()=>terrain.refresh(0),()=>{throw Error('source failed');}]) {
      assert.throws(()=>terrain.update([vec()]));
    }
    assert.equal(terrain.regions,before);
    assert.equal(terrain.stats,stats);
    assert.deepEqual(world.bodies,bodies);
    assert.equal(world.ball({radius:.3}).id,bodies.at(-1).id+1);
    callback = ()=>[];
    assert.equal(terrain.update([vec()]),true);
  });
}

test('region sizes, windows, player budgets and coordinates are bounded',async t=>{
  const world = await createPhysicsWorld();
  t.after(()=>world.free());
  const make = opts=>createPhysicsRegions(world,{size:8,generate:()=>[],...opts});
  for (const opts of [{size:0},{size:NaN},{size:1e100},{size:1e-100},{radius:-1},{radius:.5},
    {maxRegions:2},{maxRegions:4097},{generate:0}]) assert.throws(()=>make(opts));
  const terrain = make({radius:0,maxRegions:1});
  for (const positions of [null,{},[0],[[0]],[[0,1,2]],[[NaN,0]],[[1e30,1]],
    [[0,Infinity]],new Array(4097).fill([0,0])]) assert.throws(()=>terrain.update(positions));
  assert.throws(()=>terrain.refresh(0,1));
  assert.throws(()=>terrain.refresh(.5));
  assert.equal(terrain.update(new Array(4096).fill([0,0])),true);
  assert.equal(terrain.stats.active,1);
});

test('3D region order and handles survive dense overlapping windows in both axes',async t=>{
  const world = await createPhysicsWorld({dimensions:3});
  t.after(()=>world.free());
  const calls = [];
  const stream = createPhysicsRegions(world,{size:1,radius:4,maxRegions:4096,
    generate(x,z) { calls.push([x,z]); return []; }});
  const expected = new Map(), positions = [];
  for (let i=0; i<512; i++) {
    const x = (17*i)%41-20, z = i%13-6;
    positions.push([x+.5,1,z+.5]);
    for (let a=x-4; a<=x+4; a++) for (let b=z-4; b<=z+4; b++)
      expected.set(a+','+b,[a,b]);
  }
  assert.equal(stream.update(positions),true);
  assert.deepEqual(calls,[...expected.values()].sort(([x,z],[a,b])=>x-a||z-b));
  const first = stream.regions;
  assert.equal(stream.update(positions.reverse()),false);
  assert.equal(stream.regions,first);
  assert.equal(stream.stats.loaded,calls.length);
});
