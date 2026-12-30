import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPhysicsWorld} from '@lowtolerance/taf/physics';

function near(actual,expected,tolerance=1e-4) {
  assert.ok(Math.abs(actual-expected)<=tolerance,actual+' expected near '+expected);
}

for(const dimensions of [2,3]) {
  const depth=dimensions===3;
  const v=(x=0,y=0,z=0)=>[x,y,z].slice(0,dimensions);
  const field={kind:'water',size:v(20,20,20),position:v(0,-10)};
  const unit=v(1,1,1);
  async function setup(t,options={}) {
    const world=await createPhysicsWorld({dimensions,...options});
    t.after(()=>world.free());
    return world;
  }

  test(dimensions+'D water measures clipped boxes, convex parts and curved solids before stepping',async t=>{
    const w=await setup(t), water=w.environment(field);
    const ball=w.ball({radius:1});
    const half=water.sample(ball);
    near(half.fraction,.5);
    near(half.volume,depth?2*Math.PI/3:Math.PI/2);
    near(half.center[1],depth?-3/8:-4/(3*Math.PI));
    const tiny=w.environment({...field,size:unit,position:v()});
    near(tiny.sample(ball).volume,1);
    near(water.sample(w.capsule({radius:1,halfHeight:1})).fraction,.5);
    const box=w.box({size:v(2,2,2)});
    const side=w.environment({...field,position:v(1,1,1),size:v(2,2,2)});
    const corner=side.sample(box);
    near(corner.fraction,depth?.125:.25);
    near(corner.volume,1);
    for(const x of corner.center) near(x,.5);
    const hull=w.convex({points:depth?[[0,-1,0],[1,-1,0],[0,-1,1],[0,1,0]]:
      [[0,-1],[1,-1],[0,1]]});
    // Only the top similar triangle/tetrahedron is out of the water.
    near(water.sample(hull).fraction,depth?.875:.75);
    const part=w.compound({parts:[
      {shape:'box',position:v(-3,-1),size:unit},
      {shape:'box',position:v(3,2),size:v(2,2,2)}]});
    const result=water.sample(part);
    near(result.fraction,1/(1+2**dimensions));
    near(result.volume,1);
    assert.deepEqual(result.center,v(-3,-1));
    assert.equal(side.sample(part).volume,0);
    assert.equal(w.tick,0);
    assert.ok(Object.isFrozen(half) && Object.isFrozen(half.center));
  });

  test(dimensions+'D displaced weight floats a light hull, leaves dense cargo sinking and follows gravity',async t=>{
    const w=await setup(t);
    const water=w.environment({...field,drag:5});
    const hull=w.box({position:v(-2,1.4),size:v(2,1,1),mass:1});
    const cargo=w.box({position:v(2,-2),size:unit,mass:3});
    for(let i=0;i<90;i++) w.step();
    assert.ok(cargo.position[1]<-3);
    for(let i=0;i<270;i++) w.step();
    near(water.sample(hull).fraction,.5,.02);
    near(hull.velocity[1],0,.03);
    const before=hull.position[1];
    w.setGravity(v(0,-3));
    for(let i=0;i<60;i++) w.step();
    near(hull.position[1],before,.05);
    assert.equal(w.triggers.length,0);
    water.remove();
    w.step();
    assert.ok(hull.velocity[1]<-.035);
  });

  test(dimensions+'D off-centre displacement rolls a compound and clears both force and torque',async t=>{
    const w=await setup(t);
    const water=w.environment({...field,drag:0});
    const hull=w.compound({parts:[-1,1].map(x=>({shape:'box',position:v(x),size:unit})),
      rotation:depth?[0,0,Math.sin(.15),Math.cos(.15)]:.3});
    const angle=()=>depth?2*Math.atan2(hull.rotation[2],hull.rotation[3]):hull.rotation;
    const first=angle();
    assert.ok(water.sample(hull).center[0]<-.4);
    hull.applyForce(v(6));
    w.step();
    const second=angle();
    assert.ok(second<first);
    near(hull.velocity[0],.1);
    near(hull.velocity[1],0);
    water.remove();
    w.step();
    const third=angle();
    near(hull.velocity[0],.1);
    near(hull.velocity[1],-9.81/60);
    w.step();
    near(third-angle(),second-third,1e-6);
  });

  for(const tickRate of [1,2]) test(dimensions+'D wind blends with current and wakes idle cargo at '+tickRate+' Hz',async t=>{
    const w=await setup(t,{gravity:v(),tickRate});
    const current=w.environment({...field,flow:v(4),drag:50});
    const wind=w.environment({...field,kind:'wind',flow:v(-2),drag:100});
    const cube=w.box({size:unit,position:v(0,-4),velocity:v(6)});
    w.step();
    near(cube.velocity[0],0);
    for(let i=0;i<4*tickRate;i++) w.step();
    assert.equal(cube.sleeping,false);
    current.remove();
    wind.setFlow(v(-1,0,2));
    w.step();
    near(cube.velocity[0],-1);
    if(depth) near(cube.velocity[2],2);
    wind.remove();
    wind.remove();
    cube.setVelocity(v(4));
    w.step();
    near(cube.velocity[0],4);
    assert.throws(()=>wind.sample(cube),/removed/);
    assert.throws(()=>wind.setFlow(v()),/removed/);
  });

  test(dimensions+'D environment masks, dry bodies, sensors and foreign or retired handles',async t=>{
    const w=await setup(t,{gravity:v()}), other=await setup(t);
    const water=w.environment({...field,flow:v(3),mask:0x8000});
    const opts={layer:0x8000,mask:0,radius:.5};
    const wet=w.ball({...opts,position:v(0,-2)});
    const excluded=w.ball({layer:1,position:v(0,-2),radius:.5});
    const sensor=w.ball({...opts,position:v(0,-2),sensor:true});
    const dry=w.ball({...opts,position:v(0,1)});
    const moving=w.ball({...opts,type:'kinematic',position:v(0,-2)});
    w.step();
    assert.ok(wet.velocity[0]>0);
    assert.equal(water.sample(wet).fraction,1);
    for(const body of [excluded,sensor,dry]) {
      assert.equal(water.sample(body).fraction,0);
      assert.equal(body.velocity[0],0);
    }
    assert.equal(moving.velocity[0],0);
    assert.throws(()=>water.sample(other.ball({radius:1})),/world/);
    w.removeBody(wet);
    assert.throws(()=>water.sample(wet),/world/);
    const fresh=w.ball({...opts,position:v(0,2)});
    assert.equal(water.sample(fresh).fraction,0);
    w.free();
    assert.throws(()=>water.sample(fresh),/freed/);
    assert.throws(()=>water.setFlow(v()),/freed/);
    assert.throws(()=>w.environment(field),/freed/);
    water.remove();
  });

  test(dimensions+'D environment options are detached, validated and atomic',async t=>{
    const w=await setup(t);
    for(const bad of [{kind:'storm'},{position:[1]},{size:v(0,1,1)},{drag:-1},{flow:v(NaN)},
      {buoyancy:-1},{kind:'wind',buoyancy:1},{mask:65536}]) assert.throws(()=>w.environment({...field,...bad}));
    const position=v(0,-1),size=v(2,2,2),flow=v(4);
    const env=w.environment({...field,position,size,flow});
    position[0]=size[0]=flow[0]=10;
    assert.ok(Object.isFrozen(env) && Object.isFrozen(env.flow));
    assert.equal(env.size[0],2);
    assert.equal(env.position[0],0);
    assert.equal(env.flow[0],4);
    assert.throws(()=>env.setFlow(v(Infinity)));
    assert.equal(env.flow[0],4);
    assert.equal(w.bodies.length,0);
  });
}
