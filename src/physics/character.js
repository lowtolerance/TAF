import {collisionGroups} from './spatial.js';

// Rapier supplies swept movement, walkable slopes and autostep.
// The host owns the fixed tick and queues one movement intent.
export function characterSystem({R,world,api,lookup,colliders,spatial,live,read,dimensions,tickRate,
  vector,tuple,positive,nonnegative}) {
  const actors = new Map();
  const zero = Array(dimensions).fill(0);
  const dt = 1 / tickRate;

  function character({position, layer, mask, size = [0.6,1.8,0.6].slice(0,dimensions),
    speed = 4, jumpSpeed = 6, stepHeight = 0.35, maxSlope = Math.PI / 4}) {
    live();
    positive(speed, 'speed');
    nonnegative(jumpSpeed, 'jump speed');
    nonnegative(stepHeight, 'step height');
    if (nonnegative(maxSlope, 'slope angle') >= Math.PI / 2)
      throw RangeError('Expected maxSlope below pi/2 radians');
    const body = api.box({type:'kinematic', position:read(position, 'position'), size, layer, mask});
    const raw = lookup(body);
    const offset = Math.min(0.01, ...body.size.map(n => n / 10));
    const controller = world.createCharacterController(offset);
    controller.setMaxSlopeClimbAngle(maxSlope);
    controller.setMinSlopeSlideAngle(maxSlope);
    controller.enableSnapToGround(Math.max(offset * 2, stepHeight / 2));
    const actor = {body,raw,controller,offset,stepHeight,speed,jumpSpeed,normalY:Math.cos(maxSlope),
      collider:raw.collider(0), width:Math.min(size[0],size[2] ?? size[0]) / 3,
      direction:zero, jump:false, jumped:false, vy:0, support:null, fresh:true};
    actors.set(body, actor);
    return Object.freeze({
      body,
      get jumped() { lookup(body); return actor.jumped; },
      get grounded() { lookup(body); return actor.support !== null; },
      get support() { lookup(body); return actor.support; },
      move(direction, jump = false) {
        lookup(body);
        if (typeof jump !== 'boolean') throw TypeError('Expected boolean jump');
        const intent = read(direction, 'direction');
        intent[1] = 0;
        const scale = Math.max(1, Math.hypot(...intent));
        actor.direction = intent.map(n => n / scale);
        actor.jump = jump;
      }
    });
  }

  // Identify the actual walkable surface under the feet, including on
  // descending platforms where snap-to-ground may emit no collision.
  function supportUnder(actor) {
    const {body,collider,offset,normalY} = actor;
    const reach = 2.5 * offset;
    const center = body.position;
    center[1] -= body.size[1] / 2;
    const half = body.size.map((n,i) => i===1 ? reach : n / 2);
    let best = null, distance = reach;
    spatial.supportCandidates(body, center, half, (other, candidate) => {
      const hit = other.contactCollider(collider, reach);
      if (hit && hit.distance <= distance && hit.normal1.y >= Math.max(1e-5, normalY - 1e-5)) {
        best = candidate;
        distance = hit.distance;
        actor.normal = tuple(hit.normal1);
      }
    });
    return best;
  }

  function movement(actor) {
    const {controller,collider,direction,speed,stepHeight,support} = actor;
    // Use the actual support after geometry refresh. A positive vertical
    // velocity alone cannot distinguish a new jump from an ongoing ascent.
    actor.jumped = actor.jump && !!support && actor.jumpSpeed>0;
    if (actor.jump && support) actor.vy = actor.jumpSpeed;
    actor.vy += world.gravity.y * dt;
    if (stepHeight && support && actor.vy <= 0)
      controller.enableAutostep(stepHeight, actor.width, false);
    else controller.disableAutostep();
    const desired = direction.map(n => n * speed * dt);
    desired[1] = actor.vy * dt;
    actor.direction = zero;
    actor.jump = false;
    let delta = desired, filter;
    if (support?.type === 'kinematic' && actor.vy <= 0) {
      // Rapier may carry a rider at contact but omit lateral motion during
      // a descending snap. Walk in the platform's plane and add its actual
      // displacement once. Sweep against all other geometry, including walls.
      const [nx,ny,nz=0] = actor.normal;
      desired[1] = -(nx * desired[0] + nz * (desired[2] ?? 0)) / ny;
      delta = support.velocity.map((speed,i) => desired[i] + speed * dt);
      filter = other => colliders.get(other.handle) !== support;
    }
    controller.computeColliderMovement(collider, vector(delta), R.QueryFilterFlags.EXCLUDE_SENSORS,
      collisionGroups(actor.body), filter);
    // A ceiling cancels upward momentum immediately instead of pinning the
    // player to it until the intended jump would have reached its apex.
    if (actor.vy > 0) {
      for (let i = 0; i < controller.numComputedCollisions(); i++) {
        if (controller.computedCollision(i).normal1.y < -0.01) actor.vy = 0;
      }
    }
    return tuple(controller.computedMovement());
  }

  function beforeStep() {
    for (const actor of actors.values()) {
      const reach = actor.stepHeight + 3 * actor.offset + dt * (actor.speed + actor.jumpSpeed
        + Math.abs(actor.vy) + Math.abs(world.gravity.y) * dt);
      if (!actor.fresh && spatial.needsRefresh(actor.body, reach)) {
        // Hold the pose until the new geometry is indexed. Otherwise the
        // previous tick's velocity would move us twice on this tick.
        actor.raw.setLinvel(vector(zero), true);
        actor.fresh = true;
      }
      if (actor.fresh) {
        actor.support = supportUnder(actor);
        continue;
      }
      const delta = movement(actor);
      actor.raw.setLinvel(vector(delta.map(n => n * tickRate)), true);
    }
  }

  function afterStep() {
    for (const actor of actors.values()) {
      // Resolve moves near new geometry here so even a first-tick jump sees its floor.
      if (actor.fresh) {
        actor.fresh = false;
        const delta = movement(actor);
        actor.raw.setTranslation(vector(actor.body.position.map((p,i) => p + delta[i])), true);
        actor.raw.setLinvel(vector(delta.map(n => n * tickRate)), true);
        world.propagateModifiedBodyPositionsToColliders();
        spatial.onPoseChange();
      }
      actor.support = actor.vy > 0 ? null : supportUnder(actor);
      if (actor.support) actor.vy = 0;
    }
  }

  function onRemove(body) {
    const actor = actors.get(body);
    if (actor) {
      world.removeCharacterController(actor.controller);
      actors.delete(body);
    }
    for (const other of actors.values()) if (other.support === body) other.support = null;
  }

  function free() {
    for (const actor of actors.values()) world.removeCharacterController(actor.controller);
    actors.clear();
  }
  return {character, beforeStep, afterStep, onRemove, free};
}
