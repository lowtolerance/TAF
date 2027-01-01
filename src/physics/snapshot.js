import {material,geometry} from './shapes.js';
import {normalizeMotor,normalizeLimits} from './machines.js';
import {normalizeCollision} from './spatial.js';
import {randomUUID} from 'node:crypto';

// Only objects created and frozen here may skip decoding. A parsed keyframe
// (even one frozen by the caller) gets its own validated copy.
const frames = new WeakSet(), poses = new WeakSet();
const topologies = new WeakMap();
const kinds = new Set(['mesh','rope','cloth','flag','curtain','net','jelly','rubber','flesh','metal']);
const empty = Object.freeze([]);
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
  Object.assign(result,material(body),normalizeCollision(body),geometry(shape,body,d));
  poses.add(result);
  return Object.freeze(result);
}

function joint(link, d, endpoints) {
  const {type,a,b,collide,length,stiffness,damping} = link;
  check(endpoints(a,b) && typeof collide === 'boolean', 'joint');
  const result = {type,a,b,collide,anchorA:vector(link.anchorA,d),anchorB:vector(link.anchorB,d)};
  if (link.breakSpeed !== undefined) {
    check(positive(link.breakSpeed),'break speed');
    result.breakSpeed = link.breakSpeed;
  }
  if (type !== 'hinge' && type !== 'slider')
    check(link.limits === undefined && link.motor === undefined, 'motor joint');
  if (type === 'spring') {
    check(Number.isFinite(length) && length >= 0 && positive(stiffness)
      && Number.isFinite(damping) && damping >= 0, 'spring');
    Object.assign(result,{length:length || 0,stiffness,damping:damping || 0});
  } else if (type === 'rope') {
    check(positive(length), 'rope');
    result.length = length;
  } else if (type === 'hinge' || type === 'slider') {
    if (d === 3 || type === 'slider') result.axis = direction(link.axis,d);
    else check(link.axis === undefined,'hinge axis');
    if (link.limits !== undefined) result.limits = normalizeLimits(link.limits);
    result.motor = normalizeMotor(link.motor === undefined ? null : link.motor);
  } else check(type === 'fixed', 'joint type');
  return Object.freeze(result);
}

// Topology changes independently of poses. Only validated, immutable graphs
// can be reused, and only for their original simplex dimension.
function topology(value, d) {
  if (topologies.get(value) === d) return value;
  const {id:key,kind} = value;
  check(id(key) && kinds.has(kind), 'deformable');
  check(Array.isArray(value.nodes) && value.nodes.length > 0 && value.nodes.length <= 1024 &&
    Array.isArray(value.links) && value.links.length <= 16384 &&
    Array.isArray(value.cells) && value.cells.length <= 8192, 'deformable size');
  const members = new Set(), edges = new Set(), simplices = new Set();
  const nodes = list(value.nodes, n => {
    check(id(n) && !members.has(n), 'deformable node');
    members.add(n);
    return n;
  });
  const pair = (a,b) => a < b ? a+':'+b : b+':'+a;
  const links = list(value.links, link => {
    check(Array.isArray(link) && link.length === 3, 'deformable link');
    const [a,b,length] = link;
    check(a !== b && members.has(a) && members.has(b) && positive(length) &&
      !edges.has(pair(a,b)), 'deformable edge');
    edges.add(pair(a,b));
    return Object.freeze([a,b,length]);
  });
  const cells = list(value.cells, cell => {
    check(Array.isArray(cell) && cell.length === d+1, 'deformable cell');
    const vertices = list(cell, n => {
      check(members.has(n), 'deformable vertex');
      return n;
    });
    // A cut edge must also retire each incident simplex. Self-edges are
    // illegal, so this rejects repeated vertices as well.
    for (let i=0; i<vertices.length; i++) for (let j=0; j<i; j++)
      check(edges.has(pair(vertices[i],vertices[j])), 'deformable cell edge');
    const key = [...vertices].sort((a,b) => a-b).join(':');
    check(!simplices.has(key), 'duplicate deformable cell');
    simplices.add(key);
    return vertices;
  });
  const result = Object.freeze({id:key,kind,nodes,links,cells});
  topologies.set(result,d);
  return result;
}

function meshes(values, d, bodies) {
  check(Array.isArray(values) && values.length <= bodies.size, 'deformables');
  const used = new Set();
  let last = 0;
  return list(values, value => {
    const mesh = topology(value,d);
    check(mesh.id > last, 'deformable order');
    last = mesh.id;
    // Recheck ownership even when a delta only removes or replaces a body.
    for (const n of mesh.nodes) {
      const node = bodies.get(n);
      check(!used.has(n) && node?.shape === 'ball' && node.type !== 'kinematic' &&
        !node.sensor, 'deformable body');
      used.add(n);
    }
    return mesh;
  });
}

export function readPhysicsSnapshot(value) {
  if (frames.has(value)) return value;
  const {worldId,revision,dimensions:d,tickRate,tick} = value;
  check(typeof worldId === 'string' && worldId.length > 0 && worldId.length <= 128 && id(revision), 'snapshot identity');
  check((d === 2 || d === 3) && id(tickRate) && tickRate <= 240 && validTick(tick), 'clock or dimensions');
  const ids = new Map();
  let last = 0;
  const bodies = list(value.bodies, b => {
    const body = pose(b,d);
    check(body.id > last, 'body order');
    ids.set(body.id,body);
    last = body.id;
    return body;
  });
  const endpoints = (a,b) => a !== b && ids.has(a) && ids.has(b);
  const deformables = value.deformables === undefined ? empty : meshes(value.deformables,d,ids);
  const result = Object.freeze({worldId,revision,dimensions:d,tickRate,tick,gravity:vector(value.gravity,d),bodies,
    ...(deformables.length ? {deformables} : {}),
    joints:list(value.joints,j => joint(j,d,endpoints)),
    contacts:list(value.contacts, ({type,a,b}) => {
      check(endpoints(a,b) && !ids.get(a).sensor && !ids.get(b).sensor &&
        (type === 'start' || type === 'end'), 'contact');
      return Object.freeze({type,a,b});
    }),
    triggers:list(value.triggers === undefined ? [] : value.triggers, ({type,sensor,other}) => {
      check(endpoints(sensor,other) && ids.get(sensor).sensor &&
        (type === 'enter' || type === 'exit'), 'trigger');
      return Object.freeze({type,sensor,other});
    }),
    breaks:list(value.breaks === undefined ? [] : value.breaks, ({type,a,b,speed}) => {
      check(endpoints(a,b) && ['fixed','rope','spring','hinge','slider'].includes(type)
        && positive(speed), 'joint break');
      return Object.freeze({type,a,b,speed});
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
  // Fixed colliders cannot move or change shape. Retain one validated pose
  // per live handle, without pinning retired terrain or recycled solver ids.
  const templates = new WeakMap();
  const graphs = new WeakMap();
  function captureMeshes(world) {
    const active = world.deformables;
    if (!active?.length) return;
    return active.map(mesh => {
      const source = mesh.snapshot();
      if (!graphs.has(source)) graphs.set(source,topology(source,world.dimensions));
      return graphs.get(source);
    });
  }
  function capture(body,d) {
    const template = templates.get(body);
    if (!template) {
      const initial = pose({...body,mass:body.type==='dynamic'?body.mass:null},d);
      templates.set(body,initial);
      return initial;
    }
    if (body.type==='fixed') return template;
    // Only the pose changes on a live handle. Keep the validated, immutable
    // geometry and coefficients, and validate every fresh solver reading.
    const angle=body.rotation;
    if (d===2) check(Number.isFinite(angle),'rotation');
    const next={...template,position:vector(body.position,d),velocity:vector(body.velocity,d),
      rotation:d===2?angle||0:direction(angle,4),sleeping:body.sleeping};
    check(typeof next.sleeping==='boolean','body flags');
    poses.add(next);
    return Object.freeze(next);
  }
  return world => readPhysicsSnapshot({
    worldId:worldId ??= randomUUID(), revision:++revision,
    dimensions:world.dimensions, tickRate:world.tickRate, tick:world.tick, gravity:world.gravity,
    bodies:world.bodies.map(body => capture(body,world.dimensions)),
    deformables:captureMeshes(world),
    joints:world.joints.map(link), contacts:world.contacts.map(link),
    triggers:world.triggers.map(({type,sensor,other}) => ({type,sensor:sensor.id,other:other.id})),
    breaks:world.breaks.map(({joint:{type,a,b},speed}) => ({type,a:a.id,b:b.id,speed})),
    impacts:world.impacts.map(hit => ({projectile:hit.projectile.id,target:hit.target.id,position:hit.position}))
  });
}

const extras = ['gravity','joints','contacts','impacts','triggers','breaks'];
// Decoding above puts every field into a canonical order.
const same = (a,b) => a === b || JSON.stringify(a) === JSON.stringify(b);

export function diffPhysicsSnapshots(base, next) {
  base = readPhysicsSnapshot(base);
  next = readPhysicsSnapshot(next);
  check(next.worldId === base.worldId && next.dimensions === base.dimensions
    && next.tickRate === base.tickRate && next.revision > base.revision && next.tick >= base.tick, 'snapshot sequence');
  // Both lists are validated in ascending id order. Walk them once without a
  // per-baseline index or serializing stationary terrain and moving objects.
  const old = base.bodies, bodies = [], removed = [];
  let i = 0;
  for (const body of next.bodies) {
    while (i < old.length && old[i].id < body.id) removed.push(old[i++].id);
    if (old[i]?.id !== body.id) {
      bodies.push(body);
      continue;
    }
    const before = old[i++];
    if (body === before) continue;
    if (body.position.some((x,k) => x !== before.position[k]) || !same(body,before)) bodies.push(body);
  }
  while (i < old.length) removed.push(old[i++].id);
  const delta = {worldId:next.worldId,baseRevision:base.revision,revision:next.revision,tick:next.tick,
    bodies:Object.freeze(bodies),removed:Object.freeze(removed)};
  for (const key of extras) if (!same(base[key],next[key])) delta[key] = next[key];
  // Pose-only ticks omit the graph. An explicit [] clears the final mesh.
  const a = base.deformables ?? empty, b = next.deformables ?? empty;
  if (a.length !== b.length || (a !== b && b.some((mesh,i) => !same(a[i],mesh))))
    delta.deformables = b;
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
  if (Object.hasOwn(delta,'deformables')) {
    check(Array.isArray(delta.deformables), 'deformables');
    next.deformables = delta.deformables;
  }
  return readPhysicsSnapshot(next);
}
