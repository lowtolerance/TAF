import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhysicsWorld} from '@lowtolerance/taf/physics';

const near = (value, expected, tolerance = .001) =>
  assert.ok(Math.abs(value - expected) <= tolerance, `${value} ≈ ${expected}`);

for (const dimensions of [2,3]) {
  const v = (x=0,y=0,z=0) => [x,y,z].slice(0,dimensions);
  async function setup(t, options) {
    const world = await createPhysicsWorld({dimensions, gravity:v(), ...options});
    t.after(() => world.free());
    return world;
  }

  test(`${dimensions}D • first tick CCD reports the nearer thin wall and retains an immutable impact`, async t => {
    const world = await setup(t);
    const shot = world.projectile({position:v(), velocity:v(300), radius:.035});
    const wall = x => world.box({position:v(x), size:v(.01,2,2), type:'fixed'});
    wall(3);
    const target = wall(2);
    assert.equal(shot.ccd,true);
    world.step();
    assert.equal(world.impacts.length,1);
    const [hit] = world.impacts;
    assert.equal(hit.projectile,shot);
    assert.equal(hit.target,target);
    near(hit.position[0],1.995);
    assert.throws(() => { hit.position[0] = 9; });
    assert.throws(() => shot.position);
    world.removeBody(target);
    assert.equal(world.impacts[0],hit);
    world.step();
    assert.deepEqual(world.impacts,[]);
    near(hit.position[0],1.995);
  });

  test(`${dimensions}D • CCD also stops a regular body, and shots transfer momentum to a moving prop`, async t => {
    const world = await setup(t);
    world.box({position:v(2,5),size:v(.01,2,2),type:'fixed'});
    const body = world.ball({position:v(0,5),velocity:v(300),radius:.05,ccd:true});
    const prop = world.box({position:v(2),velocity:v(-60),size:v(.01,2,2)});
    world.projectile({position:v(),velocity:v(300),radius:.035,mass:.1});
    world.step();
    assert.ok(body.position[0] < 2);
    assert.ok(world.bodies.includes(body));
    const [hit] = world.impacts;
    assert.equal(hit.target,prop);
    near(hit.position[0],1.995-60*(1.995-.035)/360);
    assert.ok(prop.velocity[0] > -60);
  });

  test(`${dimensions}D • crossing shots and a simultaneous volley resolve in the same tick`, async t => {
    const world = await setup(t);
    const a = world.projectile({position:v(),velocity:v(120),radius:.035});
    const b = world.projectile({position:v(2),velocity:v(-120),radius:.035});
    for (let i=1;i<=12;i++) {
      world.box({type:'fixed',position:v(i*.45,i),size:v(.01,.7,1)});
      world.projectile({position:v(0,i),velocity:v(380),radius:.02});
    }
    world.step();
    assert.equal(world.impacts.length,14);
    assert.equal(world.bodies.length,12);
    assert.equal(world.impacts.find(hit => hit.projectile === a).target,b);
    assert.equal(world.impacts.find(hit => hit.projectile === b).target,a);
    for (const hit of world.impacts) {
      if (hit.target === a || hit.target === b) near(hit.position[0],1);
      else near(hit.position[0],hit.target.position[0]-.005);
    }
  });

  test(`${dimensions}D • swept radius clips a corner, clears an offset and meets a crossing lift`, async t => {
    const world = await setup(t);
    const corner = world.box({type:'fixed',position:v(1),size:v(.05,1,1)});
    const lift = world.box({type:'kinematic',position:v(2,5),size:v(.05,.05,.05),velocity:v(0,-240)});
    const launch = (y,speed) => world.projectile({position:v(0,y),velocity:v(speed),radius:.05});
    const clip = launch(.54,180);
    const miss = launch(.7,180);
    const crossing = launch(3,240);
    world.step();
    assert.ok(world.bodies.includes(miss));
    assert.equal(world.impacts.length,2);
    const edge = world.impacts.find(hit => hit.projectile === clip);
    assert.equal(edge.target,corner);
    near(edge.position[0],.975);
    near(edge.position[1],.5);
    const moving = world.impacts.find(hit => hit.projectile === crossing);
    assert.equal(moving.target,lift);
    near(moving.position[0],1.975);
  });

  test(`${dimensions}D • gravity, timeouts and manual cleanup use the fixed tick`, async t => {
    const world = await setup(t,{tickRate:30,gravity:v(0,-12)});
    const shot = world.projectile({position:v(),velocity:v(6),gravityScale:0,lifetime:.1});
    const other = world.projectile({position:v(0,3),velocity:v(6)});
    world.step();
    world.step();
    near(shot.position[0],.4);
    near(shot.position[1],0);
    near(other.velocity[1],-.8);
    world.removeBody(other);
    world.step();
    assert.equal(world.bodies.length,0);
    assert.equal(world.impacts.length,0);
    world.free();
    assert.throws(() => world.projectile({position:v(),velocity:v()}));
    assert.throws(() => world.explode({position:v(),radius:5,impulse:1}));
  });

  test(`${dimensions}D • blasts apply radial impulse with linear falloff and respect mass and range`, async t => {
    const world = await setup(t);
    const ball = (position,mass=1,type='dynamic') => world.ball({position,mass,type,radius:.1});
    const center = ball(v()), nearBody = ball(v(-1)), farBody = ball(v(3),2);
    const edge = ball(v(4)), fixed = ball(v(0,2),1,'fixed'), lift = ball(v(0,-2),1,'kinematic');
    const depth = dimensions === 3 && ball(v(0,0,-1));
    const affected = world.explode({position:v(),radius:4,impulse:8});
    assert.deepEqual(affected,[center,nearBody,farBody,depth].filter(Boolean));
    near(center.velocity[1],8);
    near(nearBody.velocity[0],-6);
    near(farBody.velocity[0],1);
    if (depth) near(depth.velocity[2],-6);
    for (const body of [edge,fixed,lift]) near(Math.hypot(...body.velocity),0);
    assert.deepEqual(world.explode({position:v(),radius:5,impulse:0}),[]);
  });

  test(`${dimensions}D • invalid shots and blasts leave the world unchanged`, async t => {
    const world = await setup(t);
    for (const options of [{lifetime:0},{lifetime:Infinity},{gravityScale:NaN},
      {velocity:[1]},{radius:-1},{mass:0},{position:v(NaN)}])
      assert.throws(() => world.projectile({position:v(),velocity:v(4),...options}));
    assert.throws(() => world.ball({radius:1,ccd:'yes'}));
    assert.equal(world.bodies.length,0);
    const body = world.ball({position:v(1),radius:.1});
    for (const options of [{impulse:-1},{radius:0},{position:[1]},{radius:NaN}])
      assert.throws(() => world.explode({position:v(),radius:2,impulse:4,...options}));
    near(Math.hypot(...body.velocity),0);
  });
}
