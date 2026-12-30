import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhysicsWorld} from '@lowtolerance/taf/physics';
import * as flat from '@lowtolerance/taf/physics/2d';
import * as deep from '@lowtolerance/taf/physics/3d';

function near(actual, expected, tolerance = 1e-3) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≈ ${expected} ± ${tolerance}`);
}

function advance(world, ticks) {
  for (let i = 0; i < ticks; i++) world.step();
}

test('world configuration rejects invalid dimensions, rates and gravity', async () => {
  for (const options of [{dimensions:4}, {tickRate:0}, {tickRate:1.5}, {tickRate:241},
    {dimensions:3, gravity:[0,0]}, {gravity:[NaN,0]}]) {
    await assert.rejects(createPhysicsWorld(options));
  }
});

for (const dimensions of [2, 3]) {
  const v = (x = 0, y = 0, z = 0) => [x,y,z].slice(0, dimensions);
  test(`${dimensions}D • the dedicated entry locks both worlds and factories to one dimension`, async t => {
    const api = dimensions === 2 ? flat : deep;
    const [world, factory] = await Promise.all([
      api.createPhysicsWorld(), api.createPhysicsFactory({dimensions,gravity:v()})
    ]);
    const other = factory();
    t.after(() => { world.free(); other.free(); });
    assert.equal(world.dimensions, dimensions);
    assert.deepEqual(other.gravity, v());
    world.ball({radius:.5});
    world.step();
    assert.equal(api.readPhysicsSnapshot(world.snapshot()).tick, 1);
    assert.equal(other.tick, 0);
    for (const create of [api.createPhysicsWorld, api.createPhysicsFactory])
      await assert.rejects(create({dimensions:5-dimensions}), RangeError);
  });

  async function setup(t, options) {
    const world = await createPhysicsWorld({dimensions, gravity:v(), ...options});
    t.after(() => world.free());
    return world;
  }

  test(`${dimensions}D • cold solver initialization leaves the caller at tick zero`,async t=>{
    const world=await setup(t);
    assert.equal(world.tick,0);
    for(const key of ['bodies','contacts','triggers','impacts','breaks','joints'])
      assert.deepEqual(world[key],[]);
    assert.equal(world.ball({radius:.5}).id,1);
    assert.equal(world.snapshot().revision,1);
  });

  test(`${dimensions}D • impulse is immediate, forces sum for one tick, gravity persists`, async t => {
    const world = await setup(t, {tickRate:30, gravity:v(0,-6)});
    const body = world.ball({position:v(1), radius:0.5, mass:2});
    near(body.mass, 2);
    body.applyImpulse(v(2));
    near(body.velocity[0], 1);
    body.applyForce(v(30));
    body.applyForce(v(30));
    world.step();
    near(body.velocity[0], 2);
    const x = body.position[0];
    advance(world, 29);
    assert.equal(world.tick, 30);
    near(body.velocity[0], 2);
    near(body.velocity[1], -6);
    near(body.position[0], x + 2 * 29/30);
    world.setGravity(v());
    body.setVelocity(v(-1,0,2));
    advance(world, 30);
    near(body.position[0], x + 2 * 29/30 - 1);
    near(body.velocity[1], 0);
    if (dimensions === 3) near(body.position[2], 2);
  });

  test(`${dimensions}D • off-center impulses spin a box, kinematic velocity ignores gravity`, async t => {
    const world = await setup(t, {gravity:v(0,-10)});
    const box = world.box({position:v(5), size:v(2,2,2)});
    const lift = world.box({type:'kinematic', position:v(), size:v(1,1,1)});
    lift.setVelocity(v(0,2));
    box.applyImpulse(v(0,2), v(6));
    advance(world, 15);
    near(lift.position[1], 0.5);
    assert.ok((dimensions === 2 ? box.rotation : box.rotation[2]) > 0.1);
    if (dimensions === 3) near(Math.hypot(...box.rotation), 1);
  });

  test(`${dimensions}D • elastic impact conserves momentum and emits one contact pair`, async t => {
    const world = await setup(t);
    const a = world.ball({position:v(-2), radius:0.5, mass:1, restitution:1, velocity:v(3)});
    const b = world.ball({position:v(), radius:0.5, mass:2, restitution:1});
    const events = [];
    for (let i = 0; i < 60; i++) {
      world.step();
      for (const event of world.contacts) {
        assert.ok((event.a === a && event.b === b) || (event.a === b && event.b === a));
        events.push(event.type);
      }
    }
    assert.deepEqual(events, ['start','end']);
    near(a.velocity[0], -1);
    near(b.velocity[0], 2);
  });

  test(`${dimensions}D • friction stops a sliding box and an impulse wakes it`, async t => {
    const world = await setup(t, {gravity:v(0,-10)});
    world.box({type:'fixed', position:v(0,-0.5), size:v(100,1,10), friction:0});
    const size = v(1,1,1);
    const smooth = world.box({position:v(-6,0.5), size, velocity:v(-3), friction:0});
    const rough = world.box({position:v(6,0.5), size, velocity:v(3), friction:1});
    advance(world, 240);
    near(smooth.velocity[0], -3);
    near(rough.velocity[0], 0);
    near(rough.position[1], 0.5, 0.01);
    assert.equal(rough.sleeping, true);
    rough.applyImpulse(v(0,5));
    world.step();
    assert.equal(rough.sleeping, false);
    assert.ok(rough.position[1] > 0.55);
  });

  test(`${dimensions}D • a slack rope catches a fall and a damped spring settles under load`, async t => {
    const world = await setup(t, {gravity:v(0,-10)});
    const pin = x => world.ball({type:'fixed', position:v(x,3), radius:0.1});
    const bob = world.ball({position:v(0,2), radius:0.2});
    const load = world.ball({position:v(10,0), radius:0.2, mass:1});
    const rope = world.rope(pin(0), bob, {length:2});
    world.spring(pin(10), load, {length:1, stiffness:20, damping:5});
    advance(world, 10);
    assert.ok(bob.position[1] < 2 && bob.position[1] > 1.7);
    advance(world, 230);
    near(bob.position[1], 1, 0.01);
    // Equilibrium length = rest length + mg/k = 1.5.
    near(load.position[1], 1.5, 0.03);
    world.removeJoint(rope);
    assert.equal(world.joints.length, 1);
    advance(world, 30);
    assert.ok(bob.position[1] < 0);
  });

  test(`${dimensions}D • hinge rotates about a local pivot while a weld holds its frame`, async t => {
    const world = await setup(t);
    const pin = x => world.ball({position:v(x), radius:0.1, type:'fixed'});
    const arm = world.ball({position:v(2), radius:0.5});
    const welded = world.ball({position:v(12), radius:0.5});
    const anchors = {anchorA:v(), anchorB:v(-2)};
    world.hinge(pin(0), arm, dimensions === 3 ? {...anchors,axis:v(0,0,1)} : anchors);
    world.fixed(pin(10), welded, anchors);
    for (const body of [arm,welded]) body.applyImpulse(v(0,2,2));
    advance(world, 30);
    near(Math.hypot(...arm.position), 2, 0.01);
    assert.ok(arm.position[1] > 0.7);
    if (dimensions === 3) near(arm.position[2], 0);
    near(welded.position[0], 12);
    near(welded.position[1], 0);
  });

  test(`${dimensions}D • invalid, foreign and retired handles cannot modify a world`, async t => {
    const world = await setup(t), other = await setup(t);
    const a = world.ball({position:v(), radius:1});
    const b = world.ball({position:v(3), radius:1});
    const foreign = other.ball({position:v(), radius:1});
    for (const radius of [0, -1, Infinity, NaN]) assert.throws(() => world.ball({radius}));
    assert.throws(() => world.box({size:v(1,0,1)}));
    assert.throws(() => world.ball({radius:1, mass:0}));
    assert.throws(() => a.applyImpulse([1]));
    assert.throws(() => b.setVelocity(v(0,NaN)));
    assert.throws(() => world.removeBody(foreign));
    assert.throws(() => world.rope(a, foreign, {length:3}));
    assert.throws(() => world.spring(a, b, {length:3, stiffness:0, damping:1}));
    if (dimensions === 3) assert.throws(() => world.hinge(a, b, {axis:v()}));
    assert.equal(world.bodies.length, 2);
    assert.equal(world.joints.length, 0);
    const rope = world.rope(a, b, {length:3});
    assert.throws(() => other.removeJoint(rope));
    world.removeBody(a);
    assert.equal(world.bodies.length, 1);
    assert.equal(world.joints.length, 0);
    assert.throws(() => world.removeJoint(rope));
    assert.throws(() => a.applyImpulse(v(1)));
    world.free();
    assert.throws(() => world.step());
    assert.throws(() => b.setVelocity(v()));
    other.step();
    assert.equal(other.tick, 1);
  });
}
