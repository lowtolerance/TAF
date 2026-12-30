// These coefficients are gameplay presets. Explicit coefficients override
// the chosen preset, and Rapier combines the two touching surface values.
const presets = new Map([
  ['default',[.5,0]], ['ice',[.02,.05]], ['rubber',[1,.9]],
  ['wood',[.55,.25]], ['steel',[.3,.1]], ['stone',[.9,.05]],
]);
const rules = new Map([
  ['average','Average'], ['min','Min'], ['max','Max'], ['multiply','Multiply'],
]);

function finite(value, name) {
  if (!Number.isFinite(value) || !Number.isFinite(Math.fround(value)))
    throw RangeError('Invalid ' + name);
  return value || 0; // Keep negative zero out of serialized geometry.
}

export function material({material='default',friction,restitution,
  frictionCombine='average',restitutionCombine='average'}) {
  if (!presets.has(material)) throw TypeError('Unknown physics material');
  if (!rules.has(frictionCombine) || !rules.has(restitutionCombine))
    throw TypeError('Unknown coefficient combine rule');
  const [mu,e] = presets.get(material);
  friction = finite(friction === undefined ? mu : friction,'friction');
  restitution = finite(restitution === undefined ? e : restitution,'restitution');
  if (friction < 0 || restitution < 0 || restitution > 1)
    throw RangeError('Expected nonnegative friction and restitution between 0 and 1');
  return Object.freeze({material,friction,restitution,frictionCombine,restitutionCombine});
}

function positive(value, name) {
  if (Math.fround(finite(value,name)) <= 0) throw RangeError('Expected positive ' + name);
  return value;
}
function tuple(v, count) {
  if (!Array.isArray(v) || v.length !== count) throw TypeError('Invalid shape vector');
  return Object.freeze(Array.from(v,x=>finite(x,'shape component')));
}
function localRotation(value, dimensions) {
  if (dimensions === 2) return finite(value === undefined ? 0 : value,'part rotation');
  const q = tuple(value === undefined ? [0,0,0,1] : value,4);
  const length = Math.hypot(...q);
  if (!length) throw RangeError('Expected a nonzero part rotation');
  // Avoid renormalizing an already serialized unit quaternion on every hop.
  return Math.abs(length-1) < 1e-14 ? q : Object.freeze(q.map(v=>v/length));
}

// The caller can supply an unordered point cloud. Check the affine span at
// solver precision before constructing a native hull. Collinear polygons
// and coplanar polyhedra are invalid, even in a received snapshot.
function hull(input, dimensions) {
  if (!Array.isArray(input) || input.length < dimensions+1 || input.length > 256)
    throw RangeError('Expected '+(dimensions+1)+' to 256 hull points');
  const points = Object.freeze(Array.from(input,p=>tuple(p,dimensions)));
  const relative = points.map(p=>p.map((v,i)=>Math.fround(v)-Math.fround(points[0][i])));
  const longest = vectors=>vectors.reduce((a,b)=>Math.hypot(...a)>=Math.hypot(...b)?a:b);
  const axis = longest(relative);
  const extent = Math.hypot(...axis);
  if (!extent) throw RangeError('Coincident hull points');
  const [x,y,z=0] = axis;
  const perpendicular = longest(relative.map(([u,v,w=0])=>[y*w-z*v,z*u-x*w,x*v-y*u]));
  const area = Math.hypot(...perpendicular);
  if (area <= 1e-7*extent*extent) throw RangeError('Collinear hull points');
  if (dimensions === 3 && !relative.some(p=>
    Math.abs(p.reduce((s,n,i)=>s+n*perpendicular[i],0))>1e-7*extent*area))
    throw RangeError('Coplanar hull points');
  return points;
}

function primitive(shape, options, dimensions) {
  if (shape === 'box') {
    const size = tuple(options.size,dimensions);
    for (const length of size) positive(length/2,'box extent');
    return {size};
  }
  if (shape === 'ball') return {radius:positive(options.radius,'radius')};
  if (shape === 'capsule') return {radius:positive(options.radius,'radius'),
    halfHeight:positive(options.halfHeight,'capsule halfHeight')};
  if (shape === 'convex') return {points:hull(options.points,dimensions)};
  throw TypeError('Unknown or nested collider shape');
}

// This decoder has no solver dependencies. Creation and replica validation
// use the same frozen geometry, including normalized local transforms.
export function geometry(shape, options, dimensions) {
  if (shape !== 'compound') return Object.freeze(primitive(shape,options,dimensions));
  if (!Array.isArray(options.parts) || !options.parts.length || options.parts.length>32)
    throw RangeError('Expected 1 to 32 compound parts');
  const parts = Array.from(options.parts,part=>{
    const {shape,position=Array(dimensions).fill(0),rotation} = part;
    return Object.freeze({shape,...primitive(shape,part,dimensions),
      position:tuple(position,dimensions),rotation:localRotation(rotation,dimensions)});
  });
  return Object.freeze({parts:Object.freeze(parts)});
}

export function boundingRadius(body) {
  switch (body.shape) {
    case 'box': return Math.hypot(...body.size)/2;
    case 'ball': return body.radius;
    case 'capsule': return body.radius+body.halfHeight;
    case 'convex': return Math.max(...body.points.map(p=>Math.hypot(...p)));
    case 'compound': return Math.max(...body.parts.map(p=>Math.hypot(...p.position)+boundingRadius(p)));
    default: throw TypeError('Unknown collider shape');
  }
}

export function shapeSystem({R,dimensions}) {
  const desc = R.ColliderDesc;
  function collider(shape, value) {
    switch (shape) {
      case 'box': return desc.cuboid(...value.size.map(n=>n/2));
      case 'ball': return desc.ball(value.radius);
      case 'capsule': return desc.capsule(value.halfHeight,value.radius);
      case 'convex': {
        // Rapier may defer solving the hull until intoRaw(). Probe it before
        // a body or any of its sibling colliders are added to the world.
        const hull = desc.convexHull(new Float32Array(value.points.flat()));
        const probe = hull?.shape.intoRaw();
        if (!probe) throw RangeError('Failed to construct a convex hull');
        probe.free();
        return hull;
      }
    }
  }
  function prepare(shape, options) {
    const data = geometry(shape,options,dimensions);
    if (shape !== 'compound') return {geometry:data,parts:[collider(shape,data)]};
    const parts = data.parts.map(part=>{
      const c = collider(part.shape,part);
      c.setTranslation(...part.position);
      if (dimensions === 2) c.setRotation(part.rotation);
      else {
        const [x,y,z,w] = part.rotation;
        c.setRotation({x,y,z,w});
      }
      return c;
    });
    return {geometry:data,parts};
  }
  function configure(c, value) {
    const combine = R.CoefficientCombineRule;
    return c.setFriction(value.friction).setRestitution(value.restitution)
      .setFrictionCombineRule(combine[rules.get(value.frictionCombine)])
      .setRestitutionCombineRule(combine[rules.get(value.restitutionCombine)]);
  }
  return {prepare,material,configure};
}
