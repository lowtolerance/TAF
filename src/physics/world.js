import {deformationSystem} from './deformable-world.js';
export {createDeformable} from './deformable.js';
import {environmentSystem} from './environment.js';
export {createPhysicsTimeline} from './timeline.js';
import {structureSystem} from './structures.js';
export {createSoftBody,createStructure} from './structures.js';
import {machineSystem} from './machines.js';
export {createRagdoll} from './machines.js';
import {shapeSystem} from './shapes.js';
import {spatialSystem} from './spatial.js';
export {createPhysicsStream,createPhysicsReplica} from './stream.js';
import {vehicleSystem} from './vehicle.js';
import {characterSystem} from './character.js';
import {projectileSystem} from './projectiles.js';
import {createSnapshotReader} from './snapshot.js';
export {readPhysicsSnapshot, diffPhysicsSnapshots, applyPhysicsDelta} from './snapshot.js';
export {createPhysicsRegions} from './regions.js';
export {createVoxelTerrain} from './terrain.js';

// The fixed-step host owns time. Only the requested dimension loads a WASM
// module, and callers share its initialization, never a world or event queue.
const engines = new Map();
async function initialize(load, dimensions) {
  const rapier = await load(dimensions);
  await rapier.init();
  // Rapier compiles the stepping and contact paths lazily. Pay the cold
  // cost once per solver during loading, without ticking any caller's world.
  const v=(x,y,z=0)=>dimensions===2?[x,y]:[x,y,z];
  const trial=makeWorld(rapier,dimensions,60,vector(v(0,-9.81)));
  try {
    trial.box({type:'fixed',position:v(0,-.5),size:v(8,1,8)});
    trial.box({type:'fixed',position:v(0,1),size:v(2,2,2),sensor:true});
    trial.ball({radius:.5,position:v(0,.49),velocity:v(1,-2),ccd:true});
    trial.step();
    trial.step();
  } finally { trial.free(); }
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

// Each entry point provides its own import graph. Keep the shared world and
// all its helpers independent of both optional packages.
export default function bindSolver(load, fixed) {
  async function createPhysicsWorld(options) {
    const create = await createPhysicsFactory(options);
    return create();
  }

  // Pin the dimension and clock once. Rollback can build an isolated world
  // synchronously with the same solver and unmodified starting gravity.
  async function createPhysicsFactory({dimensions = fixed ?? 2, tickRate = 60,
    gravity = dimensions === 2 ? [0,-9.81] : [0,-9.81,0]} = {}) {
    if (fixed && dimensions !== fixed) throw RangeError(`Expected dimensions ${fixed}`);
    if (dimensions !== 2 && dimensions !== 3) throw RangeError('Expected dimensions 2 or 3');
    if (!Number.isInteger(tickRate) || tickRate < 1 || tickRate > 240)
      throw RangeError('Expected integer tickRate from 1 to 240');
    const initialGravity = vector(components(gravity, dimensions, 'gravity'));
    if (!engines.has(dimensions)) engines.set(dimensions, initialize(load, dimensions));
    const R = await engines.get(dimensions);
    return () => makeWorld(R, dimensions, tickRate, {...initialGravity});
  }

  return {createPhysicsWorld,createPhysicsFactory};
}

function makeWorld(R, dimensions, tickRate, initialGravity) {
  const world = new R.World(initialGravity);
  world.timestep = 1 / tickRate;
  world.maxCcdSubsteps = 4;
  const queue = new R.EventQueue(true);
  const bodies = new Map(), colliders = new Map(), joints = new Map();
  const forced = new Set(), pairs = new Map();
  let triggers = [];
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

  function createBody(shape, options) {
    const {position = origin, velocity = origin, rotation, type = 'dynamic', mass = 1,
      ccd = false} = options;
    live();
    if (!['dynamic','fixed','kinematic'].includes(type)) throw TypeError('Invalid body type');
    const xyz = read(position, 'position'), speed = read(velocity, 'velocity');
    if (type === 'fixed' && speed.some(x => x !== 0))
      throw TypeError('A fixed body cannot move');
    const desc = type === 'fixed' ? R.RigidBodyDesc.fixed() :
      type === 'kinematic' ? R.RigidBodyDesc.kinematicVelocityBased() : R.RigidBodyDesc.dynamic();
    if (typeof ccd !== 'boolean') throw TypeError('Expected boolean ccd');
    // At 1–2 Hz a single step can exhaust Rapier’s entire sleep interval,
    // swallowing a wakeup before new forces are integrated.
    if (tickRate <= 2 && type === 'dynamic') desc.setCanSleep(false);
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
    const surface = shapes.material(options);
    const collision = spatial.normalize(options);
    const {geometry,parts} = shapes.prepare(shape, options);
    const share = positive(mass / parts.length, 'part mass');
    for (const collider of parts) {
      collider.setMass(share).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS);
      shapes.configure(collider, surface);
      spatial.configure(collider, collision);
    }

    // Public handles are scoped by object identity. Never expose a recycled
    // solver handle or call a method on a removed WASM object.
    const body = Object.freeze({
      id:nextBodyId++, type, shape, ...geometry, ...surface, ...collision, ccd,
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
    const handles = [];
    try {
      for (const part of parts) handles.push(world.createCollider(part, raw).handle);
    } catch (error) {
      world.removeRigidBody(raw);
      throw error;
    }
    bodies.set(body, raw);
    for (const handle of handles) colliders.set(handle, body);
    spatial.onCreate(body);
    return body;
  }

  function connect(type, a, b, options = {}) {
    const {anchorA = origin, anchorB = origin, collide = false,
      axis, length, stiffness, damping} = options;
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
    } else if (type === 'slider') {
      joint.axis = Object.freeze(unit(axis, dimensions, 'axis'));
      data = R.JointData.prismatic(p, q, vector(joint.axis));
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
    machines.configure(joint, options);
    const raw = world.createImpulseJoint(data, lookup(a), lookup(b), true);
    try {
      raw.setContactsEnabled(collide);
      machines.attach(joint, raw);
    } catch (error) {
      world.removeImpulseJoint(raw, true);
      throw error;
    }
    joints.set(joint, raw);
    return Object.freeze(joint);
  }

  // One public transition per body pair even when several compound parts overlap.
  function transition(first, second, started) {
    const a = colliders.get(first), b = colliders.get(second);
    if (!a || !b || a === b) return;
    const key = a.id < b.id ? a.id+','+b.id : b.id+','+a.id;
    const pair = pairs.get(key);
    if (started) {
      if (pair) { pair.count++; return; }
      pairs.set(key, {a,b,count:1});
    } else {
      if (!pair || --pair.count) return;
      pairs.delete(key);
    }
    const type = started ? 'enter' : 'exit';
    if (a.sensor) triggers.push(Object.freeze({type, sensor:a, other:b}));
    if (b.sensor) triggers.push(Object.freeze({type, sensor:b, other:a}));
    if (!a.sensor && !b.sensor) contacts.push(Object.freeze({type: started ? 'start' : 'end', a, b}));
  }

  const api = Object.freeze({
    environment(options) { return environments.environment(options); },
    get deformables() { return deformation.meshes; },
    get triggers() { return triggers.slice(); },
    get breaks() { return machines.breaks; },
    raycast(options) { return spatial.raycast(options); },
    castBall(options) { return spatial.castBall(options); },
    overlapBall(options) { return spatial.overlapBall(options); },
    overlapBox(options) { return spatial.overlapBox(options); },
    capsule(options) { return createBody('capsule', options); },
    convex(options) { return createBody('convex', options); },
    compound(options) { return createBody('compound', options); },
    slider(a, b, options) { return connect('slider', a, b, options); },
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
      for (let i=0; i<raw.numColliders(); i++) colliders.delete(raw.collider(i).handle);
      for (const [key,pair] of pairs) if (pair.a === body || pair.b === body) pairs.delete(key);
      triggers = triggers.filter(t => t.sensor !== body && t.other !== body);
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
      triggers = [];
      queue.drainCollisionEvents(transition);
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
      triggers = [];
      pairs.clear();
      queue.free();
      world.free();
    }
  });
  // Keep solver objects private. All systems share one step and lifetime.
  const context = {R, world, api, lookup, colliders, live, read, dimensions, tickRate,
    vector, tuple, positive, nonnegative, finite};
  const environments = environmentSystem({...context,forced});
  const spatial = spatialSystem(context);
  const shapes = shapeSystem(context);
  const structures = structureSystem({...context,joints});
  const machines = machineSystem({...context,joints});
  const characters = characterSystem({...context,spatial});
  const projectiles = projectileSystem(context);
  const vehicles = vehicleSystem({...context,spatial});
  const deformation = deformationSystem({...context,forced});
  const systems = [spatial, environments, characters, vehicles, machines, structures, projectiles, deformation];
  return api;
}
