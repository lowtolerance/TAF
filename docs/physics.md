# TAF Physics and Physics Lab

This experimental 1.7 module pairs TAF's [fixed-step loop](fixed-step.md) with Rapier. A world has no display, clock, session or network dependency. Its host advances it once per simulation tick. A frame may be skipped without skipping a collision.

## Try the Lab

From a checkout of `experimental/1.7-taf-physics` with Node 24 or 26, run `npm ci --ignore-scripts` and `npm run physics`. For a local web cell preview use `npm run physics:web`. Every session starts in ANSI 16. Try dropping a crate on the right end of the beam, then pausing just before impact and stepping through it. Kick the hanging weight into the tower or aim underneath the stack and blast it apart.

| Key | Action |
| --- | --- |
| Left, Right | Move your yellow drop chute |
| W, S | Move it in depth in 3D |
| B, C | Drop a bouncy ball or a crate |
| Space | Apply an outward impulse from the floor below the chute |
| K | Kick the weight on the rope |
| G | Cycle gravity through −12, −2, 0 and +5 m/s² |
| D | Switch bays. The inactive world keeps its state and stops ticking |
| P, N | Pause or resume, or advance one tick while paused |
| R | Rebuild the active bay |
| T | Cycle supported display tiers |
| H, Q | Toggle help or exit |

For a local terminal with graphics support, run `npm run physics -- --detect` to negotiate. With known support you can grant `--graphics kitty` or `--graphics sixel --cell 8x16` explicitly, substituting the real cell dimensions. Use T to reach pixels. The normal web preview offers the three cell tiers. ANSI 16, indexed 256 and truecolor use native TAF-3D cell materials and a text HUD. Only the granted graphics path creates an RGB565 frame. H restores text controls. Plain mode reports a text summary. The minimum interactive grid is 40×14.

## Add physics to an app

Install the optional solver for each dimension you use alongside this branch's TAF package. The Lab needs both. The pinned Apache-2.0 Rapier compatibility packages embed WebAssembly. The TAF root export imports neither package.

```sh
npm install --save-exact @dimforge/rapier2d-compat@0.21.0
npm install --save-exact @dimforge/rapier3d-compat@0.21.0
```

```js
import {createElement as h, runView} from '@lowtolerance/taf';
import {createPhysicsWorld} from '@lowtolerance/taf/physics';

export default async function drop(ui) {
  const world = await createPhysicsWorld({dimensions:2, gravity:[0,-9.81]});
  try {
    world.box({position:[0,-0.5], size:[20,1], type:'fixed'});
    const ball = world.ball({position:[0,4], radius:0.5, mass:2, restitution:0.8});
    return await runView(ui, () => h('text', {},
      'Height '+ball.position[1].toFixed(2)+' m   Space jump   Q quit'), {
      simulation:{
        tickRate:world.tickRate, maxFPS:20,
        update(dtMs,tick,actions) {
          for (const action of actions) if (action==='jump') ball.applyImpulse([0,8]);
          world.step();
        }
      },
      onKey({key},ctx) {
        if (key.ch==='q' || key.name==='escape') ctx.exit();
        if (key.ch===' ' && !ctx.simulation.enqueue('jump')) ctx.exit('Input busy');
      }
    });
  } finally { world.free(); }
}
```

### P1 · Motion

Await `createPhysicsWorld` once before entering a synchronous update loop. Defaults are 2D, 60 ticks per second and gravity of −9.81 along Y. Supply 2 or 3 components per vector. Positions refer to body centres. Box sizes use full extents. Units are metres, seconds and kilograms. A 2D rotation is in radians. A 3D rotation is an [x, y, z, w] quaternion. Use a positive integer tick rate up to 240.

Dynamic bodies respond to gravity and impacts. Fixed bodies stay put. Kinematic bodies use the velocity set by the app. A dynamic body's `applyForce` calls add up for the next tick and then clear. `applyImpulse` changes momentum immediately and accepts an optional world-space point for spin. Read `position`, `rotation`, `velocity` and `sleeping` to render. Use `setGravity` to wake sleeping objects when the field changes.

### P2 · Contacts

Every box or ball has one collider. Friction defaults to 0.5. Restitution ranges from 0 to 1 and defaults to zero. Read `world.contacts` after each step for `{type, a, b}` transitions with type `start` or `end`. The next step replaces the list. Removing a body drops its contacts and joints. Retired handles cannot act on new bodies.

### P3 · Constraints

Use two bodies from the same world. Each optional anchor is an offset in the respective body's local coordinates. Both default to the centre. Joint partners ignore each other's collisions unless you set `collide:true`.

| Call | Effect |
| --- | --- |
| `world.hinge(a,b,{anchorA,anchorB})` | Revolves about the anchors. The optional 3D local axis defaults to [0,0,1] |
| `world.fixed(a,b,{anchorA,anchorB})` | Aligns both local frames at the anchors |
| `world.rope(a,b,{length:4})` | Allows slack up to a maximum distance of 4 m |
| `world.spring(a,b,{length:2,stiffness:40,damping:3})` | Pulls or pushes toward a rest length of 2 m |

Pass a handle to `removeJoint` or `removeBody` to retire it. Call `world.free()` in a finally block.

## Share one Lab in a host

The standalone app owns a private room. For a local multiplayer room, use the [Lab model](../examples/physics-lab/lab.js) and [view](../examples/physics-lab/app.js) from this checkout. Create one room with `await createLab()` and call `runApp(session, ui => playLab(ui, room, {graphics:mode}))` for each participant. Use that session's actual granted mode or omit it for cells. Each participant owns a separate display, chute and help state. All can change gravity, switch bays, pause and reset. The first attached view supplies the clock. When it leaves the next attached view takes over. With no participants the room stops. Free the room after all callers leave.

This example supports up to 48 displayed parts per bay and rejects overlapping spawns. It shares live state inside one process. Network synchronization, rollback and projectile CCD are outside P1–P3. As with any fixed-step simulation, choose a tick rate and speeds suitable for the smallest collider.

## Reproduce the checks

Run `npm run check:physics` for solver behavior, two callers, all four tiers, 2D and 3D trajectory comparisons, headless Kitty and Sixel output and a packed TypeScript consumer. The protocol checks inspect in-memory terminal output. They cannot verify a particular physical display.
