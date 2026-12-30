import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhysicsWorld,createSoftBody,createStructure} from '@lowtolerance/taf/physics';

function step(world, count) {
  for (let i=0; i<count; i++) world.step();
}
const distance = (a,b) => Math.hypot(...a.position.map((x,i)=>x-b.position[i]));
const near = (actual,expected,epsilon=.001) =>
  assert.ok(Math.abs(actual-expected)<epsilon,actual+' expected near '+expected);

for (const dimensions of [2,3]) {
  const v = (x=0,y=0,z=0) => [x,y,z].slice(0,dimensions);
  const unit = v(1,1,1);
  async function setup(t,options) {
    const world = await createPhysicsWorld({dimensions,gravity:v(),...options});
    t.after(() => world.free());
    return world;
  }

  test(dimensions+'D structural damage severs only exhausted bonds and preserves the pieces',async t=>{
    const world = await setup(t);
    const [a,b,c,d] = [0,1,2,3].map(x=>world.box({position:v(x),size:unit}));
    const wall = createStructure(world,{strength:8,bonds:[{a,b},{a:b,b:c,strength:3},{a:c,b:d}]});
    assert.deepEqual(wall.groups(),[[a,b,c,d]]);
    assert.equal(wall.damage(b,2),0);
    assert.deepEqual(wall.bonds.map(e=>e.health),[6,1,8]);
    assert.equal(wall.damage(b,1),1);
    assert.deepEqual(wall.groups(),[[a,b],[c,d]]);
    assert.ok(wall.bonds[1].broken);
    assert.equal(wall.damage(b,1),0);
    assert.equal(world.snapshot().joints.length,2);
    c.applyImpulse(v(6));
    step(world,20);
    assert.ok(c.position[0]>2.9 && d.position[0]>3.9);
    near(b.position[0],1);
    world.removeBody(c);
    assert.deepEqual(wall.groups(),[[a,b],[d]]);
    assert.equal(wall.bonds[2].health,0);
    assert.throws(()=>wall.damage(c,1));
    wall.free();
    wall.free();
    assert.deepEqual(world.joints,[]);
    assert.deepEqual(world.bodies,[a,b,d]);
    assert.deepEqual(wall.groups(),[]);
    assert.throws(()=>wall.damage(a,1));
  });

  test(dimensions+'D repeated impacts consume measured normal impulses at CCD substeps',async t=>{
    for (const tickRate of [30,60,120]) {
      const world = await setup(t,{tickRate});
      const a=world.box({type:'fixed',size:unit,position:v(0,-1)});
      const b=world.box({size:unit});
      const wall=createStructure(world,{bonds:[{a,b}],strength:12,impactThreshold:1});
      const [seam]=wall.bonds;
      const hit=()=>{
        const shot=world.ball({position:v(-2),velocity:v(8),radius:.2,ccd:true});
        step(world,tickRate*.25);
        const momentumLost=8-shot.velocity[0];
        world.removeBody(shot);
        return momentumLost;
      };
      const first=hit();
      assert.ok(first>7.9);
      near(seam.health,12-(first-1));
      assert.equal(world.joints.length,1);
      hit();
      assert.ok(seam.broken);
      assert.equal(world.joints.length,0);
      assert.deepEqual(wall.groups(),[[a],[b]]);
    }
  });

  test(dimensions+'D rotated structural rest poses stay aligned until a speed break',async t=>{
    const world=await setup(t);
    const rotation=dimensions===2?Math.PI/2:[0,0,1,1];
    const a=world.box({type:'fixed',rotation,size:unit});
    const b=world.box({position:v(0,1),rotation,size:unit});
    const wall=createStructure(world,{bonds:[{a,b,breakSpeed:3}]});
    near(wall.bonds[0].joint.anchorA[0],.5);
    step(world,10);
    near(b.position[0],0);
    near(b.position[1],1);
    b.applyImpulse(v(0,4));
    world.step();
    assert.equal(world.breaks[0].joint,wall.bonds[0].joint);
    assert.ok(wall.bonds[0].broken);
    assert.equal(wall.damage(b,1),0);
    world.free();
    wall.free();
    assert.throws(()=>createStructure(world,{bonds:[{a,b}]}));
  });

  test(dimensions+'D structure validation rejects duplicate or foreign welds without a partial graph',async t=>{
    const world=await setup(t), foreign=await setup(t);
    const [a,b,c]=[0,1,2].map(x=>world.box({position:v(x),size:unit}));
    const other=foreign.ball({radius:.25}), sensor=world.ball({radius:.25,sensor:true});
    const rotated=world.box({size:unit,rotation:dimensions===2?.5:[0,1,0,0]});
    for (const link of [{a,b:a},{a:b,b:a},{a:c,b:other},{a:c,b:rotated},
      {a:c,b:sensor},{a:c,b,strength:0},{a:c,b,breakSpeed:Infinity}]) {
      assert.throws(()=>createStructure(world,{bonds:[{a,b},link]}));
      assert.deepEqual(world.joints,[]);
    }
    for (const options of [{bonds:[]},{strength:NaN},{impactThreshold:-1}])
      assert.throws(()=>createStructure(world,{bonds:[{a,b}],...options}));
    const wall=createStructure(world,{bonds:[{a,b}]});
    for(const amount of [-1,NaN,Infinity]) assert.throws(()=>wall.damage(b,amount));
    assert.throws(()=>wall.damage(c,1));
    assert.ok(Object.isFrozen(wall.bonds[0]) && Object.isFrozen(wall.groups()[0]));
    world.removeJoint(wall.bonds[0].joint);
    assert.deepEqual(wall.groups(),[[a],[b]]);
    world.step();
    wall.free();
  });

  test(dimensions+'D spring lattice deforms, resists shear and recovers while conserving momentum',async t=>{
    const world=await setup(t);
    const soft=createSoftBody(world,{position:v(),size:v(1.6,1.6,1.6),mass:2,material:'wood',layer:8});
    assert.equal(soft.nodes.length,1<<dimensions);
    assert.equal(soft.springs.length,dimensions===2?6:28);
    assert.equal(soft.nodes.reduce((s,b)=>s+b.mass,0),2);
    assert.ok(soft.nodes.every(n=>n.layer===8 && n.material==='wood'));
    const [a,b]=soft.nodes;
    const diagonal=soft.nodes.at(-1);
    const rest=distance(a,b);
    near(rest,.96);
    near(distance(a,diagonal),Math.sqrt(dimensions)*rest);
    a.applyImpulse(v(.75,.1));
    step(world,2);
    assert.ok(distance(a,b)<rest-.02);
    assert.ok(distance(a,diagonal)<Math.sqrt(dimensions)*rest-.005);
    step(world,58);
    for (const spring of soft.springs) near(distance(spring.a,spring.b),spring.length);
    near(soft.center[0],.375);
    near(soft.center[1],.05);
    soft.applyImpulse(v(0,2));
    step(world,60);
    near(soft.center[1],1.1);
    const frame=world.snapshot();
    assert.equal(frame.joints.length,soft.springs.length);
    world.removeBody(a);
    soft.applyImpulse(v(1));
    soft.free();
    soft.free();
    assert.deepEqual(world.bodies,[]);
    assert.deepEqual(world.joints,[]);
    assert.throws(()=>soft.center);
    assert.throws(()=>soft.applyImpulse(v()));
  });

  test(dimensions+'D spring lattice rejects invalid settings and cleans up torn springs',async t=>{
    const world=await setup(t);
    const opts={position:v(),size:unit};
    for(const invalid of [{position:[]},{size:v(0,2,2)},{mass:'2'},{damping:-1},{material:'foam'},
      {stiffness:0},{radius:.3},{mask:-1},{velocity:v(Infinity)},{breakSpeed:0},{position:v(1e25)}]){
      assert.throws(()=>createSoftBody(world,{...opts,...invalid}));
      assert.deepEqual(world.bodies,[]);
      assert.deepEqual(world.joints,[]);
    }
    const soft=createSoftBody(world,{...opts,breakSpeed:1});
    assert.throws(()=>soft.applyImpulse(v(NaN)));
    assert.ok(soft.nodes.every(n=>n.velocity.every(x=>x===0)));
    soft.nodes[0].applyImpulse(v(-1));
    world.step();
    assert.ok(world.breaks.length>0 && world.breaks.every(e=>soft.springs.includes(e.joint)));
    soft.free();
    assert.deepEqual(world.joints,[]);
    assert.deepEqual(world.breaks,[]);
  });
}
