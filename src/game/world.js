// A world owns only simulation data. Hosts, renderers and callbacks stay outside saves.
const limit = Number.MAX_SAFE_INTEGER;
const byId = (a,b) => a-b;
const reserved = key => key==='__proto__' || key==='constructor' || key==='prototype';

function checkName(key) {
  if (typeof key!=='string' || !/^[a-zA-Z0-9_.:/-]{1,64}$/.test(key) || reserved(key))
    throw TypeError('Invalid component or system name');
}

function record(value) {
  if (!value || typeof value!=='object' ||
      ![Object.prototype,null].includes(Object.getPrototypeOf(value)))
    throw TypeError('Expected a plain record');
}

function field(value,key) {
  const entry = Object.getOwnPropertyDescriptor(value,key);
  if (!entry?.enumerable || !Object.hasOwn(entry,'value') || typeof key!=='string' || reserved(key))
    throw TypeError('Expected an enumerable JSON data property');
  return entry.value;
}

// Copy at ownership boundaries. Reject lossy JSON conversions and bound the
// expansion of shared subtrees. The live values from get() need no per-tick copy.
function copyValue(value) {
  let remaining = 65536;
  function copy(item,depth) {
    if (--remaining<0 || depth>64) throw RangeError('Component data too large or deeply nested');
    if (item===null || typeof item==='string' || typeof item==='boolean') return item;
    if (typeof item==='number' && Number.isFinite(item)) return item===0 ? 0 : item;
    if (Array.isArray(item)) {
      if (item.length>remaining || Reflect.ownKeys(item).length!==item.length+1)
        throw TypeError('Expected a dense JSON array');
      const result = [];
      for (let i=0;i<item.length;i++) result.push(copy(field(item,String(i)),depth+1));
      return result;
    }
    record(item);
    const result = {};
    for (const key of Reflect.ownKeys(item)) result[key] = copy(field(item,key),depth+1);
    return result;
  }
  return copy(value,0);
}

export function copyComponents(components) {
  record(components);
  const result = {};
  for (const name of Reflect.ownKeys(components)) {
    checkName(name);
    result[name] = copyValue(field(components,name));
  }
  return result;
}

function addMember(index,name,id) {
  if (!index.has(name)) index.set(name,new Set());
  index.get(name).add(id);
}

function removeMember(index,name,id) {
  const members = index.get(name);
  members.delete(id);
  if (!members.size) index.delete(name);
}

function insert(entities,index,id,parent,components) {
  entities.set(id,{parent,components,children:new Set()});
  for (const name of Object.keys(components)) addMember(index,name,id);
}

// Build both indices and validate the entire forest before replacing live data.
// A parent can have a higher ID than its child after reparenting.
function readSnapshot(save) {
  record(save);
  const tick = field(save,'tick'), nextId = field(save,'nextId'), rows = field(save,'entities');
  if (field(save,'version')!==1 || !Number.isSafeInteger(tick) || tick<0 ||
      !Number.isSafeInteger(nextId) || nextId<1 || !Array.isArray(rows) || rows.length>=nextId)
    throw TypeError('Invalid world snapshot');
  const entities = new Map(), index = new Map(), pending = [];
  for (let i=0;i<rows.length;i++) {
    const row = field(rows,String(i));
    record(row);
    const id = field(row,'id'), parent = field(row,'parent');
    if (!Number.isSafeInteger(id) || id<1 || id>=nextId || entities.has(id))
      throw TypeError('Invalid or duplicate entity ID');
    insert(entities,index,id,parent,copyComponents(field(row,'components')));
    if (parent===null) pending.push(id);
  }
  for (const [id,{parent}] of entities) {
    if (parent===null) continue;
    if (!entities.has(parent)) throw TypeError('Missing parent entity');
    entities.get(parent).children.add(id);
  }
  for (let i=0;i<pending.length;i++) {
    for (const child of entities.get(pending[i]).children) pending.push(child);
  }
  if (pending.length!==entities.size) throw TypeError('Parent cycle');
  return {tick,nextId,entities,index};
}

export function createWorld() {
  let entities = new Map(), index = new Map(), nextId = 1, tick = 0;
  let systems = [], stepping = false;

  function entity(id) {
    const entry = entities.get(id);
    if (!entry) throw RangeError('Unknown entity ID');
    return entry;
  }
  function betweenSteps() {
    if (stepping) throw Error('Operation requires a world between steps');
  }

  function spawn(components={}, {parent=null}={}) {
    const owner = parent===null ? null : entity(parent);
    if (nextId===limit) throw RangeError('Entity ID limit reached');
    const data = copyComponents(components);
    const id = nextId++;
    insert(entities,index,id,parent,data);
    owner?.children.add(id);
    return id;
  }
  function reparent(id,parent) {
    const entry = entity(id);
    for (let p=parent;p!==null;p=entity(p).parent) {
      if (p===id) throw RangeError('Parent cycle');
    }
    if (entry.parent!==null) entity(entry.parent).children.delete(id);
    entry.parent = parent;
    if (parent!==null) entity(parent).children.add(id);
  }
  function destroy(id) {
    if (!entities.has(id)) return false;
    const {parent} = entity(id);
    if (parent!==null) entity(parent).children.delete(id);
    const pending = [id];
    while (pending.length) {
      const current = pending.pop(), entry = entity(current);
      for (const child of entry.children) pending.push(child);
      for (const name of Object.keys(entry.components)) removeMember(index,name,current);
      entities.delete(current);
    }
    return true;
  }
  function set(id,name,value) {
    const {components} = entity(id);
    checkName(name);
    components[name] = copyValue(value);
    addMember(index,name,id);
  }
  function remove(id,name) {
    if (!index.get(name)?.has(id)) return false;
    delete entity(id).components[name];
    removeMember(index,name,id);
    return true;
  }

  // Iterate the smallest component set, then normalize order across saves and
  // remove/re-add operations. A result is safe to traverse while mutating.
  function query(...names) {
    if (!names.length) return [...entities.keys()].sort(byId);
    const sets = names.map(name=>index.get(name));
    if (sets.includes(undefined)) return [];
    const smallest = sets.reduce((a,b)=>a.size<=b.size ? a : b);
    const result = [];
    for (const id of smallest) if (sets.every(set=>set.has(id))) result.push(id);
    return result.sort(byId);
  }

  // Copy on registration so a running step has a stable schedule.
  function system(name,run,{priority=0}={}) {
    checkName(name);
    if (systems.some(s=>s.name===name)) throw Error('Duplicate system name');
    if (typeof run!=='function' || Object.prototype.toString.call(run)!=='[object Function]' ||
        !Number.isFinite(priority)) throw TypeError('Expected synchronous system and finite priority');
    const entry = {name,run,priority};
    systems = [...systems,entry].sort((a,b)=>a.priority-b.priority);
    return ()=>{ systems = systems.filter(s=>s!==entry); };
  }
  function step(input) {
    betweenSteps();
    if (tick===limit) throw RangeError('World tick limit reached');
    stepping = true;
    try {
      for (const {run} of systems) {
        const result = run(world,input);
        if (typeof result?.then==='function') throw TypeError('Expected synchronous system');
      }
      tick++;
    } finally {
      stepping = false;
    }
  }
  function snapshot() {
    betweenSteps();
    const rows = query().map(id=>{
      const {parent,components} = entity(id);
      return {id,parent,components:copyComponents(components)};
    });
    return {version:1,tick,nextId,entities:rows};
  }
  function restore(save) {
    betweenSteps();
    ({tick,nextId,entities,index} = readSnapshot(save));
  }

  const world = Object.freeze({
    get tick() { return tick; },
    get size() { return entities.size; },
    get stepping() { return stepping; },
    spawn,destroy,reparent,
    parent:id=>entity(id).parent,
    children:id=>[...entity(id).children].sort(byId),
    has:(id,name)=>name===undefined ? entities.has(id) : !!index.get(name)?.has(id),
    get:(id,name)=>index.get(name)?.has(id) ? entity(id).components[name] : undefined,
    set,remove,query,system,step,snapshot,restore,
  });
  return world;
}
