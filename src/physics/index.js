export {createPhysicsStream,createPhysicsReplica} from './stream.js';
import {vehicleSystem} from './vehicle.js';
import {characterSystem} from './character.js';
import {projectileSystem} from './projectiles.js';
import {createSnapshotReader} from './snapshot.js';
export {readPhysicsSnapshot, diffPhysicsSnapshots, applyPhysicsDelta} from './snapshot.js';
export {createVoxelTerrain} from './terrain.js';

// The fixed-step host owns time. Only the requested dimension loads a WASM
// module, and callers share its initialization, never a world or event queue.
const engines = new Map();
async function initialize(dimensions) {
  const rapier = dimensions === 2
    ? await import('@dimforge/rapier2d-compat')
    : await import('@dimforge/rapier3d-compat');
  await rapier.init();
  return rapier;
}

function finite(value, name) {
  if (!Number.isFinite(value) || !Number.isFinite(Math.fround(value)))
    throw RangeError(`Invalid ${name}, expected a finite number`);
  return value;
}

function positive(value, name) {
  if (Math.fround(finite(value, name)) <= 0)
    throw RangeError(`Expected positive ${name}`);
  return value;
}

function nonnegative(value, name) {
  if (finite(value, name) < 0) throw RangeError(`Expected nonnegative ${name}`);
  return value;
}

function components(value, n, name) {
  if (!Array.isArray(value) || value.length !== n)
    throw TypeError(`Expected ${n} components for ${name}`);
  return Array.from(value, x => finite(x, name));
}

function unit(value, n, name) {
  const v = components(value, n, name);
  const norm = Math.hypot(...v);
  if (!norm) throw RangeError(`Expected nonzero ${name}`);
  return v.map(x => x / norm);
}

function vector([x,y,z]) {
  return z === undefined ? {x,y} : {x,y,z};
}

export async function createPhysicsWorld({dimensions = 2, tickRate = 60,
  gravity = dimensions === 2 ? [0,-9.81] : [0,-9.81,0]} = {}) {
  if (dimensions !== 2 && dimensions !== 3) throw RangeError('Expected dimensions 2 or 3');
  if (!Number.isInteger(tickRate) || tickRate < 1 || tickRate > 240)
    throw RangeError('Expected integer tickRate from 1 to 240');
  const initialGravity = vector(components(gravity, dimensions, 'gravity'));
  if (!engines.has(dimensions)) engines.set(dimensions, initialize(dimensions));
  const R = await engines.get(dimensions);

  const world = new R.World(initialGravity);
  world.timestep = 1 / tickRate;
  world.maxCcdSubsteps = 4;
  const queue = new R.EventQueue(true);
  const bodies = new Map(), colliders = new Map(), joints = new Map();
  const forced = new Set();
  const origin = Array(dimensions).fill(0);
  const identity = dimensions === 2 ? 0 : {x:0, y:0, z:0, w:1};
  let tick = 0, nextBodyId = 1, disposed = false, contacts = [];
  const capture = createSnapshotReader();

  const tuple = v => dimensions === 2 ? [v.x,v.y] : [v.x,v.y,v.z];
  const read = (value, name) => components(value, dimensions, name);
  function live() {
    if (disposed) throw Error('Physics world has been freed');
  }
  function lookup(body) {
    live();
    const raw = bodies.get(body);
    if (!raw) throw TypeError('Body is not in this world');
    return raw;
  }

  function createBody(shape, {position = origin, velocity = origin, rotation,
    type = 'dynamic', mass = 1, friction = 0.5, restitution = 0, ccd = false, size, radius}) {
    live();
    if (!['dynamic','fixed','kinematic'].includes(type)) throw TypeError('Invalid body type');
    const xyz = read(position, 'position'), speed = read(velocity, 'velocity');
    if (type === 'fixed' && speed.some(x => x !== 0))
      throw TypeError('A fixed body cannot move');
    const desc = type === 'fixed' ? R.RigidBodyDesc.fixed() :
      type === 'kinematic' ? R.RigidBodyDesc.kinematicVelocityBased() : R.RigidBodyDesc.dynamic();
    if (typeof ccd !== 'boolean') throw TypeError('Expected boolean ccd');
    desc.setCcdEnabled(ccd);
    desc.setTranslation(...xyz).setLinvel(...speed);
    if (rotation !== undefined) {
      if (dimensions === 2) desc.setRotation(finite(rotation, 'rotation'));
      else {
        const [x,y,z,w] = unit(rotation, 4, 'rotation');
        desc.setRotation({x,y,z,w});
      }
    }
    positive(mass, 'mass');
    nonnegative(friction, 'friction');
    if (nonnegative(restitution, 'restitution') > 1)
      throw RangeError('Expected restitution between 0 and 1');
    const geometry = shape === 'box' ? {size: Object.freeze(read(size, 'size'))} :
      {radius: positive(radius, 'radius')};
    const collider = shape === 'box'
      ? R.ColliderDesc.cuboid(...geometry.size.map(n => positive(n / 2, 'box extent')))
      : R.ColliderDesc.ball(radius);
    collider.setMass(mass).setFriction(friction).setRestitution(restitution)
      .setActiveEvents(R.ActiveEvents.COLLISION_EVENTS);

    // Public handles are scoped by object identity. Never expose a recycled
    // solver handle or call a method on a removed WASM object.
    const body = Object.freeze({
      id:nextBodyId++, type, shape, ...geometry, friction, restitution, ccd,
      mass: type === 'dynamic' ? mass : Infinity,
      get position() { return tuple(lookup(body).translation()); },
      get velocity() { return tuple(lookup(body).linvel()); },
      get rotation() {
        const q = lookup(body).rotation();
        return dimensions === 2 ? q : [q.x,q.y,q.z,q.w];
      },
      get sleeping() { return lookup(body).isSleeping(); },
      setVelocity(value) {
        if (type === 'fixed') throw TypeError('A fixed body cannot move');
        const v = vector(read(value, 'velocity'));
        lookup(body).setLinvel(v, true);
      },
      applyForce(value) {
        if (type !== 'dynamic') throw TypeError('Forces require a dynamic body');
        const v = vector(read(value, 'force'));
        const raw = lookup(body);
        raw.addForce(v, true);
        forced.add(raw);
      },
      applyImpulse(value, worldPoint) {
        if (type !== 'dynamic') throw TypeError('Impulses require a dynamic body');
        const impulse = vector(read(value, 'impulse'));
        if (worldPoint === undefined) lookup(body).applyImpulse(impulse, true);
        else {
          const point = vector(read(worldPoint, 'world point'));
          lookup(body).applyImpulseAtPoint(impulse, point, true);
        }
      }
    });
    const raw = world.createRigidBody(desc);
    const attached = world.createCollider(collider, raw);
    bodies.set(body, raw);
    colliders.set(attached.handle, body);
    vehicles.onCreate(body);
    return body;
  }

  function connect(type, a, b, {anchorA = origin, anchorB = origin, collide = false,
    axis, length, stiffness, damping} = {}) {
    live();
    if (a === b) throw TypeError('Joint requires two distinct bodies');
    if (typeof collide !== 'boolean') throw TypeError('Expected boolean collide');
    const joint = {type, a, b, collide,
      anchorA: Object.freeze(read(anchorA, 'anchorA')),
      anchorB: Object.freeze(read(anchorB, 'anchorB'))};
    const p = vector(joint.anchorA), q = vector(joint.anchorB);
    let data;
    if (type === 'hinge') {
      if (dimensions === 2) {
        if (axis !== undefined) throw TypeError('Only 3D hinges accept an axis');
        data = R.JointData.revolute(p, q);
      } else {
        joint.axis = Object.freeze(unit(axis === undefined ? [0,0,1] : axis, 3, 'axis'));
        data = R.JointData.revolute(p, q, vector(joint.axis));
      }
    } else if (type === 'fixed') {
      data = R.JointData.fixed(p, identity, q, identity);
    } else if (type === 'rope') {
      joint.length = positive(length, 'rope length');
      data = R.JointData.rope(length, p, q);
    } else {
      joint.length = nonnegative(length, 'spring length');
      joint.stiffness = positive(stiffness, 'stiffness');
      joint.damping = nonnegative(damping, 'damping');
      data = R.JointData.spring(length, stiffness, damping, p, q);
    }
    const raw = world.createImpulseJoint(data, lookup(a), lookup(b), true);
    raw.setContactsEnabled(collide);
    joints.set(joint, raw);
    return Object.freeze(joint);
  }

  const api = Object.freeze({
    dimensions, tickRate,
    snapshot() { live(); return capture(api); },
    vehicle(options) { return vehicles.vehicle(options); },
    character(options) { return characters.character(options); },
    projectile(options) { return projectiles.projectile(options); },
    explode(options) { return projectiles.explode(options); },
    get impacts() { return projectiles.impacts; },
    get tick() { return tick; },
    get gravity() { live(); return tuple(world.gravity); },
    get bodies() { return [...bodies.keys()]; },
    get joints() { return [...joints.keys()]; },
    get contacts() { return contacts.slice(); },
    setGravity(value) {
      const gravity = vector(read(value, 'gravity'));
      live();
      world.gravity = gravity;
      for (const [body, raw] of bodies) if (body.type === 'dynamic') raw.wakeUp();
    },
    box(options) { return createBody('box', options); },
    ball(options) { return createBody('ball', options); },
    hinge(a, b, options) { return connect('hinge', a, b, options); },
    fixed(a, b, options) { return connect('fixed', a, b, options); },
    rope(a, b, options) { return connect('rope', a, b, options); },
    spring(a, b, options) { return connect('spring', a, b, options); },
    removeJoint(joint) {
      live();
      const raw = joints.get(joint);
      if (!raw) throw TypeError('Joint is not in this world');
      world.removeImpulseJoint(raw, true);
      joints.delete(joint);
    },
    removeBody(body) {
      const raw = lookup(body);
      for (const system of systems) system.onRemove(body);
      forced.delete(raw);
      colliders.delete(raw.collider(0).handle);
      // Rapier removes the collider and its attached joints with the body.
      world.removeRigidBody(raw);
      bodies.delete(body);
      for (const joint of joints.keys()) {
        if (joint.a === body || joint.b === body) joints.delete(joint);
      }
      contacts = contacts.filter(c => c.a !== body && c.b !== body);
    },
    step() {
      live();
      for (const system of systems) system.beforeStep();
      world.step(queue);
      tick++;
      // Rapier forces persist. TAF forces accumulate for one fixed tick.
      for (const raw of forced) raw.resetForces(false);
      forced.clear();
      contacts = [];
      queue.drainCollisionEvents((first, second, started) => {
        const a = colliders.get(first), b = colliders.get(second);
        if (a && b) contacts.push(Object.freeze({type: started ? 'start' : 'end', a, b}));
      });
      for (const system of systems) system.afterStep();
    },
    free() {
      if (disposed) return;
      for (const system of systems) system.free();
      disposed = true;
      bodies.clear();
      colliders.clear();
      joints.clear();
      forced.clear();
      contacts = [];
      queue.free();
      world.free();
    }
  });
  // Keep solver objects private. All systems share one step and lifetime.
  const context = {R, world, api, lookup, colliders, live, read, dimensions, tickRate,
    vector, tuple, positive, nonnegative, finite};
  const characters = characterSystem(context);
  const projectiles = projectileSystem(context);
  const vehicles = vehicleSystem(context);
  const systems = [characters, vehicles, projectiles];
  return api;
}
