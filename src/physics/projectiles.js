// Rapier owns the motion, collision response and broad phase. Keep enough of
// the start pose to report the point of impact even if a prop moves after a hit.
export function projectileSystem({R, world, api, lookup, colliders, live, read, dimensions,
  tickRate, tuple, positive, nonnegative, finite}) {
  const shots = new Map(), start = new Map();
  const identity = dimensions === 2 ? 0 : {x:0,y:0,z:0,w:1};
  const axes = dimensions === 2 ? ['x','y'] : ['x','y','z'];
  let impacts = [];

  function projectile({position, velocity, radius = 0.1, mass = 0.1, gravityScale = 1, lifetime = 5}) {
    live();
    finite(gravityScale, 'gravityScale');
    const ticks = Math.ceil(positive(lifetime, 'lifetime') * tickRate);
    if (!Number.isSafeInteger(ticks)) throw RangeError('Projectile lifetime too long');
    const body = api.ball({position:read(position, 'position'), velocity:read(velocity, 'velocity'),
      radius, mass, friction:0, ccd:true});
    lookup(body).setGravityScale(gravityScale, true);
    shots.set(body, ticks);
    return body;
  }

  function explode({position, radius, impulse}) {
    live();
    const center = read(position, 'position');
    positive(radius, 'radius');
    nonnegative(impulse, 'impulse');
    const affected = [];
    if (!impulse) return affected;
    for (const body of colliders.values()) {
      if (body.type !== 'dynamic') continue;
      const delta = body.position.map((v,i) => v - center[i]);
      const distance = Math.hypot(...delta);
      if (distance >= radius) continue;
      // A body exactly at the epicentre has no radial direction. Lift it.
      if (!distance) delta[1] = 1;
      const strength = impulse * (1 - distance/radius);
      body.applyImpulse(delta.map(d => d / (distance || 1) * strength));
      affected.push(body);
    }
    return affected;
  }

  function pose(body) {
    const raw = lookup(body);
    return {position:raw.translation(), rotation:raw.rotation(), velocity:raw.linvel(),
      radius:body.radius ?? Math.hypot(...body.size)/2};
  }

  function beforeStep() {
    impacts = [];
    if (!shots.size) return;
    for (const body of colliders.values()) {
      if (body.type !== 'fixed') start.set(body, pose(body));
    }
  }

  // Pair casts return local-space witnesses. A sphere is invariant under
  // rotation, so identity lets us add its offset to its world-space centre.
  function point(origin, velocity, hit) {
    const offset = tuple(hit.witness1), v = tuple(velocity);
    return tuple(origin).map((p,i) => p + v[i]*hit.time_of_impact + offset[i]);
  }

  function contactPoint(shot, target) {
    const a = start.get(shot), b = start.get(target) ?? pose(target);
    const ball = lookup(shot).collider(0), collider = lookup(target).collider(0);
    const hit = ball.shape.castShape(a.position, identity, a.velocity,
      collider.shape, b.position, b.rotation, b.velocity, 0, 1/tickRate, true);
    if (hit && hit.time_of_impact > 0) return point(a.position, a.velocity, hit);
    // Rotation, acceleration or initial overlap can produce a contact not
    // covered by the linear sweep. Prefer the surface of the struck body.
    const contact = ball.contactCollider(collider, shot.radius);
    return contact ? tuple(contact.point2) : shot.position;
  }

  function displacement(body, pose) {
    const delta = lookup(body).translation();
    for (const axis of axes) delta[axis] -= pose.position[axis];
    return delta;
  }

  // Cull disjoint motion bounds in JS before allocating native shape casts.
  // A box's circumscribed sphere also encloses it throughout any rotation.
  function separated(a,b) {
    const span = a.radius + b.radius;
    for (const axis of axes) {
      const from = a.position[axis] - b.position[axis];
      const to = from + a.travel[axis] - b.travel[axis];
      if ((from > span && to > span) || (from < -span && to < -span)) return true;
    }
    return false;
  }

  // A burst can exhaust the solver's CCD substeps before the contact event.
  // Query the actual travel after stepping so newly placed voxels are indexed.
  // Compare moving bodies in relative motion (including head-on shot pairs).
  function swept(shot) {
    const a = start.get(shot), shape = lookup(shot).collider(0).shape;
    const travel = a.travel ??= displacement(shot, a);
    const wall = world.castShape(a.position, identity, travel, shape, 0, 1, true, R.QueryFilterFlags.ONLY_FIXED);
    let limit = wall?.time_of_impact ?? 1;
    let result = wall && {target:colliders.get(wall.collider.handle), position:tuple(wall.witness1)};
    for (const [body,b] of start) {
      if (body === shot) continue;
      b.travel ??= displacement(body,b);
      if (separated(a,b)) continue;
      b.shape ??= lookup(body).collider(0).shape;
      const hit = shape.castShape(a.position, identity, travel, b.shape,
        b.position, b.rotation, b.travel, 0, limit, true);
      if (!hit) continue;
      limit = hit.time_of_impact;
      result = {target:body, position:point(a.position,travel,hit)};
    }
    return result;
  }

  function afterStep() {
    if (!shots.size) return;
    const first = new Map();
    for (const {type,a,b} of api.contacts) {
      if (type !== 'start') continue;
      if (shots.has(a) && !first.has(a)) first.set(a,b);
      if (shots.has(b) && !first.has(b)) first.set(b,a);
    }
    const retire = [];
    for (const [shot,left] of shots) {
      const target = first.get(shot);
      const hit = target ? {target, position:contactPoint(shot,target)} : swept(shot);
      if (hit) impacts.push(Object.freeze({
        projectile:shot, target:hit.target, position:Object.freeze(hit.position)
      }));
      if (hit || left <= 1) retire.push(shot);
      else shots.set(shot, left-1);
    }
    // Capture both sides of a projectile pair before retiring either handle.
    start.clear();
    for (const body of retire) api.removeBody(body);
  }

  return {projectile, explode, beforeStep, afterStep,
    get impacts() { return impacts.slice(); },
    onRemove(body) { shots.delete(body); },
    free() { shots.clear(); start.clear(); impacts = []; }
  };
}
