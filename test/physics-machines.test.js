import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhysicsWorld,createRagdoll} from '@lowtolerance/taf/physics';

function advance(world, ticks) {
  for (let i = 0; i < ticks; i++) world.step();
}

for (const dimensions of [2,3]) {
  const v = (x=0,y=0,z=0) => [x,y,z].slice(0,dimensions);
  async function setup(t) {
    const world = await createPhysicsWorld({dimensions,gravity:v()});
    t.after(() => world.free());
    const base = world.ball({type:'fixed',radius:.1});
    return {world,base};
  }

  test(`${dimensions}D • hinge drive swings a real arm, respects stops and changes target`, async t => {
    const {world,base} = await setup(t);
    const arm = world.box({size:v(2,.2,.2),position:v(1)});
    const hinge = world.hinge(base,arm,{anchorB:v(-1),limits:[-.7,.7],
      motor:{velocity:2},breakSpeed:.5});
    advance(world,60);
    assert.ok(Math.abs(arm.position[1] - Math.sin(.7)) < .01);
    hinge.setMotor({position:-.5});
    advance(world,120);
    assert.ok(Math.abs(arm.position[1] - Math.sin(-.5)) < .01);
    assert.equal(world.joints[0],hinge);
    world.removeBody(arm);
    assert.throws(() => hinge.setMotor(null), /not in this world/);
  });

  test(`${dimensions}D • slider permits axial travel and breaks on a transverse impulse`, async t => {
    const {world,base} = await setup(t);
    const cart = world.ball({radius:.2});
    const rail = world.slider(base,cart,{axis:v(3),limits:[-1,1],motor:{velocity:3},breakSpeed:1});
    advance(world,45);
    assert.ok(Math.abs(cart.position[0]-1) < .01);
    rail.setMotor(null);
    cart.applyImpulse(v(-2));
    advance(world,6);
    assert.ok(cart.position[0] < .9);
    assert.equal(rail.motor,null);
    cart.applyImpulse(v(0,4));
    world.step();
    assert.deepEqual(world.joints,[]);
    assert.equal(world.breaks.length,1);
    assert.equal(world.breaks[0].joint,rail);
    assert.ok(Math.abs(world.breaks[0].speed-4) < .01);
    assert.throws(() => rail.setMotor({velocity:1}), /not in this world/);
    world.step();
    assert.deepEqual(world.breaks,[]);
  });

  test(`${dimensions}D • joint validation precedes allocation or motor updates`, async t => {
    const {world,base} = await setup(t);
    const wheel = world.ball({radius:.2});
    for (const options of [{breakSpeed:0},{limits:[1,1]},{limits:[NaN,2]},
      {motor:{velocity:1,position:1}},{motor:{position:0,maxForce:-1}}])
      assert.throws(() => world.hinge(base,wheel,options));
    assert.throws(() => world.slider(base,wheel,{axis:v()}));
    assert.throws(() => world.fixed(base,wheel,{motor:{velocity:1}}));
    assert.deepEqual(world.joints,[]);
    const drive = world.hinge(base,wheel,{motor:{position:.3}});
    assert.throws(() => drive.setMotor({velocity:Infinity}));
    assert.equal(drive.motor.position,.3);
    assert.ok(Object.isFrozen(drive.motor));
    world.free();
    assert.throws(() => drive.setMotor(null), /freed/);
  });

  test(`${dimensions}D • slack rope survives until the moving load reaches its length`, async t => {
    const {world,base} = await setup(t);
    const load = world.ball({radius:.1,position:v(1),velocity:v(6)});
    const rope = world.rope(base,load,{length:2,breakSpeed:4});
    advance(world,6);
    assert.equal(world.joints[0],rope);
    for (let i=0; i<6 && !world.breaks.length; i++) world.step();
    assert.equal(world.breaks[0]?.joint,rope);
    assert.ok(load.position[0] > 1.98);
    world.removeBody(load);
    assert.deepEqual(world.breaks,[]);
  });

  test(`${dimensions}D • scaled ragdoll transfers motion and cleans up detached limbs`, async t => {
    const {world,base} = await setup(t);
    assert.throws(() => createRagdoll(world,{position:v(),breakSpeed:-1}));
    const doll = createRagdoll(world,{position:v(5,2),scale:.5,mass:20,layer:2,mask:3});
    const {head,torso,leftForearm} = doll.parts;
    assert.equal(doll.bodies.length,10);
    assert.equal(doll.joints.length,9);
    assert.ok(doll.bodies.every(part => part.layer === 2 && part.mask === 3));
    assert.ok(Math.abs(doll.bodies.reduce((m,part) => m+part.mass,0)-20) < .001);
    assert.equal(head.radius,.16);
    leftForearm.applyImpulse(v(-2));
    advance(world,30);
    assert.ok(torso.position[0] < 4.99);
    assert.ok(Math.hypot(...head.position.map((x,i) => x-torso.position[i])) < .46);
    world.removeBody(head);
    doll.free();
    doll.free();
    assert.deepEqual(world.bodies,[base]);
    assert.deepEqual(world.joints,[]);
  });
}
