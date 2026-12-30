// Shared by world creation, live motor edits and detached snapshot decoding.
function number(value, name, positive = false) {
  if (!Number.isFinite(value) || !Number.isFinite(Math.fround(value)) ||
      (positive && Math.fround(value) <= 0)) throw RangeError('Invalid ' + name);
  return value || 0;
}

export function normalizeLimits(value) {
  if (!Array.isArray(value) || value.length !== 2) throw TypeError('Expected [min,max] limits');
  const limits = Array.from(value, n => number(n, 'joint limit'));
  if (Math.fround(limits[0]) >= Math.fround(limits[1])) throw RangeError('Expected increasing limits');
  return Object.freeze(limits);
}

export function normalizeMotor(value) {
  if (value === null) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      (value.velocity === undefined) === (value.position === undefined))
    throw TypeError('Motor requires exactly one of velocity or position');
  const {velocity, position, stiffness = 100, damping = 20, maxForce = 1000} = value;
  const state = {};
  if (velocity !== undefined) {
    if (value.stiffness !== undefined) throw TypeError('Stiffness requires a position motor');
    state.velocity = number(velocity, 'motor velocity');
  } else {
    state.position = number(position, 'motor position');
    state.stiffness = number(stiffness, 'motor stiffness', true);
  }
  state.damping = number(damping, 'motor damping', true);
  state.maxForce = number(maxForce, 'motor maxForce', true);
  return Object.freeze(state);
}

function drive(raw, motor) {
  if (motor === null) {
    raw.configureMotor(0, 0, 0, 0);
    raw.setMotorMaxForce(0);
    return;
  }
  raw.configureMotor(motor.position ?? 0, motor.velocity ?? 0, motor.stiffness ?? 0, motor.damping);
  raw.setMotorMaxForce(motor.maxForce);
}

const dot = (a,b) => a.reduce((sum,x,i) => sum + x*b[i], 0);
const cross = ([x,y,z],[u,v,w]) => [y*w-z*v,z*u-x*w,x*v-y*u];

function rotate(v, rotation) {
  if (typeof rotation === 'number') {
    const [x,y] = v, c = Math.cos(rotation), s = Math.sin(rotation);
    return [c*x-s*y,s*x+c*y];
  }
  const t = cross(rotation,v), u = cross(rotation,t);
  return v.map((x,i) => x + 2*(rotation[3]*t[i]+u[i]));
}
function anchor(body, offset) {
  const r = rotate(offset, body.rotation);
  return body.position.map((x,i) => x+r[i]);
}

export function machineSystem({joints, api, lookup, vector, tuple, live, tickRate}) {
  let breaks = [];

  function configure(joint, {motor, limits, breakSpeed} = {}) {
    if (breakSpeed !== undefined) joint.breakSpeed = number(breakSpeed, 'breakSpeed', true);
    if (joint.type === 'hinge' || joint.type === 'slider') {
      if (limits !== undefined) joint.limits = normalizeLimits(limits);
      joint.motor = motor === undefined ? null : normalizeMotor(motor);
    } else if (motor !== undefined || limits !== undefined) {
      throw TypeError('Only hinges and sliders accept motors or limits');
    }
  }

  function attach(joint, raw) {
    if (joint.motor === undefined) return;
    if (joint.limits) raw.setLimits(...joint.limits);
    let motor = joint.motor;
    if (motor) drive(raw,motor);
    Object.defineProperties(joint, {
      motor: {enumerable:true, get() { return motor; }},
      setMotor: {value(value) {
        live();
        if (!joints.has(joint)) throw TypeError('Joint is not in this world');
        const next = normalizeMotor(value);
        drive(raw,next);
        motor = next;
        lookup(joint.a).wakeUp();
        lookup(joint.b).wakeUp();
      }}
    });
  }

  // The threshold is relative speed at the attachment, not centre speed.
  // Include angular motion, but exclude intentional travel along a free rail.
  function speedAtJoint({type,a,b,anchorA,anchorB,axis,length}) {
    const q = anchor(b,anchorB), p = type === 'slider' ? q : anchor(a,anchorA);
    const va = tuple(lookup(a).velocityAtPoint(vector(p)));
    const vb = tuple(lookup(b).velocityAtPoint(vector(q)));
    const delta = vb.map((v,i) => v-va[i]);
    if (type === 'slider') {
      const rail = rotate(axis, a.rotation), axial = dot(delta,rail);
      return Math.hypot(...delta.map((v,i) => v-rail[i]*axial));
    }
    if (type === 'spring' || type === 'rope') {
      const gap = q.map((x,i) => x-p[i]), distance = Math.hypot(...gap);
      const radial = distance ? dot(delta,gap)/distance : Math.hypot(...delta);
      if (type === 'rope' && (radial <= 0 || distance + radial/tickRate < length)) return 0;
      return Math.abs(radial);
    }
    return Math.hypot(...delta);
  }

  function checkBreaks() {
    for (const joint of joints.keys()) {
      if (joint.breakSpeed === undefined) continue;
      const speed = speedAtJoint(joint);
      if (speed >= joint.breakSpeed) {
        api.removeJoint(joint);
        breaks.push(Object.freeze({joint,speed}));
      }
    }
  }
  return {
    configure, attach,
    get breaks() { return breaks.slice(); },
    // Sample on both sides of the solver so an impulse just before a tick
    // can part the link before the constraint cancels the initial velocity.
    beforeStep() { breaks = []; checkBreaks(); },
    afterStep: checkBreaks,
    onRemove(body) { breaks = breaks.filter(({joint}) => joint.a !== body && joint.b !== body); },
    free() { breaks = []; }
  };
}

export function createRagdoll(world, {position, scale = 1, mass = 10, breakSpeed, layer, mask}) {
  const d = world.dimensions;
  if (!Array.isArray(position) || position.length !== d) throw TypeError('Invalid ragdoll position');
  const origin = Array.from(position, x => number(x,'ragdoll position'));
  number(scale,'ragdoll scale',true);
  number(mass,'ragdoll mass',true);
  if (breakSpeed !== undefined) number(breakSpeed,'breakSpeed',true);
  const vec = (x,y,z = 0) => [x,y,z].slice(0,d).map(n => n*scale);
  const parts = {}, joints = [];
  function body(x,y,fraction) {
    return {position:vec(x,y).map((n,i) => n+origin[i]),mass:mass*fraction,layer,mask};
  }
  function link(a,b,x,y,by,limits) {
    joints.push(world.hinge(a,b,{anchorA:vec(x,y),anchorB:vec(0,by),limits,breakSpeed}));
  }
  function free() {
    const present = new Set(world.bodies);
    for (const part of Object.values(parts)) if (present.has(part)) world.removeBody(part);
  }
  try {
    const torso = parts.torso = world.box({...body(0,0,.36),size:vec(.8,1.1,.45)});
    parts.head = world.ball({...body(0,.87,.12),radius:.32*scale});
    link(torso,parts.head,0,.55,-.32,[-.6,.6]);
    for (const side of [-1,1]) {
      const prefix = side < 0 ? 'left' : 'right';
      function limb(name,x,y,fraction,r,h) {
        return parts[prefix+name] = world.capsule({...body(x*side,y,fraction),
          radius:r*scale,halfHeight:h*scale});
      }
      const arm = limb('UpperArm',.56,.12,.06,.14,.18);
      const forearm = limb('Forearm',.56,-.51,.05,.13,.18);
      const thigh = limb('Thigh',.21,-.92,.08,.17,.2);
      const shin = limb('Shin',.21,-1.66,.07,.16,.21);
      link(torso,arm,.56*side,.44,.32,[-2.6,2.6]);
      link(arm,forearm,0,-.32,.31,side < 0 ? [-2.3,0] : [0,2.3]);
      link(torso,thigh,.21*side,-.55,.37,[-1.4,1.4]);
      link(thigh,shin,0,-.37,.37,side < 0 ? [0,2.2] : [-2.2,0]);
    }
    return Object.freeze({parts:Object.freeze(parts),bodies:Object.freeze(Object.values(parts)),
      joints:Object.freeze(joints),free});
  } catch (error) {
    free();
    throw error;
  }
}
