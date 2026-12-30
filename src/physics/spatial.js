// Rapier uses the upper 16 bits for membership and the lower 16 for filtering.
export function collisionGroups({layer, mask}) {
  return ((layer << 16) | mask) >>> 0;
}

export function canCollide(a, b) {
  return !!((a.layer & b.mask) && (b.layer & a.mask));
}

function bits(value, name, min) {
  if (!Number.isInteger(value) || value < min || value > 0xffff)
    throw RangeError(`Expected integer ${name} from ${min} to 65535`);
  return value;
}

export function normalizeCollision({layer = 1, mask = 0xffff, sensor = false}) {
  if (typeof sensor !== 'boolean') throw TypeError('Expected boolean sensor');
  return {layer: bits(layer, 'layer', 1), mask: bits(mask, 'mask', 0), sensor};
}

export function spatialSystem({R, world, colliders, lookup, live, read, dimensions,
  vector, tuple, positive}) {
  const identity = dimensions === 2 ? 0 : {x:0, y:0, z:0, w:1};
  const stationary = vector(Array(dimensions).fill(0));
  const fresh = new Set();
  let dirty = false;

  function configure(desc, groups) {
    desc.setCollisionGroups(collisionGroups(groups)).setSensor(groups.sensor);
    // Include fixed/kinematic and kinematic/kinematic trigger pairs.
    if (groups.sensor) desc.setActiveCollisionTypes(R.ActiveCollisionTypes.ALL);
    return desc;
  }

  function visit({exclude, mask = 0xffff, includeSensors = false}, center, half, test, source) {
    bits(mask, 'query mask', 0);
    if (typeof includeSensors !== 'boolean') throw TypeError('Expected boolean includeSensors');
    if (exclude !== undefined) lookup(exclude);

    // A query's mask selects layers independently of the body's physical mask.
    const matches = body => body !== exclude && (body.layer & mask) && (includeSensors || !body.sensor)
      && (!source || canCollide(source, body));
    // Rapier rebuilds its spatial index at step time. Avoid stale handles after
    // edits, including same-tick terrain replacement, without advancing time.
    if (dirty) {
      for (const [handle, body] of colliders) {
        if (matches(body)) test(world.getCollider(handle), body);
      }
    } else {
      world.collidersWithAabbIntersectingAabb(vector(center), vector(half), collider => {
        const body = colliders.get(collider.handle);
        if (body && matches(body)) test(collider, body);
        return true;
      });
    }
  }

  function overlap(options, shape, half) {
    const center = read(options.position, 'position');
    const position = vector(center), bodies = new Set();
    visit(options, center, half, (collider, body) => {
      if (!bodies.has(body) && collider.intersectsShape(shape, position, identity))
        bodies.add(body);
    });
    return Object.freeze([...bodies].sort((a,b) => a.id - b.id));
  }

  function overlapBall(options) {
    live();
    const radius = positive(options.radius, 'radius');
    return overlap(options, new R.Ball(radius), Array(dimensions).fill(radius));
  }

  function overlapBox(options) {
    live();
    const half = read(options.size, 'size').map(n => positive(n / 2, 'half extent'));
    return overlap(options, new R.Cuboid(...half), half);
  }

  function cast(options, radius, source) {
    const origin = read(options.origin, 'origin'), direction = read(options.direction, 'direction');
    const limit = positive(options.maxDistance, 'maxDistance');
    const length = Math.hypot(...direction);
    if (!length) throw RangeError('Expected nonzero direction');
    const unit = direction.map(n => n / length);
    const start = vector(origin), velocity = vector(unit);
    const ball = radius ? new R.Ball(radius) : null;
    const ray = ball ? null : new R.Ray(start, velocity);
    const center = origin.map((x,i) => x + unit[i] * limit / 2);
    const half = unit.map(x => Math.abs(x) * limit / 2 + radius);
    let nearest = null;
    visit(options, center, half, (collider, body) => {
      const hit = ball
        ? collider.castShape(stationary, ball, start, identity, velocity, 0, limit, true)
        : collider.castRayAndGetNormal(ray, limit, !source);
      if (!hit) return;
      const distance = ball ? hit.time_of_impact : hit.timeOfImpact;
      if (nearest && (distance > nearest.distance ||
          (distance === nearest.distance && body.id >= nearest.body.id))) return;
      // Shape casts return witnesses in local coordinates. The moving ball
      // has identity rotation, so translate its witness and reverse its normal.
      const offset = ball ? tuple(hit.witness2) : null;
      const point = origin.map((x,i) => x + unit[i] * distance + (offset ? offset[i] : 0));
      const normal = ball ? tuple(hit.normal2).map(x => x === 0 ? 0 : -x) : tuple(hit.normal);
      nearest = {body, distance, point: Object.freeze(point), normal: Object.freeze(normal)};
    }, source);
    return nearest && Object.freeze(nearest);
  }

  return {
    normalize: normalizeCollision, configure, overlapBall, overlapBox,
    raycast(options) { live(); return cast(options, 0); },
    castBall(options) { live(); return cast(options, positive(options.radius, 'radius')); },
    // Controller supports require mutual filtering. Unlike public solid rays,
    // a suspension probe starting inside a body needs the exit surface.
    supportRay(body, origin, direction, maxDistance) {
      return cast({origin, direction, maxDistance, exclude:body}, 0, body);
    },
    supportCandidates(body, center, half, test) {
      visit({exclude:body}, center, half, test, body);
    },
    // A character controller can sweep only shapes already in Rapier's index.
    // Defer its move when a new solid is within reach of this tick's motion.
    needsRefresh(body, reach) {
      if (!fresh.size) return false;
      const bounds = new R.Cuboid(...body.size.map(n => n / 2 + reach));
      const center = vector(body.position);
      for (const other of fresh) {
        if (other === body || !canCollide(body, other)) continue;
        const raw = lookup(other);
        for (let i = 0; i < raw.numColliders(); i++) {
          if (raw.collider(i).intersectsShape(bounds, center, identity)) return true;
        }
      }
      return false;
    },
    onPoseChange() { dirty = true; },
    onCreate(body) { dirty = true; if (!body.sensor) fresh.add(body); },
    onRemove(body) { dirty = true; fresh.delete(body); },
    beforeStep() {},
    afterStep() { dirty = false; fresh.clear(); },
    free() { fresh.clear(); }
  };
}
