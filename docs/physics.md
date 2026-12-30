# TAF Physics and Physics Lab

This experimental 1.7 module pairs TAF's [fixed-step loop](fixed-step.md) with Rapier. A world has no display, clock, session or network dependency. Its host advances it once per simulation tick. A frame may be skipped without skipping a collision.

## Try the Lab

From a checkout of `experimental/1.7-taf-physics` with Node 24 or 26, run `npm ci --ignore-scripts` and `npm run physics`. For a local web cell preview use `npm run physics:web`. Every session starts in ANSI 16. Press **M** for the [Breach course](#breach-course), **A** to drive Rally or **Y** for the [Foundry](#foundry). Try dropping a crate on the right end of the beam, then pausing just before impact and stepping through it. Kick the hanging weight into the tower or aim underneath the stack and blast it apart.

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
| Y | Switch between the sandbox and the Foundry |
| V | Replay this bay or return live |
| I, [ and ], J | Inspect, select and push a body |
| D | Switch bays. The inactive world keeps its state and stops ticking |
| P, N | Pause or resume, or advance one tick while paused |
| R | Rebuild the active bay |
| T | Cycle supported display tiers |
| H, Q | Toggle help or exit |

For a local terminal with graphics support, run `npm run physics -- --detect` to negotiate. With known support you can grant `--graphics kitty` or `--graphics sixel --cell 8x16` explicitly, substituting the real cell dimensions. Use T to reach pixels. The normal web preview offers the three cell tiers. ANSI 16, indexed 256 and truecolor use native TAF-3D cell materials and a text HUD. Only the granted graphics path creates an RGB565 frame. H restores text controls. Plain mode reports a text summary. The minimum interactive grid is 40×14.

## Foundry

Press **Y**, then **Space** to release the crash dummy. Send loads between the rotors through the green gate. Each ball, crate or dummy torso scores once on entry. The gate flashes, then the mill clears that load after 36 ticks. Arms and legs can cross without scoring.

| Key | Foundry action |
| --- | --- |
| Left, Right | Aim the shared crane. A cyan marker shows its target on the rail |
| Space, Enter or S | Snap the clamp with a downward impulse, or reload a dummy if the clamp is open |
| Up, Down | Choose rubber, wood, ice, steel or stone for the next drop |
| B, C | Drop a ball or crate when the clamp is open and the chute is clear |
| G | Reverse both paddle motors |
| R | Reset the machine, cargo and score |

The scanner measures metres down to the nearest solid under the crane. Its dashed green beam ends at the ray hit. An overlap test prevents a new load from spawning inside existing cargo. Two convex ramps feed a sensor below the compound paddles. Select a rotor in the inspector to see its motor target. Pause, release a dummy and advance one tick to see the clamp break. **D** switches between the flat and deep versions, each with its own machine and score.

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

Await `createPhysicsWorld` once before entering a synchronous update loop. Defaults are 2D, 60 ticks per second and gravity of −9.81 along Y. Supply 2 or 3 components per vector. Positions locate the body's local origin, which is the centre for a box, ball or capsule. Box sizes use full extents. Units are metres, seconds and kilograms. A 2D rotation is in radians. A 3D rotation is an [x, y, z, w] quaternion. Use a positive integer tick rate up to 240.

Dynamic bodies respond to gravity and impacts. Fixed bodies stay put. Kinematic bodies use the velocity set by the app. A dynamic body's `applyForce` calls add up for the next tick and then clear. `applyImpulse` changes momentum immediately and accepts an optional world-space point for spin. Read `position`, `rotation`, `velocity` and `sleeping` to render. Use `setGravity` to wake sleeping objects when the field changes.

### P2 · Contacts

Read `world.contacts` after each step for physical contact transitions `{type, a, b}`. The first contact between two bodies emits `start` and the last separation emits `end`, even when several compound parts touch. Sensor transitions appear in `world.triggers`. The next step replaces both lists. Removing a body drops its transitions and joints. Retired handles cannot act on new bodies.

### P3 · Constraints

Use two bodies from the same world. Each optional anchor is an offset in the respective body's local coordinates. Both default to the centre. Joint partners ignore each other's collisions unless you set `collide:true`.

| Call | Effect |
| --- | --- |
| `world.hinge(a,b,{anchorA,anchorB})` | Revolves about the anchors. The optional 3D local axis defaults to [0,0,1] |
| `world.slider(a,b,{axis:[1,0]})` | Allows translation along the local X axis in 2D. Supply a nonzero three-component axis in 3D |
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

The second argument to `move` requests a jump while grounded. The climb limit is in radians. A step height of zero disables automatic stepping. The controller checks headroom, slides against walls and follows translating kinematic supports. It ignores sensors and honours the character's `layer` and `mask` for movement and support. Read `hero.body.position` to draw it and call `world.removeBody(hero.body)` when it leaves.

### P5 · Projectiles and explosions

Use `ccd:true` on a dynamic body to enable continuous collision detection. A projectile is a CCD ball with automatic retirement after its first impact or its lifetime in seconds. The defaults are 0.1 m radius, 0.1 kg, five seconds and normal gravity. There are four CCD substeps per tick at most. Test velocities against the smallest colliders in your own game. The solver limits extreme speeds.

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

`projectile` and `explode` each accept their own `layer` and `mask`. Both use the mutual collision test from P10. A shot passes through sensors, and blasts leave sensors unaffected.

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

One host owns the simulation. Call `world.snapshot()` to get an immutable, JSON-safe view with a world ID, revision, tick and tick rate, gravity, bodies, joints, contacts, triggers, breaks and impacts. The ID of a body is unique within its world, even after removal. The effective mass of fixed and kinematic bodies is encoded as `null`. A new capture gets a new revision even when paused.

Frames retain local shape data, material coefficients and combine rules, collision filters, sensor flags, joint limits, motor targets and break thresholds. Trigger records use numeric `sensor` and `other` IDs. Broken joints leave the joint list and appear as `{type,a,b,speed}` with numeric endpoint IDs. Deltas carry changes to these lists, including empty lists when events clear. These events describe the captured tick. If your viewer samples less often, keep persistent effects such as scores in application metadata.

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

A box chassis drives along local +X. Two wheel rays in 2D or four in 3D follow chassis pitch and roll. Wheel probes ignore sensors, respect the chassis `layer` and `mask` and can land on any part of a compound road. Each spring responds to compression and relative velocity at its contact point. Tyre forces are limited by normal load and grip, with an equal and opposite impulse on a dynamic support. The wheels are ground probes, so the chassis handles solid obstacles. A vehicle can overturn or leave the road.

Call `drive` every tick. Throttle and 3D steering range from −1 to 1 and brake from 0 to 1. Speed is signed in m/s. The defaults are a 900 kg chassis, 0.46 m tyre radius, 0.65 m travel, grip 1.25, acceleration 9 m/s² and drive taper at 23 m/s. The Lab uses 8 m/s² and 16 m/s. Per-wheel stiffness defaults to 60 times the supported mass in N/m. Damping defaults to 1.35 times the square root of stiffness times that mass in N·s/m. Tune these at the intended fixed tick rate. The Lab uses 60 Hz.

### P10 · Spatial queries, layers and sensors

Use `layer` to assign a body to one or more of 16 layers and `mask` to choose the layers it accepts. Both are integer bitsets. Membership ranges from 1 to 65535 and defaults to 1. A mask ranges from 0 to 65535 and defaults to all layers. A pair passes the physical filter when both `a.layer & b.mask` and `b.layer & a.mask` are nonzero. A mask of zero leaves a body available to queries while disabling physical contacts and triggers.

Set `sensor:true` to detect crossings without pushing either body. After each step, read `world.triggers` for `{type,sensor,other}` records with type `enter` or `exit`. Each sensor in a sensor pair gets its own record. A fixed sensor can detect a dynamic or kinematic visitor. Two fixed bodies produce no transitions. Removing a visitor clears its records without synthesizing an exit.

These examples use a fresh 2D world from `createPhysicsWorld` for each section. The host owns its lifetime as in the app example.

```js
const gate = world.box({type:'fixed', position:[1,0], size:[1,4],
  sensor:true, layer:1, mask:2});
const ball = world.ball({position:[1,0], radius:0.25, layer:2, mask:1 | 4});
world.box({type:'fixed', position:[5,0], size:[1,4], layer:4});

const path = {origin:ball.position, direction:[1,0], maxDistance:8, exclude:ball};
const sight = world.raycast(path);                            // 3.5 m
const sweep = world.castBall({...path, radius:ball.radius});   // 3.25 m
const nearby = world.overlapBall({position:ball.position, radius:1, mask:2});
const gates = world.overlapBox({position:[1,0], size:[2,2], mask:1, includeSensors:true});
world.step();
const entered = world.triggers.some(e => e.type === 'enter' && e.sensor === gate && e.other === ball);
```

Queries see new and replaced colliders immediately and never advance the clock. Each accepts an optional `exclude` body from this world, `includeSensors` (default false) and `mask` (default all layers). The query mask selects body membership independently of the body's own mask.

| Call | Result |
| --- | --- |
| `raycast({origin,direction,maxDistance})` | Nearest solid ray hit or `null` |
| `castBall({origin,direction,maxDistance,radius})` | Nearest hit as a ball of positive radius travels along the ray, or `null` |
| `overlapBall({position,radius})` | Bodies intersecting a circle or sphere |
| `overlapBox({position,size})` | Bodies intersecting an axis-aligned box with full extents `size` |

Casts normalize a nonzero direction and require a positive maximum distance. Each hit contains `body`, `distance`, `point` and `normal`. Distance measures travel of the ray origin or ball centre in metres. An initial overlap reports zero. A surface hit supplies a world-space contact point and normal. Equal distances favour the lowest body ID. Overlaps return each matching body once in ascending ID order.

### P11 · Shapes and surface materials

Build a rounded post with `capsule`, a ramp from local points with `convex`, or one rigid body from several shapes with `compound`.

```js
const post = world.capsule({type:'fixed', position:[5,1], radius:0.2, halfHeight:0.8,
  material:'steel'});
const ramp = world.convex({type:'fixed', points:[[-4,0],[0,0],[0,1]], material:'ice'});
const mallet = world.compound({position:[1,4], mass:3, material:'rubber',
  friction:0.7, frictionCombine:'min', restitutionCombine:'max',
  parts:[
    {shape:'capsule', radius:0.08, halfHeight:0.6},
    {shape:'box', size:[0.8,0.25], position:[0,0.75], rotation:0.1}
  ]});
```

A capsule runs along local Y. Its full height is `2 * (halfHeight + radius)`. Both values must be positive. A convex hull accepts up to 256 unordered local points. Provide at least three non-collinear points in 2D or four non-coplanar points in 3D. The hull fills indentations. For concave objects use a compound with 1 to 32 box, ball, capsule or convex parts. Each part's optional position and rotation are relative to the body. Parts share one material, collision filter, sensor flag and body ID. Each receives an equal share of the mass.

| Material | Friction | Restitution |
| --- | ---: | ---: |
| `default` | 0.5 | 0 |
| `ice` | 0.02 | 0.05 |
| `rubber` | 1 | 0.9 |
| `wood` | 0.55 | 0.25 |
| `steel` | 0.3 | 0.1 |
| `stone` | 0.9 | 0.05 |

These are gameplay presets. Override either coefficient directly on the body. Friction accepts nonnegative values and restitution ranges from 0 to 1. Rapier combines each pair of touching surfaces separately for friction and restitution. Both `frictionCombine` and `restitutionCombine` default to `average`. If the surfaces request different rules for one coefficient, priority increases from `average` through `min` and `multiply` to `max`.

### P12 · Motors, breakable joints and ragdolls

Add a motor or an increasing `limits:[min,max]` pair to a hinge or slider. Hinges use radians and sliders use metres. A slider normalizes its required local axis. Choose exactly one motor target, either `velocity` per second or `position`. Position drives use positive stiffness (default 100). Both modes use positive damping (default 20) and `maxForce` (default 1000), a torque cap for hinges or force cap for sliders. Calling `setMotor` wakes both bodies. Pass `null` to disengage the drive.

```js
const base = world.box({type:'fixed', size:[0.5,0.5]});
const cart = world.box({size:[1,0.4], mass:1});
const rail = world.slider(base, cart, {
  axis:[1,0], limits:[-2,2], motor:{velocity:1, maxForce:40}, breakSpeed:4
});
const blade = world.box({position:[0,3], size:[2,0.2]});
const arm = world.hinge(base, blade, {anchorA:[0,3], limits:[-1,1],
  motor:{position:0.6, stiffness:80, damping:12}});
world.step();
arm.setMotor(null);
rail.setMotor({position:0});
cart.applyImpulse([0,6]);
world.step();
const broken = world.breaks.find(event => event.joint === rail);
```

Any joint accepts a positive `breakSpeed` in m/s. The world samples relative speed at the attachments before and after solving, including motion from rotation. At or above the threshold the joint detaches. Read `world.breaks` for this tick's `{joint,speed}` records. A slider ignores travel along the rail. Springs use radial speed. Ropes count outward motion only when taut or projected to reach full length within the tick. Tune thresholds against the speeds in your game.

```js
import {createRagdoll} from '@lowtolerance/taf/physics';

const dummy = createRagdoll(world, {position:[0,4], scale:0.6, mass:10, breakSpeed:8});
dummy.parts.leftForearm.applyImpulse([1,0]);
world.step();
dummy.free();
```

The dummy starts upright in the XY plane with its torso centred at `position`. Scale defaults to 1 and total mass to 10 kg. Optional `layer` and `mask` apply to all ten bodies. Nine limited hinges connect the torso, head and paired arms and legs. Use `parts` for named handles. The `bodies` and `joints` arrays retain the initial handles after a break. Calling `free()` removes all remaining parts, including detached limbs, and is safe to repeat.

## Share one Lab in a host

The standalone app owns a private room. For a local multiplayer room, use the [Lab model](../examples/physics-lab/lab.js) and [view](../examples/physics-lab/app.js) from this checkout. Create one room with `await createLab()` and call `runApp(session, ui => playLab(ui, room, {graphics:mode}))` for each participant. Use that session's actual granted mode or omit it for cells. Each participant owns a separate display, sandbox chute and help state. The Foundry has one shared crane. All can change gravity, switch bays, pause and reset. The first attached view supplies the clock. When it leaves the next attached view takes over. With no participants the room stops. Free the room after all callers leave.

The original sandbox supports up to 48 displayed parts per bay and rejects overlapping spawns. It shares live state inside one process. Use the P7 state stream to serve remote viewers. As with any fixed-step simulation, choose a tick rate and speeds suitable for the smallest collider.

## Taut

[Taut](../examples/taut/app.js) is a guitar in DADGAD with no oscillators. Each string is a row of rigid balls, and every `world.step()` is one audio sample at 11,025 Hz. Slow the shared clock by up to 256 times and the note becomes motion you can watch. Hang a weight from a string, set a marble on it or slide a steel bar under it. The change you hear comes from the collisions.

Run `npm run taut` for a silent terminal version, or write a page with sound with `npm run taut:page -- taut.html`. Press Space to move between motion and sound, and H for the keys.

Notes are computed ahead in up to three workers, or in spare time where workers are unavailable. Tension is applied with `applyImpulse` once per tick. At this rate `spring` joints and `applyForce` gained energy in our trials, probably because the force is spread over the solver's substeps. Keep the wave from crossing more than one body per tick or the string becomes unstable.

## Reproduce the checks

Run `npm run check:physics` for solver behavior, Foundry scoring and crane controls, full Breach and Rally crossings, two loopback viewers, dropped packets, replay, Studio integration, tyre load and braking, thin-wall impacts, edits across four voxel chunks, two callers, all four tiers, 2D and 3D trajectory comparisons, headless Kitty and Sixel output and a packed TypeScript consumer. The protocol checks inspect in-memory terminal output. They cannot verify a particular physical display.
