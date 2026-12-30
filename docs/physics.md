# TAF Physics and Physics Lab

This experimental 1.7 module pairs TAF's [fixed-step loop](fixed-step.md) with Rapier. A world has no display, clock, session or network dependency. Its host advances it once per simulation tick. A frame may be skipped without skipping a collision.

## Try the Lab

From a checkout of `experimental/1.7-taf-physics` with Node 24 or 26, run `npm ci --ignore-scripts` and `npm run physics`. For a local web cell preview use `npm run physics:web`. Every session starts in ANSI 16. Press **M** for the [Breach course](#breach-course) or **A** to drive Rally. Try dropping a crate on the right end of the beam, then pausing just before impact and stepping through it. Kick the hanging weight into the tower or aim underneath the stack and blast it apart.

| Key | Action |
| --- | --- |
| Left, Right | Move your yellow drop chute |
| W, S | Move it in depth in 3D |
| B, C | Drop a bouncy ball or a crate |
| Space | Apply an outward impulse from the floor below the chute |
| K | Kick the weight on the rope |
| G | Cycle gravity through −12, −2, 0 and +5 m/s² |
| M | Switch between the sandbox and Breach |
| A | Switch between the sandbox and Rally |
| V | Replay this bay or return live |
| I, [ and ], J | Inspect, select and push a body |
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

## Breach course

Press **M** to change from the sandbox to Breach. Walk up the three steps and ramp, stop at the landing and press **F** to shoot through the orange wall. Board the magenta platform when it reaches the landing. Let it carry you through the gap, then walk through the opening to the green gate. If you fall below the platform, a second shot near floor level opens a lower route.

| Key | Breach action |
| --- | --- |
| Left, Right | Walk and face that direction. Each tap supplies 12 ticks of movement |
| Up, Down | Aim one notch higher or lower |
| W, S | Move along Z in 3D |
| Space | Jump from a supported surface |
| F, Enter | Launch a charge |
| M | Switch between Breach and the sandbox |
| D, P, N, R, T, H, Q | Keep their sandbox functions |

Each player has a separate runner and aim. The small yellow marker follows your runner. Players join at open spawn points, or wait for a free spot. The room shares terrain, the ferry and physics. Firing is limited to one charge per runner every 12 ticks, with up to 12 active charges and 20 temporary debris bodies in a course. R rebuilds the current course, including all its runners. D and M preserve inactive bays.

### P4 · Characters

Use an upright, velocity-controlled box with a centre position in metres. The default size is 0.6 by 1.8 metres with depth 0.6 in 3D. The controller owns velocity, applies Y gravity and accepts horizontal intent for one tick at a time. Y input is ignored. Horizontal magnitude is limited to one. The last move submitted before a step wins. No input stops walking and keeps gravity active.

```js
const hero = world.character({
  position: [0, 1, 0], speed: 4, jumpSpeed: 6,
  stepHeight: 0.35, maxSlope: Math.PI / 4
});
const lift = world.box({
  type: 'kinematic', size: [4, 1, 4], position: [0, -0.5, 0]
});
lift.setVelocity([1, 0, 0]);
hero.move([1, 0, 0], false);
world.step();
const riding = hero.grounded && hero.support === lift;
```

The second argument to `move` requests a jump while grounded. The climb limit is in radians. A step height of zero disables automatic stepping. The controller checks headroom, slides against walls and follows translating kinematic supports. Read `hero.body.position` to draw it and call `world.removeBody(hero.body)` when it leaves.

### P5 · Projectiles and explosions

Use `ccd:true` on a normal ball or box to enable continuous collision detection. A projectile is a CCD ball with automatic retirement after its first impact or its lifetime in seconds. The defaults are 0.1 m radius, 0.1 kg, five seconds and normal gravity. There are four CCD substeps per tick at most. Test velocities against the smallest colliders in your own game. The solver limits extreme speeds.

```js
const shot = world.projectile({
  position: [1, 2, 0], velocity: [32, 0, 0], gravityScale: 0, lifetime: 1.25
});
world.step();
for (const hit of world.impacts) {
  if (hit.projectile === shot) {
    world.explode({position: hit.position, radius: 4, impulse: 10});
  }
}
```

Read impacts after every step. A record contains the projectile identity, the target identity and a saved, estimated world-space contact point. The shot is retired before the app reads the record. Its live position is no longer available. A target may itself be a retired projectile. Expired shots have no impact. Explosion strength decreases linearly with distance from the blast to each dynamic body's centre. It is zero at the boundary. A body at the epicentre is pushed upward. Static geometry does not shield the impulse. Terrain destruction is an explicit gameplay decision.

### P6 · Destructible terrain

The optional `@lowtolerance/taf/voxel/world` entry contains the unmodified [V4–V6 generator](https://github.com/lowtolerance/TAF/blob/fe1d316254f54fee8af561bb83ace00ab6a2d0ac/src/voxel/world.js). You can also pass an existing TAF-Voxel world or any source with the same integer-coordinate `get(x,y,z)` and boolean `set(x,y,z,id)` interface. Use one editable source per shared room.

```js
import {createPhysicsWorld, createVoxelTerrain} from '@lowtolerance/taf/physics';
import {createWorld} from '@lowtolerance/taf/voxel/world';

const world = await createPhysicsWorld({dimensions:3});
try {
  const source = createWorld(1701);
  const terrain = createVoxelTerrain(world, {source, min:[-8,0,-8], size:[16,48,16]});
  const removed = terrain.destroy([0.5,11.5,0.5], 1.8);
  // Restore a block through the adapter. Other edits can stay in the source.
  if (removed.length) terrain.set(removed[0].position, removed[0].id);
  terrain.free();
} finally { world.free(); }
```

Each integer grid coordinate denotes the minimum corner of a one-metre cell. The 2D adapter reads the XY slice at Z zero. Air is 0 and bedrock is 1. Edits respect source refusals and cannot remove bedrock. A window can cover up to 16,384 cells. Adjacent solids along X share a collider, so use the individual `terrain.cells` positions and IDs for artwork. A blast removes editable cells with centres in the radius and returns their former positions and IDs. Updates through `set` and `destroy` refresh colliders. Call `terrain.sync()` after other source edits. Read a fresh cells snapshot after each change. Freeing the adapter removes only the window's colliders.

### P7 · Multiplayer state and replay

One host owns the simulation. Call `world.snapshot()` to get an immutable, JSON-safe view with a world ID, revision, tick and tick rate, gravity, bodies, joints, contact transitions and impacts. The ID of a body is unique within its world, even after removal. The effective mass of fixed and kinematic bodies is encoded as `null`. A new capture gets a new revision even when paused.

```js
import {createPhysicsStream, createPhysicsReplica} from '@lowtolerance/taf/physics';

const stream = createPhysicsStream({capacity:240});
const client = createPhysicsReplica();
function publish(world, score) {
  stream.push(world.snapshot(), {score});
  const packet = stream.packet(client.sequence);
  if (packet) {
    // Stand-in for the game's transport. Each viewer acknowledges independently.
    const received = JSON.parse(JSON.stringify(packet));
    if (!client.receive(received)) return false;
  }
  return client.current;
}
```

A stream retains 240 captures by default, configurable from 1 to 4096. `frames()` returns the retained frames oldest first. Send `packet()` to a new viewer. Next time pass its last **accepted** sequence. The stream sends changed bodies and removals relative to that frame. It sends a full frame if the baseline has expired or the world changes. An up-to-date sequence yields `null`. Metadata is application-defined JSON sent in full. Use small records. A viewer rejects a stale sequence, a mismatched stream or an invalid delta and preserves its last good view. Request a full frame to recover. Create a new replica when changing authorities.

Use `readPhysicsSnapshot`, `diffPhysicsSnapshots` and `applyPhysicsDelta` directly for custom transports. The host provides the authenticated channel, limits packet sizes and validates its own metadata. Snapshots support rendering and inspection. Restoring solver internals, resimulating a prediction and rolling back gameplay are outside this API.

In the Lab each `room.join()` returns an independent seat. Bind its `submit(sequence,key)` method to that connection, starting at 1. A gap, duplicate, disconnected seat or room-control command returns false. Resend the first missing action. `room.packet(lastAccepted)` publishes a shared frame, including each seat's accepted input number in `meta.players`. Use the [Lab viewer](../examples/physics-lab/replay.js) to call `labView(replica.current,{id:seat.id})` and pass the resulting room and player to `createDisplay()`. Trusted local controls use `player.input()`. Every seat calls `update()` and the first connected seat supplies the clock.

Press **V** to review your current bay at any tier. The Lab normally samples 20 times a second, giving about 12 seconds of history. Single steps, viewer requests and changes of bay can shorten that span. Left and Right seek by five samples. **P** plays or holds, **N** advances a sample, and **V** rejoins the live view. A frozen replay includes the other drivers, shots, remaining wall, wheel positions and contact data. Live play continues unless the room was paused. Inspection is read-only during playback.

### P8 · Physics inspector

In the Lab, **I** highlights a body. Select with **[** and **]**, push a dynamic body with **J**, pause with **P**, then use **N** for individual solver ticks. In [TAF Studio](studio.md#inspect-physics-lab), press **X** to open the bundled playground, **I** to send keys to the Lab and **F8** to return to Studio. **5** shows the physics readings. **L** opens a separate live simulation.

Cyan brackets mark the selection. The yellow arrow shows one quarter second of travel at current velocity. Purple circles mark joint ends. Plus and minus signs identify contacts starting and ending this tick. Wheel centres show a green equals sign on the road and an amber cross in the air. The inspector also describes the readings in plain text.

### P9 · Rally and suspension

Press **A** for the 82-metre course. Hold Right or tap repeatedly to accelerate. Left reverses, **S** brakes and Up or Down steers in 3D. **D** changes dimension. **R** resets the shared grid. **A** returns to the sandbox. Watch the compression reading in millimetres drop to zero in the air and rise on landing. Each driver has a separate car. There are six starting rows and three lanes in 3D. A caller waits if all pads are occupied.

```js
import {createPhysicsWorld} from '@lowtolerance/taf/physics';
const world = await createPhysicsWorld({dimensions:3});
try {
  world.box({type:'fixed',position:[0,-0.5,0],size:[100,1,12]});
  const car = world.vehicle({position:[0,1.4,0],mass:900});
  for (let tick=0; tick<180; tick++) {
    car.drive({throttle:tick<120 ? 1 : 0, brake:tick>=120 ? 1 : 0});
    world.step();
  }
  console.log(car.speed, car.wheels.map(w => w.compression));
  world.removeBody(car.body);
} finally { world.free(); }
```

A box chassis drives along local +X. Two wheel rays in 2D or four in 3D follow chassis pitch and roll. Each spring responds to compression and relative velocity at its contact point. Tyre forces are limited by normal load and grip, with an equal and opposite impulse on a dynamic support. The wheels are ground probes, so the chassis handles solid obstacles. A vehicle can overturn or leave the road.

Call `drive` every tick. Throttle and 3D steering range from −1 to 1 and brake from 0 to 1. Speed is signed in m/s. The defaults are a 900 kg chassis, 0.46 m tyre radius, 0.65 m travel, grip 1.25, acceleration 9 m/s² and drive taper at 23 m/s. The Lab uses 8 m/s² and 16 m/s. Per-wheel stiffness defaults to 60 times the supported mass in N/m. Damping defaults to 1.35 times the square root of stiffness times that mass in N·s/m. Tune these at the intended fixed tick rate. The Lab uses 60 Hz.

## Share one Lab in a host

The standalone app owns a private room. For a local multiplayer room, use the [Lab model](../examples/physics-lab/lab.js) and [view](../examples/physics-lab/app.js) from this checkout. Create one room with `await createLab()` and call `runApp(session, ui => playLab(ui, room, {graphics:mode}))` for each participant. Use that session's actual granted mode or omit it for cells. Each participant owns a separate display, chute and help state. All can change gravity, switch bays, pause and reset. The first attached view supplies the clock. When it leaves the next attached view takes over. With no participants the room stops. Free the room after all callers leave.

The original sandbox supports up to 48 displayed parts per bay and rejects overlapping spawns. It shares live state inside one process. Use the P7 state stream to serve remote viewers. As with any fixed-step simulation, choose a tick rate and speeds suitable for the smallest collider.

## Reproduce the checks

Run `npm run check:physics` for solver behavior, full Breach and Rally crossings, two loopback viewers, dropped packets, replay, Studio integration, tyre load and braking, thin-wall impacts, edits across four voxel chunks, two callers, all four tiers, 2D and 3D trajectory comparisons, headless Kitty and Sixel output and a packed TypeScript consumer. The protocol checks inspect in-memory terminal output. They cannot verify a particular physical display.
