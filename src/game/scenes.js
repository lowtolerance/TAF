import {copyComponents,createWorld} from './world.js';

// Definitions are authored data. Compile once, sharing immutable prefab branches.
// A tiny acyclic graph can describe a vast tree, so bound expanded cost too.
function key(name) {
  if (typeof name!=='string' || !/^[a-zA-Z0-9_.:/-]{1,64}$/.test(name))
    throw TypeError('Invalid scene or prefab name');
  return name;
}

function fields(value,allowed) {
  if (!value || typeof value!=='object' ||
      ![null,Object.prototype].includes(Object.getPrototypeOf(value)))
    throw TypeError('Expected a plain game definition');
  for (const name of Reflect.ownKeys(value)) {
    const field = Object.getOwnPropertyDescriptor(value,name);
    if (!field.enumerable || !Object.hasOwn(field,'value') || typeof name!=='string' ||
        (allowed && !allowed.includes(name))) throw TypeError('Invalid definition field');
  }
  return value;
}

function list(value=[]) {
  if (!Array.isArray(value) || value.length>4096) throw TypeError('Expected up to 4096 game entities');
  return value;
}

function compiler(definitions) {
  const raw = new Map(Object.entries(fields(definitions)));
  const compiled = new Map(), active = new Set();

  function resolve(name,depth) {
    key(name);
    if (compiled.has(name)) return compiled.get(name);
    if (!raw.has(name)) throw RangeError('Unknown prefab '+name);
    if (active.has(name)) throw TypeError('Prefab cycle at '+name);
    active.add(name);
    const result = compile(raw.get(name),depth);
    active.delete(name);
    compiled.set(name,result);
    return result;
  }

  function compile(spec,depth=0) {
    if (depth>=64) throw RangeError('Prefab nesting limit');
    const {prefab,components={},children} = fields(spec,['prefab','components','children']);
    const base = prefab===undefined ? null : resolve(prefab,depth+1);
    const data = {...base?.data,...copyComponents(components)};
    const nodes = base ? [...base.nodes] : [];
    let count = base?.count ?? 1, height = base?.height ?? 1;
    for (const child of list(children)) {
      const node = compile(child,depth+1);
      count += node.count;
      height = Math.max(height,node.height+1);
      if (count>4096 || height>64) throw RangeError('Prefab expansion limit');
      nodes.push(node);
    }
    return {data,nodes,count,height};
  }

  function scene(def) {
    const {entities} = fields(def,['entities']);
    const roots = [], tags = new Set();
    let count = 0;
    for (const spec of list(entities)) {
      const node = compile(spec);
      count += node.count;
      if (count>4096) throw RangeError('Scene expansion limit');
      const tag = node.data.persistent;
      if (typeof tag==='string' && tag.length) {
        if (tags.has(tag)) throw TypeError('Duplicate persistent key');
        tags.add(tag);
      }
      roots.push(node);
    }
    return roots;
  }

  for (const name of raw.keys()) resolve(name,0);
  raw.clear();
  return {compile,scene};
}

function instantiate(world,node,parent) {
  const id = world.spawn(node.data,{parent});
  try {
    for (const child of node.nodes) instantiate(world,child,id);
    return id;
  } catch (error) {
    world.destroy(id);
    throw error;
  }
}

export function createGame({prefabs={},scenes={}}={}) {
  const world = createWorld(), definitions = compiler(prefabs);
  const ready = new Map(), pending = new Map();
  let current = null, paused = false;
  for (const [name,def] of Object.entries(fields(scenes)))
    ready.set(key(name),definitions.scene(def));

  // A background load never changes the active scene. The host chooses the
  // boundary at which to enter, even if multiple loads finish out of order.
  function preload(name,load) {
    key(name);
    if (ready.has(name)) return Promise.resolve();
    if (pending.has(name)) return pending.get(name);
    if (typeof load!=='function') throw TypeError('Expected a scene loader');
    const task = Promise.resolve().then(()=>load(name)).then(def=>{
      ready.set(name,definitions.scene(def));
    }).finally(()=>pending.delete(name));
    pending.set(name,task);
    return task;
  }

  function betweenSteps() {
    if (world.stepping) throw Error('Change scene or pause state between steps');
  }

  function transition(name,roots) {
    betweenSteps();
    // Stage changes in isolation so even an exhausted ID space cannot tear
    // down the active scene. Keep the same world object and system schedule.
    const next = createWorld();
    next.restore(world.snapshot());
    const carried = new Set();
    for (const id of next.query()) {
      if (!next.has(id) || next.parent(id)!==null) continue;
      const tag = next.get(id,'persistent');
      if (typeof tag==='string' && tag.length) {
        if (carried.has(tag)) throw TypeError('Duplicate persistent key');
        carried.add(tag);
      }
      else if (tag!==true) next.destroy(id);
    }
    for (const node of roots) {
      if (carried.has(node.data.persistent)) continue;
      instantiate(next,node,null);
    }
    world.restore(next.snapshot());
    current = name;
  }

  function enter(name) {
    if (!ready.has(key(name))) throw RangeError('Scene is not loaded: '+name);
    transition(name,ready.get(name));
  }

  function snapshot() {
    return {version:1,scene:current,paused,world:world.snapshot()};
  }

  function restore(save) {
    betweenSteps();
    const {version,scene,paused:hold,world:state} = fields(save,['version','scene','paused','world']);
    if (version!==1 || typeof hold!=='boolean' || (scene!==null && !ready.has(scene)))
      throw TypeError('Invalid game save or unloaded scene');
    world.restore(state);
    current = scene;
    paused = hold;
  }

  return Object.freeze({
    world, get scene() { return current; }, get paused() { return paused; },
    preload, enter, leave:()=>transition(null,[]),
    spawn:(spec,{parent=null}={})=>instantiate(world,definitions.compile(spec),parent),
    pause() { betweenSteps(); paused = true; },
    resume() { betweenSteps(); paused = false; },
    step(input) { if (!paused) world.step(input); },
    snapshot,restore,
  });
}
