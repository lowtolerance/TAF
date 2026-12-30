import {randomUUID} from 'node:crypto';

// Only objects created and frozen here may skip decoding. A parsed keyframe
// (even one frozen by the caller) gets its own validated copy.
const frames = new WeakSet(), poses = new WeakSet();
function check(valid, field) {
  if (!valid) throw TypeError('Invalid physics ' + field);
}
function list(items, read) {
  check(Array.isArray(items), 'array');
  return Object.freeze(Array.from(items, read));
}
function vector(values, length) {
  check(Array.isArray(values) && values.length === length, 'vector');
  return list(values, value => {
    check(Number.isFinite(value), 'component');
    return value || 0; // normalize negative zero across JSON round trips
  });
}
const positive = n => Number.isFinite(n) && n > 0;
const id = n => Number.isSafeInteger(n) && n > 0;
const validTick = n => Number.isSafeInteger(n) && n >= 0;
function direction(values, length) {
  const unit = vector(values, length);
  check(Math.abs(1 - Math.hypot(...unit)) < .001, 'rotation or axis');
  return unit;
}

function pose(body, d) {
  if (poses.has(body) && body.position.length === d) return body;
  const {id:key,type,shape,mass,friction,restitution,ccd,sleeping} = body;
  check(id(key) && ['fixed','dynamic','kinematic'].includes(type), 'body');
  check(type === 'dynamic' ? positive(mass) : mass === null, 'mass');
  check(Number.isFinite(friction) && friction >= 0 && Number.isFinite(restitution)
    && restitution >= 0 && restitution <= 1, 'material');
  check(typeof ccd === 'boolean' && typeof sleeping === 'boolean', 'body flags');
  const rotation = d === 2 ? body.rotation : direction(body.rotation,4);
  if (d === 2) check(Number.isFinite(rotation), 'rotation');
  const result = {id:key,type,shape,position:vector(body.position,d),velocity:vector(body.velocity,d),
    rotation:rotation || 0,mass,friction:friction || 0,restitution:restitution || 0,ccd,sleeping};
  if (shape === 'box') {
    result.size = vector(body.size,d);
    check(result.size.every(positive), 'box');
  } else {
    check(shape === 'ball' && positive(body.radius), 'ball');
    result.radius = body.radius;
  }
  poses.add(result);
  return Object.freeze(result);
}

function joint(link, d, endpoints) {
  const {type,a,b,collide,length,stiffness,damping} = link;
  check(endpoints(a,b) && typeof collide === 'boolean', 'joint');
  const result = {type,a,b,collide,anchorA:vector(link.anchorA,d),anchorB:vector(link.anchorB,d)};
  if (type === 'spring') {
    check(Number.isFinite(length) && length >= 0 && positive(stiffness)
      && Number.isFinite(damping) && damping >= 0, 'spring');
    Object.assign(result,{length:length || 0,stiffness,damping:damping || 0});
  } else if (type === 'rope') {
    check(positive(length), 'rope');
    result.length = length;
  } else if (type === 'hinge') {
    if (d === 3) result.axis = direction(link.axis,3);
  } else check(type === 'fixed', 'joint type');
  return Object.freeze(result);
}

export function readPhysicsSnapshot(value) {
  if (frames.has(value)) return value;
  const {worldId,revision,dimensions:d,tickRate,tick} = value;
  check(typeof worldId === 'string' && worldId.length > 0 && worldId.length <= 128 && id(revision), 'snapshot identity');
  check((d === 2 || d === 3) && id(tickRate) && tickRate <= 240 && validTick(tick), 'clock or dimensions');
  const ids = new Set();
  let last = 0;
  const bodies = list(value.bodies, b => {
    const body = pose(b,d);
    check(body.id > last, 'body order');
    ids.add(body.id);
    last = body.id;
    return body;
  });
  const endpoints = (a,b) => a !== b && ids.has(a) && ids.has(b);
  const result = Object.freeze({worldId,revision,dimensions:d,tickRate,tick,gravity:vector(value.gravity,d),bodies,
    joints:list(value.joints,j => joint(j,d,endpoints)),
    contacts:list(value.contacts, ({type,a,b}) => {
      check(endpoints(a,b) && (type === 'start' || type === 'end'), 'contact');
      return Object.freeze({type,a,b});
    }),
    impacts:list(value.impacts, ({projectile,target,position}) => {
      // Either body may have retired before the host captures the impact.
      check(id(projectile) && id(target) && projectile !== target, 'impact');
      return Object.freeze({projectile,target,position:vector(position,d)});
    })
  });
  frames.add(result);
  return result;
}

export function createSnapshotReader() {
  let worldId, revision = 0;
  const link = event => ({...event,a:event.a.id,b:event.b.id});
  return world => readPhysicsSnapshot({
    worldId:worldId ??= randomUUID(), revision:++revision,
    dimensions:world.dimensions, tickRate:world.tickRate, tick:world.tick, gravity:world.gravity,
    bodies:world.bodies.map(body => ({...body,mass:body.type === 'dynamic' ? body.mass : null})),
    joints:world.joints.map(link), contacts:world.contacts.map(link),
    impacts:world.impacts.map(hit => ({projectile:hit.projectile.id,target:hit.target.id,position:hit.position}))
  });
}

const extras = ['gravity','joints','contacts','impacts'];
// Decoding above puts every field into a canonical order.
const same = (a,b) => a === b || JSON.stringify(a) === JSON.stringify(b);

export function diffPhysicsSnapshots(base, next) {
  base = readPhysicsSnapshot(base);
  next = readPhysicsSnapshot(next);
  check(next.worldId === base.worldId && next.dimensions === base.dimensions
    && next.tickRate === base.tickRate && next.revision > base.revision && next.tick >= base.tick, 'snapshot sequence');
  const old = new Map(base.bodies.map(b => [b.id,b]));
  const bodies = next.bodies.filter(body => {
    const before = old.get(body.id);
    old.delete(body.id);
    return !same(body,before);
  });
  const delta = {worldId:next.worldId,baseRevision:base.revision,revision:next.revision,tick:next.tick,
    bodies:Object.freeze(bodies),removed:Object.freeze([...old.keys()])};
  for (const key of extras) if (!same(base[key],next[key])) delta[key] = next[key];
  return Object.freeze(delta);
}

export function applyPhysicsDelta(base, delta) {
  base = readPhysicsSnapshot(base);
  const {worldId,baseRevision,revision,tick,removed,bodies} = delta;
  check(worldId === base.worldId && baseRevision === base.revision, 'delta baseline');
  check(id(revision) && revision > baseRevision && validTick(tick) && tick >= base.tick, 'delta sequence');
  check(Array.isArray(removed) && Array.isArray(bodies), 'delta arrays');
  const byId = new Map(base.bodies.map(b => [b.id,b]));
  for (const key of removed) check(byId.delete(key), 'removed id');
  let last = 0;
  const highest = base.bodies.at(-1)?.id ?? 0;
  for (const b of bodies) {
    check(id(b.id) && b.id > last && (b.id > highest || byId.has(b.id)), 'updated id');
    byId.set(b.id,b);
    last = b.id;
  }
  const next = {...base,revision,tick,bodies:[...byId.values()]};
  for (const key of extras) if (Object.hasOwn(delta,key)) next[key] = delta[key];
  return readPhysicsSnapshot(next);
}
