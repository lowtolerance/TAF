// Keep the optional Rapier modules out of imports. A structure borrows its
// bodies. Only the welds belong to it.
const factories = new WeakMap();

export function createStructure(world, options) {
  const create = factories.get(world);
  if (!create) throw TypeError('Expected a live physics world');
  return create(options);
}

// Fixed joints lock the local frames together. Anchor both at the common
// midpoint, converting the world offset into their shared rest orientation.
function midpoint(a, b) {
  const start = a.position;
  const v = b.position.map((x,i) => (x-start[i])/2);
  const p = a.rotation, q = b.rotation;
  if (typeof p === 'number') {
    if (Math.cos(p-q) < 1-1e-9) throw RangeError('Bonds require matching orientations');
    const c = Math.cos(p), s = Math.sin(p);
    return [v[0]*c+v[1]*s, v[1]*c-v[0]*s];
  }
  const sign = p.reduce((sum,x,i) => sum+x*q[i],0) < 0 ? -1 : 1;
  if (p.some((x,i) => Math.abs(x-sign*q[i])>1e-5))
    throw RangeError('Bonds require matching orientations');
  const cross = ([x,y,z],[u,w,t]) => [y*t-z*w,z*u-x*t,x*w-y*u];
  const t = cross(p,v), u = cross(p,t);
  return v.map((x,i) => x+2*(u[i]-p[3]*t[i]));
}

function groups(bodies, bonds) {
  const edges = new Map(bodies.map(body => [body,[]]));
  for (const {a,b,broken} of bonds) {
    if (broken) continue;
    edges.get(a).push(b);
    edges.get(b).push(a);
  }
  const parts = [], seen = new Set();
  for (const first of bodies) {
    if (seen.has(first)) continue;
    seen.add(first);
    const part = [first];
    for (const body of part) for (const neighbor of edges.get(body)) {
      if (seen.has(neighbor)) continue;
      seen.add(neighbor);
      part.push(neighbor);
    }
    parts.push(Object.freeze(part));
  }
  return Object.freeze(parts);
}

export function structureSystem({api,world,lookup,joints,positive,nonnegative,live}) {
  const active = new Set();
  // Read actual normal impulses at the contacts. Integrating a force event
  // over a whole tick would overstate hits during shorter CCD substeps.
  function load(body) {
    if (body.type !== 'dynamic') return 0;
    const raw = lookup(body);
    let impulse = 0;
    for (let i = 0; i < raw.numColliders(); i++) {
      const collider = raw.collider(i);
      world.contactPairsWith(collider, other => {
        world.contactPair(collider,other, manifold => {
          for (let j = 0; j < manifold.numContacts(); j++) impulse += manifold.contactImpulse(j);
        });
      });
    }
    return impulse;
  }
  function detach(record) {
    if (!active.delete(record)) return;
    const {joint} = record;
    if (joints.has(joint)) api.removeJoint(joint);
  }
  function hit(record,amount) {
    if (!joints.has(record.joint)) { detach(record); return false; }
    record.health -= amount;
    if (record.health > 0) return false;
    detach(record);
    return true;
  }
  function create({bonds, strength=10, impactThreshold=1, breakSpeed}) {
    live();
    if (!Array.isArray(bonds) || !bonds.length) throw TypeError('Expected structural bonds');
    positive(strength,'strength');
    nonnegative(impactThreshold,'impactThreshold');
    if (breakSpeed !== undefined) positive(breakSpeed,'breakSpeed');
    const members = new Set(), pairs = new Set();
    const prepared = Array.from(bonds, link => {
      const {a,b} = link;
      lookup(a);
      lookup(b);
      if (a === b || a.sensor || b.sensor || (a.type !== 'dynamic' && b.type !== 'dynamic'))
        throw TypeError('Bonds require two distinct solid bodies with at least one dynamic body');
      const pair = a.id<b.id ? a.id+','+b.id : b.id+','+a.id;
      if (pairs.has(pair)) throw TypeError('Duplicate structural bond');
      pairs.add(pair);
      members.add(a);
      members.add(b);
      const anchorA = midpoint(a,b), anchorB = anchorA.map(n => -n);
      const speed = link.breakSpeed === undefined ? breakSpeed : positive(link.breakSpeed,'breakSpeed');
      const max = link.strength === undefined ? strength : positive(link.strength,'strength');
      return {a,b,max,options:{anchorA,anchorB,breakSpeed:speed}};
    });

    const records = [], handles = [];
    let disposed = false;
    function free() {
      if (disposed) return;
      disposed = true;
      for (const record of records) detach(record);
    }
    try {
      for (const {a,b,max,options} of prepared) {
        const joint = api.fixed(a,b,options);
        const record = {a,b,joint,health:max,impactThreshold};
        records.push(record);
        active.add(record);
        handles.push(Object.freeze({
          a,b,joint,strength:max,
          get health() { return joints.has(joint) ? record.health : 0; },
          get broken() { return !joints.has(joint); }
        }));
      }
    } catch (error) {
      free();
      throw error;
    }
    return Object.freeze({
      bonds:Object.freeze(handles),
      groups() {
        if (disposed) return Object.freeze([]);
        return groups(api.bodies.filter(b => members.has(b)),handles);
      },
      damage(body, amount) {
        lookup(body);
        if (disposed || !members.has(body)) throw TypeError('Body is not in this structure');
        nonnegative(amount,'damage');
        let count = 0;
        for (const record of records)
          if ((record.a === body || record.b === body) && hit(record,amount)) count++;
        return count;
      },
      free
    });
  }

  factories.set(api,create);
  return {
    beforeStep() {},
    afterStep() {
      if (!active.size) return;
      const impulses = new Map();
      function impulse(body) {
        if (!impulses.has(body)) impulses.set(body,load(body));
        return impulses.get(body);
      }
      for (const record of active) {
        const {a,b,impactThreshold} = record;
        hit(record,Math.max(0,impulse(a)-impactThreshold)+Math.max(0,impulse(b)-impactThreshold));
      }
    },
    onRemove(body) {
      for (const record of active) if (record.a === body || record.b === body) detach(record);
    },
    free() {
      factories.delete(api);
      active.clear();
    }
  };
}

function scalar(value, name, allowZero=false) {
  if (!Number.isFinite(value) || !Number.isFinite(Math.fround(value)) ||
      (allowZero ? value<0 : Math.fround(value)<=0)) throw RangeError('Invalid '+name);
  return value;
}

function vector(value, dimensions, name) {
  if (!Array.isArray(value) || value.length !== dimensions) throw TypeError('Invalid '+name);
  return Array.from(value,n => {
    if (!Number.isFinite(n) || !Number.isFinite(Math.fround(n))) throw RangeError('Invalid '+name);
    return n;
  });
}

export function createSoftBody(world,{position,size,mass=1,radius,stiffness=180,damping=5,
  velocity,material,layer,mask,breakSpeed}) {
  const d = world.dimensions, count = 1 << d;
  const origin = vector(position,d,'position');
  const extents = vector(size,d,'size').map(n => scalar(n,'size'));
  const shortest = Math.min(...extents);
  if (radius === undefined) radius = shortest*.2;
  if (scalar(radius,'radius') > shortest/4) throw RangeError('Soft body nodes would overlap');
  scalar(mass,'mass');
  const share = scalar(mass/count,'node mass');
  scalar(stiffness,'stiffness');
  scalar(damping,'damping',true);
  if (breakSpeed !== undefined) scalar(breakSpeed,'breakSpeed');
  const nodes = [], springs = [];
  const liveNodes = () => {
    const alive = new Set(world.bodies);
    const present = nodes.filter(n => alive.has(n));
    if (!present.length) throw Error('Soft body has no live nodes');
    return present;
  };
  function free() {
    const alive = new Set(world.bodies);
    for (const node of nodes) if (alive.has(node)) world.removeBody(node);
  }
  try {
    for (let i = 0; i < count; i++) {
      const corner = origin.map((x,k) => x + ((i >> k) & 1 ? 1 : -1)*(extents[k]/2-radius));
      nodes.push(world.ball({position:corner,velocity,radius,mass:share,material,layer,mask,ccd:true}));
    }
    // Edge springs resist stretch. Face and volume diagonals resist shear and
    // folding. Each distance is the actual solver-precision rest length.
    for (let i = 0; i < count; i++) {
      const a = nodes[i], from = a.position;
      for (let j = i+1; j < count; j++) {
        const b = nodes[j];
        const length = scalar(Math.hypot(...b.position.map((x,k) => x-from[k])),'node spacing');
        springs.push(world.spring(a,b,{length,stiffness,damping,breakSpeed,collide:true}));
      }
    }
    return Object.freeze({
      nodes:Object.freeze(nodes), springs:Object.freeze(springs),
      get center() {
        const positions = liveNodes().map(node => node.position);
        return Object.freeze(origin.map((_,i) => positions.reduce((sum,p) => sum+p[i],0)/positions.length));
      },
      applyImpulse(impulse) {
        const present = liveNodes();
        const part = vector(impulse,d,'impulse').map(n => n/present.length);
        for (const body of present) body.applyImpulse(part);
      },
      free
    });
  } catch (error) {
    free();
    throw error;
  }
}
