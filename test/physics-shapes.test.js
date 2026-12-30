import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhysicsWorld, readPhysicsSnapshot, diffPhysicsSnapshots, applyPhysicsDelta} from '@lowtolerance/taf/physics';

const wire = value => JSON.parse(JSON.stringify(value));
const near = (a,b,error=.01) => assert.ok(Math.abs(a-b)<error,`${a} should be within ${error} of ${b}`);
function advance(world,ticks) {
  for (let i=0;i<ticks;i++) world.step();
}

for (const dimensions of [2,3]) {
  const v = (x=0,y=0,z=0) => [x,y,z].slice(0,dimensions);
  const rotation = dimensions === 2 ? Math.PI/2 : [0,0,1,1];
  const points = () => {
    const base = [[0,-.5],[2,0],[-2,-1],[2,-1],[-2,0]];
    return dimensions === 2 ? base : base.flatMap(([x,y])=>[v(x,y,2),v(x,y,-2)]);
  };
  async function setup(t,gravity=v()) {
    const world = await createPhysicsWorld({dimensions,gravity});
    t.after(() => world.free());
    return world;
  }

  test(`${dimensions}D capsule caps and a hull from unordered points support a falling body`, async t => {
    const world = await setup(t,v(0,-10));
    const cloud = points();
    const floor = world.convex({type:'fixed',points:cloud});
    const capsule = world.capsule({radius:.5,halfHeight:.75,position:v(0,3)});
    cloud[0][0] = 100;
    assert.deepEqual(floor.points,points());
    assert.throws(()=>{floor.points[0][0]=100;});
    advance(world,85);
    near(capsule.position[1],1.25);
    near(capsule.velocity[1],0);
    assert.deepEqual(readPhysicsSnapshot(wire(world.snapshot())).bodies,world.snapshot().bodies);
  });

  test(`${dimensions}D compound children use local positions and rotations and leave a gap`, async t => {
    const world = await setup(t,v(0,-10));
    const floor = world.compound({type:'fixed',parts:[
      {shape:'box',size:v(1,4,1),rotation,position:v(3)},
      {shape:'ball',radius:.5,position:v(-3)}
    ]});
    const [left,gap,right] = [-3,0,1.5].map(x=>world.ball({radius:.25,position:v(x,3)}));
    advance(world,60);
    near(left.position[1],.75);
    near(right.position[1],.75);
    assert.ok(gap.position[1]<0);
    world.removeBody(floor);
    advance(world,30);
    assert.ok(left.position[1]<0 && right.position[1]<0);
  });

  test(`${dimensions}D a compound receives mass and explosion impulses once per body`, async t => {
    const world = await setup(t);
    const body = world.compound({mass:4,parts:[
      {shape:'ball',radius:.5,position:v(-1)}, {shape:'ball',radius:.5,position:v(1)}
    ]});
    body.applyImpulse(v(4));
    near(body.velocity[0],1);
    const affected = world.explode({position:v(-5),radius:10,impulse:8});
    assert.deepEqual(affected,[body]);
    near(body.velocity[0],2);
  });

  test(`${dimensions}D a projectile strikes an offset second child on a dynamic compound`, async t => {
    const world = await setup(t);
    const target = world.compound({position:v(2,6),parts:[
      {shape:'ball',radius:.25}, {shape:'box',size:v(.2,2,2),position:v(0,-6)}
    ]});
    world.projectile({position:v(),velocity:v(300),radius:.035});
    world.step();
    assert.equal(world.impacts[0]?.target,target);
    near(world.impacts[0].position[0],1.9);
  });

  test(`${dimensions}D shots and blasts ignore sensors and check both collision masks`, async t => {
    const world = await setup(t);
    const filter = {layer:2,mask:4};
    const targets = [{layer:4,mask:2,sensor:true},{layer:4,mask:1},{layer:1,mask:2}];
    for (const [i,options] of targets.entries()) {
      world.ball({radius:.1,position:v(.5+i*.5),type:'fixed',...options});
      world.ball({radius:.1,position:v(2+i*.5),...options});
    }
    assert.deepEqual(world.explode({position:v(),radius:10,impulse:2,...filter}),[]);
    const shot = world.projectile({position:v(),velocity:v(300),radius:.035,...filter});
    world.step();
    assert.deepEqual(world.impacts,[]);
    near(shot.position[0],5);
    const target = world.ball({position:v(7),radius:.1,layer:4,mask:2});
    world.step();
    assert.equal(world.impacts[0]?.target,target);
    assert.deepEqual(world.explode({position:v(),radius:10,impulse:2,...filter}),[target]);
  });

  test(`${dimensions}D the solver combines restitution and friction using the selected rules`, async t => {
    for (const [restitutionCombine,expected] of [['average',-3],['max',-4.8],['min',-1.2],['multiply',-.96]]) {
      const world = await setup(t);
      const ball = world.ball({position:v(-2),velocity:v(6),radius:.5,material:'rubber',
        restitution:.8,restitutionCombine});
      assert.equal(ball.friction,1);
      assert.equal(ball.restitution,.8);
      world.box({type:'fixed',size:v(1,10,10),restitution:.2});
      advance(world,25);
      near(ball.velocity[0],expected);
    }
    const world = await setup(t,v(0,-10));
    world.box({type:'fixed',size:v(30,1,10),position:v(0,-.5),friction:1});
    const [slide,stop] = ['min','max'].map((frictionCombine,i)=>world.box({
      position:v(8*i-4,.5),velocity:v(5),size:v(1,1,1),friction:0,frictionCombine
    }));
    advance(world,60);
    near(slide.velocity[0],5);
    near(stop.velocity[0],0,.2);
  });

  test(`${dimensions}D compound snapshots and deltas preserve immutable geometry and material`, async t => {
    const world = await setup(t);
    const baseline = world.snapshot();
    const body = world.compound({material:'ice',frictionCombine:'min',restitutionCombine:'multiply',
      parts:[{shape:'convex',points:points(),rotation},{shape:'capsule',radius:.2,halfHeight:.5,position:v(0,2)}]});
    const frame = world.snapshot();
    const delta = wire(diffPhysicsSnapshots(baseline,frame));
    const copy = applyPhysicsDelta(wire(baseline),delta);
    assert.deepEqual(copy,frame);
    const [replica] = copy.bodies;
    assert.deepEqual(replica.parts,body.parts);
    assert.equal(replica.material,'ice');
    assert.equal(replica.friction,.02);
    assert.equal(replica.frictionCombine,'min');
    assert.equal(replica.restitutionCombine,'multiply');
    assert.throws(()=>{replica.parts[0].points.pop();});
    assert.throws(()=>{body.parts[1].position[0]=1;});
    delta.bodies[0].parts[0].points = [];
    assert.throws(()=>applyPhysicsDelta(baseline,delta));
    assert.deepEqual(copy,frame);
  });

  test(`${dimensions}D invalid geometry and surfaces fail before a body is registered`, async t => {
    const world = await setup(t);
    const ball = {shape:'ball',radius:.5};
    for (const parts of [[],Array(33).fill(ball),[ball,{shape:'compound',parts:[ball]}],
      [ball,{...ball,position:[1]}],[{...ball,rotation:dimensions===2 ? NaN : [0,0,0,0]}]])
      assert.throws(()=>world.compound({parts}));
    for (const cloud of [Array(257).fill(v()),Array(4),[v(),v(),v(),v()],
      [v(),v(1),v(2),v(3)],[...points(),v(Infinity)]])
      assert.throws(()=>world.convex({points:cloud}));
    if (dimensions===3)
      assert.throws(()=>world.convex({points:[v(),v(1),v(0,1),v(1,1)]}));
    assert.throws(()=>world.capsule({radius:.1,halfHeight:0}));
    for (const options of [{material:'constructor'},{frictionCombine:'sum'},{restitutionCombine:0},
      {friction:-1},{restitution:1.1},{friction:NaN}])
      assert.throws(()=>world.ball({radius:1,...options}));
    assert.throws(()=>world.projectile({position:v(),velocity:v(1),layer:0}));
    assert.throws(()=>world.explode({position:v(),radius:10,impulse:2,mask:65536}));
    assert.deepEqual(world.bodies,[]);
    assert.equal(world.ball({radius:1}).id,1);
  });
}
