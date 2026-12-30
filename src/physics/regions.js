import {geometry,material} from './shapes.js';
import {normalizeCollision} from './spatial.js';

const LIMIT = 2 ** 22, MAX_BOXES = 16384;
const order = (a,b) => a.x-b.x || a.z-b.z;
const finite = n => Number.isFinite(n) && Number.isFinite(Math.fround(n));
const key = (x,z) => x+','+z;

function vector(value,n) {
  if (!Array.isArray(value) || value.length !== n) throw TypeError('Invalid region vector');
  const data = [...value];
  if (data.length !== n || !data.every(finite)) throw RangeError('Nonfinite region vector');
  return data;
}

// Validate and detach the entire batch before allocating solver handles. Even
// a bad last chunk should leave the current contacts and next body ID intact.
function fixedBox(value,dimensions) {
  const {type='fixed',position,velocity,mass=1,ccd=false,rotation,...options} = value;
  if (type !== 'fixed' || (velocity !== undefined && vector(velocity,dimensions).some(n=>n!==0)))
    throw TypeError('Regions accept fixed boxes only');
  if (!finite(mass) || Math.fround(mass) <= 0 || typeof ccd !== 'boolean')
    throw TypeError('Invalid region body options');
  const box = {type,position:vector(position,dimensions),mass,ccd,
    ...geometry('box',options,dimensions),...material(options),...normalizeCollision(options)};
  if (rotation !== undefined) {
    if (dimensions === 2) {
      if (!finite(rotation)) throw RangeError('Invalid region box rotation');
      box.rotation = rotation;
    } else {
      box.rotation = vector(rotation,4);
      if (!Math.hypot(...box.rotation)) throw RangeError('Invalid region quaternion');
    }
  }
  return box;
}

export function createPhysicsRegions(world,{size,radius=1,maxRegions=256,generate}) {
  const {dimensions} = world, depth = dimensions === 3 ? radius : 0;
  if (typeof generate !== 'function' || ![2,3].includes(dimensions) ||
      typeof world.box !== 'function' || typeof world.removeBody !== 'function')
    throw TypeError('Expected a physics world and a region generator');
  if (!finite(size) || Math.fround(size/2) <= 0) throw RangeError('Invalid region size');
  if (!Number.isSafeInteger(radius) || radius < 0 || !Number.isSafeInteger(maxRegions) ||
      maxRegions > 4096 || maxRegions < (2*radius+1)*(2*depth+1))
    throw RangeError('Expected a region budget from one complete window to 4096');

  let closed = false, busy = false, centers = new Map(), active = new Map();
  let regions = Object.freeze([]);
  let stats = Object.freeze({active:0,bodies:0,loaded:0,evicted:0});

  function live() {
    if (closed) throw Error('Physics regions have been freed');
    if (busy) throw Error('Cannot modify physics regions during generation');
    void world.gravity;
  }
  live();

  function coordinate(n) {
    const index = Math.floor(n/size) || 0;
    if (Math.abs(index)+radius > LIMIT || !finite((Math.abs(index)+radius+1)*size))
      throw RangeError('Region window out of bounds');
    return index;
  }

  function replace(wanted,refresh) {
    const next = new Map(), pending = [];
    let count = 0;
    for (const {x,z} of wanted) {
      const id = key(x,z);
      const keep = id !== refresh && active.get(id);
      next.set(id,keep);
      const descriptors = keep ? keep.bodies : generate(x,z);
      if (!Array.isArray(descriptors)) throw TypeError('Expected an array of region boxes');
      const length = descriptors.length;
      count += length;
      if (count > MAX_BOXES) throw RangeError('Region box budget exceeded');
      if (!keep) {
        const boxes = [];
        for (let i=0; i<length; i++) boxes.push(fixedBox(descriptors[i],dimensions));
        pending.push({id,x,z,boxes});
      }
    }
    if (!pending.length && next.size === active.size) return false;

    const staged = [];
    try {
      for (const {id,x,z,boxes} of pending) {
        const bodies = boxes.map(box=>{
          const body = world.box(box);
          staged.push(body);
          return body;
        });
        next.set(id,Object.freeze({x,z,bodies:Object.freeze(bodies)}));
      }
    } catch (error) {
      for (const body of staged) world.removeBody(body);
      throw error;
    }
    let evicted = 0;
    const present = new Set(world.bodies);
    for (const [id,entry] of active) {
      if (next.get(id) === entry) continue;
      evicted++;
      for (const body of entry.bodies) if (present.has(body)) world.removeBody(body);
    }
    active = next;
    regions = Object.freeze([...active.values()]);
    stats = Object.freeze({active:active.size,bodies:count,
      loaded:stats.loaded+pending.length,evicted:stats.evicted+evicted});
    return true;
  }

  function update(positions) {
    live();
    if (!Array.isArray(positions) || positions.length > 4096)
      throw RangeError('Expected at most 4096 region focus positions');
    busy = true;
    try {
      // The cost of a steady tick is linear in the number of players. Duplicate
      // centers and a change of player order don't cause a rebuild.
      const focus = new Map();
      for (const position of positions) {
        const [px,,pz=0] = vector(position,dimensions);
        const x = coordinate(px), z = coordinate(pz);
        focus.set(key(x,z),{x,z});
      }
      if (focus.size === centers.size && [...focus.keys()].every(id=>centers.has(id))) return false;
      // Sweep left to right. Windows have equal width, so each row only
      // needs to remember its right edge to skip all previously covered cells.
      const wanted = [], edge = new Map();
      for (const center of [...focus.values()].sort(order)) {
        const end = center.x+radius;
        for (let z=center.z-depth; z<=center.z+depth; z++) {
          const start = Math.max(center.x-radius,edge.get(z) ?? -Infinity);
          if (wanted.length+end-start+1 > maxRegions) throw RangeError('Region budget exceeded');
          for (let x=start; x<=end; x++) wanted.push({x,z});
          edge.set(z,end+1);
        }
      }
      const changed = replace(wanted.sort(order));
      centers = focus;
      return changed;
    } finally {
      busy = false;
    }
  }

  function refresh(x,z=0) {
    live();
    if (![x,z].every(n=>Number.isSafeInteger(n) && Math.abs(n)<=LIMIT) ||
        (dimensions === 2 && z !== 0)) throw RangeError('Invalid region index');
    const id = key(x,z);
    if (!active.has(id)) return false;
    busy = true;
    try {
      return replace(regions,id);
    } finally {
      busy = false;
    }
  }

  function free() {
    if (closed) return;
    if (busy) throw Error('Cannot free physics regions during generation');
    replace([]);
    centers.clear();
    closed = true;
  }
  return Object.freeze({update,refresh,free,get regions(){return regions;},get stats(){return stats;}});
}
