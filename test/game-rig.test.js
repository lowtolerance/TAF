import test from 'node:test';
import assert from 'node:assert/strict';
import {createRig,createRagdollRig,readRagdollPose,createRagdollBlend,driveRagdoll,createWorld}
  from '@lowtolerance/taf/game';
import {createPhysicsWorld,createRagdoll} from '@lowtolerance/taf/physics';

const pi=Math.PI;
const point=(x=0,y=0)=>({x,y});
const near=(x,y,epsilon=1e-8)=>assert.ok(Math.abs(x-y)<epsilon,x+' expected near '+y);

test('FK resolves unordered bones and local offsets against immutable bind angles',()=>{
  const child={name:'child',parent:'root',length:4,angle:-pi/2,offset:point(1,-1)};
  const rig=createRig({bones:[child,{name:'root',length:3}]});
  child.offset.y=20;
  const {root,child:hand}=rig.forward({}, {x:3,y:1,angle:pi/2});
  near(root.endX,3);
  near(root.endY,4);
  near(hand.x,4);
  near(hand.y,5);
  near(hand.endX,8);
  near(hand.endY,5);
  const a={root:pi-.1}, b={root:-pi+.1};
  near(rig.blend(a,b,.5).root,pi);
  near(rig.blend(a,b,.5).child,-pi/2);
  near(rig.blend(a,b,1).root,b.root);
  assert.equal(a.root,pi-.1);
});

test('large rotations keep shortest-arc blends reusable and preserve small joint offsets',()=>{
  const rig=createRig({bones:[{name:'a',length:1},{name:'b',parent:'a',length:1}]});
  for (const sign of [-1,1]) {
    const angle=sign*1e12, from={a:angle}, to={a:angle-sign*5};
    const midway=rig.blend(from,to,.5);
    const {a}=rig.forward(midway);
    // The shorter arc runs outward across the input bound in each direction.
    const expected=Math.atan2(Math.sin(angle),Math.cos(angle))+sign*(pi-2.5);
    near(a.endX,Math.cos(expected));
    near(a.endY,Math.sin(expected));
    assert.equal(rig.blend(midway,from,1).a,angle);
    const root={x:0,y:0,angle};
    const {tip}=rig.solveIK({root,end:'b',target:point(1,1)});
    near(tip.x,1);
    near(tip.y,1);
  }
});

test('a two-bone chain plants either elbow on a rotated rig without disturbing siblings',()=>{
  const rig=createRig({bones:[
    {name:'body',length:3},{name:'leg',parent:'body',length:5,offset:point(0,1)},
    {name:'shin',parent:'leg',length:4},{name:'arm',parent:'body',length:3},
  ]});
  const pose={body:pi/4,arm:1}, root={x:1,y:2,angle:pi/4};
  const target=point(4,7);
  for (const bend of [-1,1]) {
    const result=rig.solveIK({pose,root,end:'shin',target,bend});
    assert.equal(result.reachable,true);
    assert.equal(Math.sign(result.pose.shin),bend);
    near(result.tip.x,target.x);
    near(result.tip.y,target.y);
    const {leg,shin}=rig.forward(result.pose,root);
    near(Math.hypot(leg.endX-leg.x,leg.endY-leg.y),5);
    near(Math.hypot(shin.endX-shin.x,shin.endY-shin.y),4);
    assert.equal(result.pose.arm,1);
  }
  assert.deepEqual(pose,{body:pi/4,arm:1});
});

test('IK limits keep segment lengths for folded, too close, fully extended and distant targets',()=>{
  for (const [a,b] of [[3,4],[5,3],[3,3],[1e6,1e6]]) {
    const rig=createRig({bones:[{name:'a',length:a},{name:'b',length:b,parent:'a'}]});
    for (const x of [0,.003,.5,Math.abs(a-b),a+b,100]) {
      const {reachable,tip}=rig.solveIK({target:point(x),end:'b'});
      assert.equal(reachable,x>=Math.abs(a-b) && x<=a+b);
      near(tip.x,Math.max(Math.abs(a-b),Math.min(a+b,x)));
      near(tip.y,0);
    }
  }
});

test('invalid topology, ambiguous poses and invalid solve requests are rejected',()=>{
  const a={name:'a',length:1};
  for (const bones of [[],[a,a],[{...a,length:0}],[{...a,parent:'missing'}],
    [{...a,name:'__proto__'}],[{...a,parent:'b'},{name:'b',parent:'a',length:1}]])
    assert.throws(()=>createRig({bones}));
  const rig=createRig({bones:[a,{name:'b',parent:'a',length:1,offset:point(1)}]});
  for (const pose of [{a:Infinity},{missing:0},{a:null},[]])
    assert.throws(()=>rig.forward(pose));
  assert.throws(()=>rig.forward({},{x:0,y:NaN}));
  assert.throws(()=>rig.blend({},{},1.5));
  assert.throws(()=>rig.solveIK({end:'a',target:point()}));
  assert.throws(()=>rig.solveIK({end:'b',target:point()}));
  assert.throws(()=>createRagdollBlend({recoveryTicks:-1}));
});

for (const dimensions of [2,3]) {
  const v=(x=0,y=0,z=0)=>[x,y,z].slice(0,dimensions);
  test(dimensions+'D ragdoll renders live joint motion and transitions back through saved recovery',async t=>{
    const world=await createPhysicsWorld({dimensions,gravity:v()});
    t.after(()=>world.free());
    const doll=createRagdoll(world,{position:v(2,3),scale:.5});
    const rig=createRagdollRig({scale:.5}), rest=readRagdollPose(doll);
    const segments=rig.forward(rest.pose,rest.root);
    near(segments.leftShin.endY,3-2.03*.5);
    near(segments.rightUpperArm.x,2+.56*.5);
    near(segments.head.endY,3+1.19*.5);
    const transition=createRagdollBlend({fallTicks:2,recoveryTicks:4});
    const animation={root:point(6,3),pose:{leftForearm:1}};
    const start=transition.start(animation);
    const falling=transition.step(start,animation,doll);
    assert.equal(falling.mode,'falling');
    near(falling.root.x,4);
    near(falling.pose.leftForearm,.5);
    doll.parts.leftForearm.applyImpulse(v(-2));
    for (let i=0;i<10;i++) world.step();
    const hit=transition.step(falling,animation,doll);
    assert.equal(hit.mode,'ragdoll');
    assert.deepEqual(hit.pose,readRagdollPose(doll).pose);
    assert.ok(Math.abs(hit.pose.leftForearm)>.1);
    const {leftForearm:arm}=rig.forward(hit.pose,hit.root);
    near((arm.x+arm.endX)/2,doll.parts.leftForearm.position[0],.02);
    near((arm.y+arm.endY)/2,doll.parts.leftForearm.position[1],.02);
    const rising=transition.step(hit,animation);
    assert.equal(rising.mode,'recovering');
    assert.ok(rising.root.x>hit.root.x && rising.root.x<6);
    const interrupted=transition.step(rising,animation,doll);
    assert.equal(interrupted.mode,'falling');
    near(interrupted.root.x,(rising.root.x+hit.root.x)/2);
    const immediate=createRagdollBlend({fallTicks:0,recoveryTicks:0});
    assert.equal(immediate.step(start,animation,doll).mode,'ragdoll');
    assert.equal(immediate.step(hit,animation).mode,'animated');
    doll.free();
    assert.equal(world.bodies.length,0);
    const ecs=createWorld(), id=ecs.spawn({handoff:rising});
    ecs.restore(JSON.parse(JSON.stringify(ecs.snapshot())));
    let state=ecs.get(id,'handoff');
    assert.deepEqual(state,rising);
    assert.throws(()=>transition.step({...state,ticks:4},animation));
    for (let i=0;i<3;i++) state=transition.step(state,animation);
    assert.deepEqual(state,start);
  });

  test(dimensions+'D driven recovery engages real motors, respects stops and ignores detached joints',async t=>{
    const world=await createPhysicsWorld({dimensions,gravity:v()});
    t.after(()=>world.free());
    const doll=createRagdoll(world,{position:v(0,2)});
    assert.throws(()=>driveRagdoll(world,doll,{}, {stiffness:-1}));
    assert.ok(world.joints.every(j=>j.motor===null));
    assert.equal(driveRagdoll(world,doll,{head:2,leftForearm:-1,rightForearm:1}),9);
    near(world.joints.find(j=>j.b===doll.parts.head).motor.position,.6);
    for (let i=0;i<60;i++) world.step();
    assert.ok(readRagdollPose(doll).pose.rightForearm>.5);
    driveRagdoll(world,doll,{});
    for (let i=0;i<60;i++) world.step();
    assert.ok(Math.abs(readRagdollPose(doll).pose.rightForearm)<.3);
    world.removeJoint(doll.joints[0]);
    assert.equal(driveRagdoll(world,doll,null),8);
    assert.ok(world.joints.every(j=>j.motor===null));
    doll.free();
    assert.throws(()=>driveRagdoll(world,doll,{}));
  });
}
