// Planar, rigid segments. All rotations are local radians from +X. A pose
// can be sparse. The bind angle fills in every joint that has no active key.
const origin={x:0,y:0};
const halfTurn=Math.PI, up=halfTurn/2;
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
// Keep ordinary animation angles intact. Reduce very large turns before
// composing them so small offsets survive and blends stay valid as inputs.
const headingOf=a=>Math.abs(a)>1e6 ? wrap(a) : a;

function check(ok,reason) {
  if (!ok) throw TypeError('Invalid rig '+reason);
}
function scalar(n) {
  check(Number.isFinite(n) && Math.abs(n)<=1e12,'coordinate or angle');
  return n;
}
function point(p) {
  return {x:scalar(p?.x),y:scalar(p?.y)};
}
function record(value) {
  check(value && typeof value==='object' &&
    [Object.prototype,null].includes(Object.getPrototypeOf(value)),'record');
  return value;
}

export function createRig({bones}) {
  check(Array.isArray(bones) && bones.length>0 && bones.length<=256,'bone count');
  const byName=new Map(), ordered=[];
  for (const source of bones) {
    const {name,parent=null,length,angle=0,offset=origin}=record(source);
    check(typeof name==='string' && /^[a-zA-Z0-9_.:/-]{1,64}$/.test(name) &&
      !['__proto__','prototype','constructor'].includes(name) && !byName.has(name),'bone name');
    check(Number.isFinite(length) && length>=1e-6 && length<=1e6,'length');
    byName.set(name,{name,parent,length,angle:scalar(angle),offset:point(offset)});
  }

  const orderedNames=new Set(), active=new Set();
  function visit(name) {
    if (orderedNames.has(name)) return;
    check(byName.has(name) && !active.has(name),'parent or cycle');
    const bone=byName.get(name);
    active.add(name);
    if (bone.parent!==null) visit(bone.parent);
    active.delete(name);
    ordered.push(bone);
    orderedNames.add(name);
  }
  for (const name of byName.keys()) visit(name);

  function complete(pose) {
    const result={};
    for (const {name,angle} of ordered) result[name]=angle;
    for (const name of Reflect.ownKeys(record(pose))) {
      check(byName.has(name),'pose bone');
      result[name]=scalar(pose[name]);
    }
    return result;
  }

  function forward(pose={},root=origin) {
    const angles=complete(pose), result={};
    const {x:rootX,y:rootY}=point(root), rootAngle=scalar(root.angle===undefined ? 0 : root.angle);
    for (const {name,parent,length,offset} of ordered) {
      const base=parent===null ? null : result[parent];
      const heading=headingOf(base?.angle ?? rootAngle);
      const c=Math.cos(heading), s=Math.sin(heading);
      const x=(base?.endX ?? rootX)+c*offset.x-s*offset.y;
      const y=(base?.endY ?? rootY)+s*offset.x+c*offset.y;
      const angle=heading+headingOf(angles[name]);
      result[name]={x,y,angle,endX:x+length*Math.cos(angle),endY:y+length*Math.sin(angle)};
    }
    return result;
  }

  function blend(from,to,weight) {
    check(Number.isFinite(weight) && weight>=0 && weight<=1,'blend weight');
    const a=complete(from), b=complete(to);
    if (weight===0) return a;
    if (weight===1) return b;
    for (const {name} of ordered) {
      if (a[name]===b[name]) continue;
      const start=headingOf(a[name]);
      a[name]=start+wrap(headingOf(b[name])-start)*weight;
    }
    return a;
  }

  // Analytic two-link solve. Clamp distance to the annulus swept by the
  // chain so it never stretches, even at full extension or a folded elbow.
  function solveIK({pose={},root=origin,end,target,bend=1}) {
    const lower=byName.get(end), upper=byName.get(lower?.parent);
    check(upper && !lower.offset.x && !lower.offset.y,'two-bone chain');
    check(bend===1 || bend===-1,'bend sign');
    const angles=complete(pose), segments=forward(angles,root);
    const start=segments[upper.name], {x,y}=point(target);
    const dx=x-start.x, dy=y-start.y, distance=Math.hypot(dx,dy);
    const a=upper.length, b=lower.length, inner=Math.abs(a-b), outer=a+b;
    const r=Math.max(inner,Math.min(outer,distance));
    const direction=distance===0 ? start.angle : Math.atan2(dy,dx);
    // Factored half-angle formulas preserve small hand displacements even
    // when the links are long enough for r² to vanish beside a² or b².
    const elbow=2*Math.atan2(Math.sqrt((outer-r)*(outer+r)),Math.sqrt((r-inner)*(r+inner)));
    const shoulder=2*Math.atan2(Math.sqrt((r-(a-b))*(outer-r)),Math.sqrt((r+(a-b))*(outer+r)));
    const parent=upper.parent===null ? root.angle??0 : segments[upper.parent].angle;
    angles[upper.name]=wrap(direction-headingOf(parent)-bend*shoulder);
    angles[end]=bend*elbow;
    const {endX,endY}=forward(angles,root)[end];
    return {pose:angles,reachable:distance>=inner && distance<=outer,tip:{x:endX,y:endY}};
  }
  return Object.freeze({forward,solveIK,blend});
}

// Mirror the hinge locations in physics/machines.js. Root is the torso
// center. The torso points up, the limbs point down in the reference pose.
function anatomy(scale) {
  const bones=[{name:'torso',length:.55*scale,angle:up},
    {name:'head',parent:'torso',length:.64*scale,angle:0}];
  for (const side of [-1,1]) {
    const prefix=side===-1 ? 'left' : 'right';
    for (const [first,last,x,y,a,b] of [['UpperArm','Forearm',.56,-.11,.64,.62],
      ['Thigh','Shin',.21,-1.1,.74,.74]]) {
      bones.push({name:prefix+first,parent:'torso',length:a*scale,angle:halfTurn,
        offset:{x:y*scale,y:-side*x*scale}},
      {name:prefix+last,parent:prefix+first,length:b*scale,angle:0});
    }
  }
  return bones;
}

export function createRagdollRig({scale=1}={}) {
  check(Number.isFinite(scale) && scale>0,'ragdoll scale');
  return createRig({bones:anatomy(scale)});
}

const reference=anatomy(1);
const referenceRig=createRig({bones:reference});

// In 3D project each local +Y axis onto XY. A projected axis of zero length
// has no heading, so use the body's upright reference in that singular pose.
function bodyAngle(rotation) {
  if (typeof rotation==='number') return headingOf(scalar(rotation));
  check(Array.isArray(rotation) && rotation.length===4,'body rotation');
  const [x,y,z,w]=rotation.map(scalar);
  const px=2*(x*y-w*z), py=1-2*(x*x+z*z);
  return Math.hypot(px,py)<1e-7 ? 0 : Math.atan2(-px,py);
}

export function readRagdollPose(doll) {
  const {parts}=doll;
  const [x,y]=parts.torso.position;
  const pose={}, rotations={};
  for (const {name,parent,angle} of reference) {
    const rotation=rotations[name]=bodyAngle(parts[name].rotation);
    pose[name]=angle+wrap(rotation-(parent ? rotations[parent] : 0));
  }
  return {root:point({x,y}),pose};
}

// A continuous handoff uses the last presented pose as the source, including
// when a second hit interrupts recovery. No solver handles enter saved state.
export function createRagdollBlend({fallTicks=4,recoveryTicks=12}={}) {
  for (const n of [fallTicks,recoveryTicks])
    check(Number.isSafeInteger(n) && n>=0 && n<=65535,'blend duration');
  function sample(frame) {
    return {root:point(frame.root),pose:referenceRig.blend({},frame.pose,1)};
  }
  function start(animation) {
    return {...sample(animation),mode:'animated',ticks:0,source:null};
  }
  function step(previous,animation,doll=null) {
    const {mode,ticks,source}=previous;
    const duration=mode==='falling' ? fallTicks : mode==='recovering' ? recoveryTicks : 0;
    check(['falling','recovering','animated','ragdoll'].includes(mode) &&
      Number.isInteger(ticks) && (duration ? ticks>0 && ticks<duration && source :
      ticks===0 && source===null && (mode==='animated' || mode==='ragdoll')),'transition state');
    const current=sample(previous);
    const target=doll===null ? sample(animation) : readRagdollPose(doll);
    const final=doll===null ? 'animated' : 'ragdoll';
    const next=doll===null ? 'recovering' : 'falling';
    const total=doll===null ? recoveryTicks : fallTicks;
    const elapsed=mode===next ? ticks+1 : 1;
    if (mode===final || elapsed>=total)
      return {...target,mode:final,ticks:0,source:null};
    const from=mode===next ? sample(source) : current;
    const t=elapsed/total, weight=t*t*(3-2*t);
    const root={
      x:from.root.x+(target.root.x-from.root.x)*weight,
      y:from.root.y+(target.root.y-from.root.y)*weight,
    };
    return {mode:next,ticks:elapsed,source:from,root,
      pose:referenceRig.blend(from.pose,target.pose,weight)};
  }
  return Object.freeze({start,step});
}

// The torso stays free. Each surviving hinge tracks a relative rotation
// measured from its bind angle. Broken joints never rejoin during recovery.
export function driveRagdoll(world,doll,pose,{stiffness=100,damping=20,maxForce=1000}={}) {
  check(world.bodies.includes(doll.parts.torso),'ragdoll world');
  for (const value of [stiffness,damping,maxForce])
    check(Number.isFinite(value) && Number.isFinite(Math.fround(value)) && Math.fround(value)>0,
      'motor tuning');
  const target=pose===null ? null : referenceRig.blend({},pose,1);
  const live=new Set(world.joints);
  const links=new Map(doll.joints.filter(joint=>live.has(joint)).map(joint=>[joint.b,joint]));
  let driven=0;
  for (const {name,angle,parent} of reference) {
    const joint=links.get(doll.parts[name]);
    if (!parent || !joint) continue;
    if (target===null) joint.setMotor(null);
    else {
      const [low,high]=joint.limits;
      const position=Math.max(low,Math.min(high,wrap(headingOf(target[name])-angle)));
      joint.setMotor({position,stiffness,damping,maxForce});
    }
    driven++;
  }
  return driven;
}
