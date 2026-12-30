import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhysicsWorld} from '@lowtolerance/taf/physics';

function near(value, target, tolerance = .001) {
  assert.ok(Math.abs(value-target) <= tolerance, `${value} expected within ${tolerance} of ${target}`);
}

for (const dimensions of [2,3]) {
  const v = (x=0,y=0,z=0) => [x,y,z].slice(0,dimensions);
  async function setup(t, options) {
    const world = await createPhysicsWorld({dimensions,...options});
    t.after(() => world.free());
    return world;
  }
  function floor(world, options) {
    return world.box({type:'fixed',position:v(0,-.5),size:v(200,1,200),...options});
  }
  function advance(world, ticks, car, controls) {
    for (let i=0;i<ticks;i++) {
      if (car) car.drive(controls);
      world.step();
    }
  }

  test(`${dimensions}D newly built and replaced roads get traction on the first tick`,async t=>{
    const world=await setup(t);
    const road=floor(world);
    const car=world.vehicle({position:v(0,1.1)});
    assert.ok(car.wheels.every(w=>w.grounded));
    advance(world,1,car,{throttle:1});
    assert.ok(car.speed>0);
    const before=car.speed;
    world.removeBody(road);
    floor(world);
    advance(world,1,car,{throttle:1});
    assert.ok(car.speed>before);
  });

  test(`${dimensions}D suspension compresses on landing, rebounds and settles above the road`, async t => {
    const world = await setup(t);
    floor(world);
    const car = world.vehicle({position:v(0,2.75)});
    const initial = car.wheels;
    assert.equal(initial.length,dimensions === 2 ? 2 : 4);
    assert.ok(initial.every(w => !w.grounded && w.compression === 0));
    let peak = 0, rebound = false;
    for (let i=0;i<150;i++) {
      world.step();
      for (const wheel of car.wheels) {
        assert.ok(wheel.compression >= 0 && wheel.compression <= car.travel);
        if (wheel.grounded) near(wheel.position[1],car.radius,.002);
      }
      peak = Math.max(peak,car.compression);
      if (car.body.velocity[1] > .3) rebound = true;
    }
    assert.ok(rebound && peak > car.compression*1.5);
    assert.ok(car.wheels.every(w => w.grounded));
    // The default stiffness is 60 N/m per kg of load. The solver integrates
    // damping and gravity at discrete times, so allow a small static offset.
    near(car.compression,9.81/60,.02);
    const y = car.body.position[1];
    near(y,car.radius + car.travel - car.compression + car.body.size[1]*.3);
    advance(world,45);
    near(car.body.position[1],y,.005);
    assert.equal(initial[0].compression,0);
    assert.throws(() => { car.wheels[0].position[1] = 0; });
    assert.throws(() => { car.wheels.pop(); });
  });

  test(`${dimensions}D traction transfers load, braking stops the car and reverse changes wheel spin`, async t => {
    const world = await setup(t);
    floor(world);
    const car = world.vehicle({position:v(0,1.2)});
    advance(world,90);
    advance(world,60,car,{throttle:1});
    assert.ok(car.speed > 6 && car.body.position[0] > 3);
    const rear = car.wheels.find(w => w.mount[0] < car.body.position[0]);
    const front = car.wheels.find(w => w.mount[0] > car.body.position[0]);
    assert.ok(rear.compression > front.compression);
    assert.ok(rear.spin < 0);
    const before = car.speed;
    advance(world,15);
    assert.ok(car.speed < before, 'throttle expires after one tick');
    advance(world,120,car,{brake:1});
    near(car.speed,0,.08);
    const stopped = car.body.position[0];
    advance(world,60,car,{throttle:-1});
    assert.ok(car.speed < -6 && car.body.position[0] < stopped-3);
    // Compare a short segment using a wrapped angle across the spin boundary.
    const spin = car.wheels[0].spin;
    world.step();
    assert.ok(Math.sin(car.wheels[0].spin-spin) > 0);
  });

  test(`${dimensions}D removing the road cuts traction until the next landing`, async t => {
    const world = await setup(t);
    const road = floor(world);
    const car = world.vehicle({position:v(0,1.2)});
    advance(world,80);
    advance(world,30,car,{throttle:1});
    const vx = car.body.velocity[0];
    world.removeBody(road);
    floor(world,{position:v(0,-4.5)});
    advance(world,20,car,{throttle:-1,brake:1});
    assert.ok(car.wheels.every(w => !w.grounded));
    assert.equal(car.compression,0);
    near(car.body.velocity[0],vx);
    assert.ok(car.body.velocity[1] < -3);
    advance(world,160,car,{brake:1});
    assert.ok(car.wheels.every(w => w.grounded));
    near(car.speed,0,.1);
  });

  test(`${dimensions}D tyres transmit equal and opposite momentum to a dynamic platform`, async t => {
    const world = await setup(t,{gravity:v()});
    const platform = floor(world,{type:'dynamic',mass:1800});
    const car = world.vehicle({position:v(0,1.1),mass:900});
    world.step();
    advance(world,2,car,{throttle:1});
    assert.ok(car.speed > 0 && car.body.velocity[1] > 0);
    for (let axis=0;axis<dimensions;axis++) {
      const balance = platform.mass*platform.velocity[axis] + car.body.mass*car.body.velocity[axis];
      near(balance,0,.01);
    }
  });

  test(`${dimensions}D invalid vehicle controls and options are atomic and retired vehicles stop responding`, async t => {
    const world = await setup(t);
    for (const options of [{size:v(-1,1,1)},{mass:0},{radius:NaN},{travel:0},{grip:-1},
      {stiffness:0},{damping:-1},{acceleration:0},{maxSpeed:Infinity},{position:[1]}])
      assert.throws(() => world.vehicle(options));
    assert.equal(world.bodies.length,0);
    floor(world);
    const car = world.vehicle({position:v(0,1.2)});
    advance(world,60);
    car.drive({throttle:1});
    for (const input of [{throttle:2},{throttle:NaN},{brake:-1},{brake:1.1},{steer:Infinity},{steer:-2}])
      assert.throws(() => car.drive(input));
    if (dimensions === 2) assert.throws(() => car.drive({steer:.5}));
    world.step();
    assert.ok(car.speed > .1);
    world.removeBody(car.body);
    assert.throws(() => car.speed);
    assert.throws(() => car.drive());
    assert.throws(() => car.wheels);
    assert.throws(() => car.compression);
    world.step();
    const another = world.vehicle({position:v(0,1.2)});
    world.free();
    assert.throws(() => another.wheels);
    assert.throws(() => another.drive({throttle:1}));
    assert.throws(() => world.vehicle());
  });

  if (dimensions === 3) test('3D steering rotates only the front tyres and bends the driven path in either direction', async t => {
    for (const sign of [-1,1]) {
      const world = await setup(t);
      floor(world);
      const car = world.vehicle({position:v(0,1.2)});
      advance(world,90);
      advance(world,60,car,{throttle:1,steer:sign*.65});
      assert.ok(car.body.position[0] > 3 && sign*car.body.position[2] > .7);
      assert.ok(sign*car.body.velocity[2] > 2);
      assert.equal(car.wheels.filter(w => sign*w.steer > 0).length,2);
      for (const wheel of car.wheels) {
        assert.equal(wheel.steer !== 0,wheel.mount[0] > car.body.position[0]);
      }
      world.step();
      assert.ok(car.wheels.every(w => w.steer === 0));
    }
  });
}
