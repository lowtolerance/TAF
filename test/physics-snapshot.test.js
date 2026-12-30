import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhysicsWorld, readPhysicsSnapshot, diffPhysicsSnapshots, applyPhysicsDelta} from '@lowtolerance/taf/physics';

const wire = value => JSON.parse(JSON.stringify(value));
for (const dimensions of [2,3]) {
  const v = (x=0,y=0,z=0) => [x,y,z].slice(0,dimensions);
  async function setup(t) {
    const world = await createPhysicsWorld({dimensions,gravity:v()});
    t.after(() => world.free());
    return world;
  }

  test(`${dimensions}D snapshots preserve joint geometry, identity and immutable poses after teardown`, async t => {
    const world = await setup(t);
    const pin = world.ball({type:'fixed',radius:.25});
    const arm = world.box({size:v(3,1,1),mass:4,position:v(2),ccd:true});
    world.hinge(pin,arm,{anchorB:v(-2)});
    world.spring(pin,arm,{length:1,stiffness:20,damping:3});
    world.rope(pin,arm,{length:3});
    world.fixed(pin,arm);
    const frame = world.snapshot();
    assert.deepEqual(frame,wire(frame));
    assert.deepEqual(frame.joints.map(j => j.type),['hinge','spring','rope','fixed']);
    assert.deepEqual(frame.joints[0].anchorB,v(-2));
    assert.deepEqual(frame.joints[0].axis,dimensions === 3 ? v(0,0,1) : undefined);
    assert.equal(frame.bodies[0].mass,null);
    assert.equal(frame.bodies[1].mass,4);
    assert.equal(frame.bodies[1].ccd,true);
    assert.equal(frame.joints[0].b,arm.id);
    world.removeBody(arm);
    const replacement = world.box({size:v(1,1,1),type:'kinematic'});
    assert.ok(replacement.id > arm.id);
    const next = world.snapshot();
    assert.deepEqual(next.joints,[]);
    const delta = diffPhysicsSnapshots(frame,next);
    assert.deepEqual(delta.removed,[arm.id]);
    assert.equal(delta.bodies.length,1);
    const message = wire(delta);
    const copy = applyPhysicsDelta(wire(frame),message);
    message.bodies[0].size[0] = 10;
    assert.deepEqual(copy,next);
    assert.throws(() => { copy.bodies[1].size[0] = 0; });
    assert.throws(() => { frame.joints[0].anchorB[0] = 0; });
    assert.throws(() => { delta.removed.pop(); });
    world.free();
    assert.throws(() => world.snapshot(), /freed/);
    assert.deepEqual(readPhysicsSnapshot(wire(frame)),frame);
    assert.deepEqual(frame.bodies[1].position,v(2));
  });

  test(`${dimensions}D dropped, duplicate, reordered and cross-world deltas require the right baseline`, async t => {
    const world = await setup(t), other = await setup(t);
    const initial = world.snapshot(), foreign = other.snapshot();
    const ball = world.ball({radius:1});
    const paused = world.snapshot();
    assert.equal(paused.tick,initial.tick);
    assert.ok(paused.revision > initial.revision);
    assert.notEqual(foreign.worldId,initial.worldId);
    const first = diffPhysicsSnapshots(initial,paused);
    ball.setVelocity(v(1));
    world.setGravity(v(0,-3));
    world.step();
    const current = world.snapshot();
    const second = diffPhysicsSnapshots(paused,current);
    assert.throws(() => applyPhysicsDelta(foreign,first), /baseline/);
    assert.throws(() => applyPhysicsDelta(initial,second), /baseline/);
    assert.throws(() => applyPhysicsDelta(paused,first), /baseline/);
    assert.throws(() => applyPhysicsDelta(current,first), /baseline/);
    assert.throws(() => diffPhysicsSnapshots(paused,initial), /sequence/);
    assert.throws(() => diffPhysicsSnapshots(foreign,paused), /sequence/);
    assert.deepEqual(applyPhysicsDelta(applyPhysicsDelta(initial,wire(first)),wire(second)),current);
    // A sender can always rebase on the last acknowledged frame.
    const recovered = applyPhysicsDelta(initial,wire(diffPhysicsSnapshots(initial,current)));
    assert.deepEqual(recovered,current);
    const idle = diffPhysicsSnapshots(current,world.snapshot());
    assert.deepEqual(idle.bodies,[]);
    assert.equal(idle.gravity,undefined);
    assert.ok(JSON.stringify(idle).length < JSON.stringify(current).length);
  });

  test(`${dimensions}D contacts and retired projectile impacts arrive and clear on the next tick`, async t => {
    const world = await setup(t);
    const shot = world.projectile({position:v(),velocity:v(300),radius:.035});
    const wall = world.box({type:'fixed',size:v(.01,2,2),position:v(2)});
    const a = world.ball({position:v(0,4),radius:1});
    const b = world.ball({position:v(1.99,4),radius:1});
    let local = world.snapshot();
    function receive() {
      const next = world.snapshot();
      local = applyPhysicsDelta(local,wire(diffPhysicsSnapshots(local,next)));
      assert.deepEqual(local,next);
    }
    world.step();
    world.removeBody(wall);
    receive();
    const [hit] = local.impacts;
    assert.equal(hit.projectile,shot.id);
    assert.equal(hit.target,wall.id);
    assert.ok(Math.abs(hit.position[0]-1.995) < .001);
    assert.equal(local.contacts[0].type,'start');
    assert.deepEqual(new Set([local.contacts[0].a,local.contacts[0].b]),new Set([a.id,b.id]));
    world.removeBody(a);
    world.step();
    receive();
    assert.deepEqual(local.impacts,[]);
    assert.deepEqual(local.contacts,[]);
  });

  test(`${dimensions}D invalid physics data is rejected without changing the accepted frame`, async t => {
    const world = await setup(t);
    const ball = world.ball({radius:1});
    const base = world.snapshot();
    const copy = wire(base);
    ball.setVelocity(v(1));
    const delta = diffPhysicsSnapshots(base,world.snapshot());
    const body = delta.bodies[0];
    for (const invalid of [
      {revision:0}, {tick:-1}, {removed:[100]}, {removed:[body.id]},
      {bodies:[body,body]}, {bodies:[{...body,position:[1]}]},
      {bodies:[{...body,velocity:v(NaN)}]}, {bodies:[{...body,radius:0}]},
      {contacts:[{type:'start',a:ball.id,b:999}]}, {impacts:[{target:1,projectile:2,position:v(Infinity)}]},
      {gravity:null}, {joints:[{type:'rope',a:ball.id,b:ball.id}]}
    ]) assert.throws(() => applyPhysicsDelta(base,{...delta,...invalid}));
    for (const invalid of [{worldId:''},{revision:-1},{dimensions:4},{tickRate:0},{bodies:[body,body]}])
      assert.throws(() => readPhysicsSnapshot({...base,...invalid}));
    assert.deepEqual(base,copy);
  });
}
