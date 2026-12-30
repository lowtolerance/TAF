import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhysicsWorld} from '@lowtolerance/taf/physics';

function near(value, target) {
  assert.ok(Math.abs(value - target) < 1e-3, `${value} ≈ ${target}`);
}

for (const dimensions of [2,3]) {
  const v = (x = 0, y = 0, z = 0) => [x,y,z].slice(0, dimensions);
  const ray = {origin:v(), direction:v(7), maxDistance:10};
  async function setup(t) {
    const world = await createPhysicsWorld({dimensions, gravity:v()});
    t.after(() => world.free());
    return world;
  }

  test(`${dimensions}D • ray and swept ball use world distances on fresh, indexed and replaced geometry`, async t => {
    const world = await setup(t);
    const gate = world.ball({type:'fixed', radius:0.5, position:v(2), sensor:true, layer:2});
    const wall = world.box({type:'fixed', size:v(1,1,1), position:v(4), layer:0x8000, mask:0});
    for (const tick of [0,1]) {
      if (tick) world.step();
      const hit = world.raycast(ray);
      assert.equal(hit.body, wall);
      assert.ok(Object.isFrozen(hit) && Object.isFrozen(hit.point) && Object.isFrozen(hit.normal));
      near(hit.distance, 3.5);
      near(hit.point[0], 3.5);
      near(hit.normal[0], -1);
      assert.equal(world.raycast({...ray, maxDistance:3.4}), null);
      assert.equal(world.raycast({...ray, includeSensors:true}).body, gate);
      assert.equal(world.raycast({...ray, exclude:wall}), null);
      assert.equal(world.raycast({...ray, mask:2}), null);
      assert.equal(world.raycast({...ray, origin:v(4)}).distance, 0);
      const sweep = world.castBall({...ray, radius:0.25, mask:0x8000});
      assert.equal(sweep.body, wall);
      near(sweep.distance, 3.25);
      near(sweep.point[0], 3.5);
      near(sweep.normal[0], -1);
      assert.equal(world.castBall({...ray, radius:0.25, maxDistance:3}), null);
      assert.equal(world.tick, tick);
    }
    world.removeBody(wall);
    assert.equal(world.raycast(ray), null);
    const replacement = world.ball({type:'fixed', radius:1, position:v(7)});
    near(world.raycast(ray).distance, 6);
    world.step();
    assert.equal(world.raycast(ray).body, replacement);
    assert.throws(() => world.raycast({...ray, exclude:wall}), /world/);
  });

  test(`${dimensions}D • overlaps test exact geometry, deduplicate compound parts and sort by body ID`, async t => {
    const world = await setup(t);
    const compound = world.compound({type:'fixed', layer:3, parts:[
      {shape:'ball', position:v(4), radius:0.5}, {shape:'ball', position:v(2), radius:0.5}
    ]});
    const twin = world.ball({type:'fixed', position:v(2), radius:0.5, layer:4});
    // This ball's bounding box intersects both queries but its surface does not.
    world.ball({type:'fixed', position:v(4.4,1.4), radius:0.5});
    const sensor = world.ball({type:'fixed', position:v(3), radius:0.2, sensor:true});
    for (const tick of [0,1]) {
      if (tick) world.step();
      const hits = world.overlapBox({position:v(3), size:v(2,2,2)});
      assert.ok(Object.isFrozen(hits));
      assert.deepEqual(hits, [compound,twin]);
      assert.deepEqual(world.overlapBall({position:v(3), radius:1, includeSensors:true}),
        [compound,twin,sensor]);
      assert.deepEqual(world.overlapBall({position:v(3), radius:1, mask:2}), [compound]);
      assert.deepEqual(world.overlapBox({position:v(3), size:v(2,2,2), exclude:compound}), [twin]);
      assert.equal(world.raycast(ray).body, compound);
      assert.equal(world.raycast({...ray, exclude:compound}).body, twin);
      assert.equal(world.tick, tick);
    }
  });

  test(`${dimensions}D • physical layer masks require mutual acceptance, including the high bit`, async t => {
    const world = await setup(t);
    for (const [i, mask] of [0,2,0x8000].entries()) {
      world.ball({type:'fixed', position:v(i*4), radius:1, layer:0x8000, mask:2});
      world.ball({position:v(i*4+1), radius:0.5, layer:2, mask});
    }
    world.step();
    assert.equal(world.contacts.length, 1);
    const [{a,b,type}] = world.contacts;
    assert.equal(type, 'start');
    assert.deepEqual(new Set([a,b]), new Set(world.bodies.slice(-2)));
    assert.deepEqual(world.triggers, []);
  });

  test(`${dimensions}D • fixed sensors track kinematic passage once per body with no impulses`, async t => {
    const world = await setup(t);
    const sensor = world.compound({type:'fixed', sensor:true, layer:1, mask:2, parts:[
      {shape:'ball', radius:1, position:v(-0.5)}, {shape:'ball', radius:1, position:v(0.5)}
    ]});
    const other = world.ball({type:'kinematic', radius:0.2, position:v(-2), velocity:v(6), layer:2});
    world.ball({radius:0.2, layer:4, mask:1});
    const events = [];
    for (let i = 0; i < 45; i++) {
      world.step();
      assert.deepEqual(world.contacts, []);
      events.push(...world.triggers);
    }
    assert.deepEqual(events, [{type:'enter', sensor, other}, {type:'exit', sensor, other}]);
    near(other.position[0], 2.5);
  });

  test(`${dimensions}D • sensor pairs are directional, removal clears transitions`, async t => {
    const world = await setup(t);
    const a = world.ball({type:'fixed', radius:1, sensor:true});
    const b = world.ball({radius:0.25, velocity:v(1), sensor:true});
    world.step();
    assert.deepEqual(new Set(world.triggers), new Set([
      {type:'enter', sensor:a, other:b}, {type:'enter', sensor:b, other:a}
    ]));
    near(b.velocity[0], 1);
    world.removeBody(a);
    assert.deepEqual(world.triggers, []);
    world.step();
    assert.deepEqual(world.triggers, []);
  });

  function road(world) {
    return world.compound({type:'fixed', layer:2, mask:4, parts:[
      {shape:'ball', radius:0.5, position:v(20)},
      {shape:'box', size:v(10,1,10), position:v(0,-0.5)}
    ]});
  }

  test(`${dimensions}D • character support and sweeps ignore sensors and rejected layers`, async t => {
    const world = await setup(t);
    const floor = road(world);
    for (const [i, filter] of [{sensor:true,layer:2}, {layer:2,mask:1}, {layer:1}].entries()) {
      world.box({type:'fixed', size:v(0.1,3,3), position:v(0.6 + i / 2,1), ...filter});
    }
    const actor = world.character({position:v(0,0.91), layer:4, mask:2, speed:6});
    for (let i = 0; i < 24; i++) {
      actor.move(v(1));
      world.step();
      assert.equal(actor.support, floor);
    }
    near(actor.body.position[0], 2.4);
    world.removeBody(floor);
    world.box({type:'fixed', size:v(10,1,10), position:v(0,-0.5), sensor:true, layer:2});
    world.step();
    assert.equal(actor.grounded, false);
  });

  test(`${dimensions}D • an active character sees a wall built between ticks immediately`, async t => {
    const world = await setup(t);
    const actor = world.character({position:v(), speed:120});
    actor.move(v(1));
    world.step();
    near(actor.body.position[0], 2);
    world.box({type:'fixed', position:v(3), size:v(0.2,5,5)});
    actor.move(v(1));
    world.step();
    const x = actor.body.position[0];
    assert.ok(x > 2.5 && x < 2.61);
    assert.deepEqual(world.overlapBall({position:v(x), radius:0.1}), [actor.body]);
  });

  test(`${dimensions}D • wheel probes respect both masks on fresh and indexed compound roads`, async t => {
    const world = await setup(t);
    for (const filter of [{sensor:true,layer:2}, {layer:2,mask:1}, {layer:1}]) {
      world.box({type:'fixed', size:v(10,0.1,10), position:v(0,0.3), ...filter});
    }
    const floor = road(world);
    const car = world.vehicle({position:v(0,1.1), layer:4, mask:2});
    assert.deepEqual([car.body.layer, car.body.mask], [4,2]);
    assert.ok(car.wheels.every(w => w.grounded));
    near(car.compression, 0.205);
    world.step();
    assert.ok(car.wheels.every(w => w.grounded && w.compression < 0.25));
    world.removeBody(floor);
    world.step();
    assert.ok(car.wheels.every(w => !w.grounded));
  });

  test(`${dimensions}D • rejects malformed filters and casts without mutating the world`, async t => {
    const world = await setup(t);
    for (const invalid of [{layer:0}, {layer:65536}, {mask:-1}, {mask:2.5}, {sensor:1}])
      assert.throws(() => world.ball({radius:1, ...invalid}));
    const body = world.ball({radius:1});
    assert.deepEqual([body.id, body.layer, body.mask, body.sensor], [1,1,65535,false]);
    const foreign = (await setup(t)).ball({radius:1});
    for (const invalid of [{origin:[]}, {direction:v()}, {maxDistance:Infinity},
      {maxDistance:0}, {mask:65536}, {includeSensors:1}, {exclude:foreign}])
      assert.throws(() => world.raycast({...ray, ...invalid}));
    assert.throws(() => world.overlapBox({position:v(), size:v(-1,1,1)}));
    assert.throws(() => world.overlapBall({position:v(), radius:0}));
    assert.throws(() => world.castBall({...ray, radius:-1}));
    assert.deepEqual(world.bodies, [body]);
    assert.equal(world.tick, 0);
    world.free();
    assert.throws(() => world.raycast(ray), /freed/);
  });
}
