# TAF Physics and Physics Lab

This experimental 1.7 module pairs TAF's [fixed-step loop](fixed-step.md) with Rapier. A world has no display, clock, session or network dependency. Its host advances it once per simulation tick. A frame may be skipped without skipping a collision.

## Try the Lab

From a checkout of `experimental/1.7-physics-p17-p22` with Node 24 or 26, run `npm ci --ignore-scripts` and `npm run physics`. For a local web cell preview use `npm run physics:web`. Every session starts in ANSI 16. Press **Z** for [Silkworks](#silkworks), **M** for the [Breach course](#breach-course), **A** to drive Rally, **Y** for the [Foundry](#foundry), **U** for [Undertow](#undertow) or **X** for [Skyline](#skyline). Try dropping a crate on the right end of the beam, then pausing just before impact and stepping through it. Kick the hanging weight into the tower or aim underneath the stack and blast it apart.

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
| U | Switch between the sandbox and Undertow |
| X | Switch between the sandbox and Skyline |
| Z | Switch between the sandbox and Silkworks |
| V | Replay this bay or return live |
| I, [ and ], J | Inspect, select and push a body |
| D | Switch bays. The inactive world keeps its state and stops ticking |
| P, N | Pause or resume, or advance one tick while paused |
| R | Rebuild the active bay |
| T | Cycle supported display tiers |
| H, Q | Toggle help or exit |

For a local terminal with graphics support, run `npm run physics -- --detect` to negotiate. With known support you can grant `--graphics kitty` or `--graphics sixel --cell 8x16` explicitly, substituting the real cell dimensions. Use T to reach pixels. The normal web preview offers the three cell tiers. ANSI 16, indexed 256 and truecolor use native TAF-3D cell materials and a text HUD. Only the granted graphics path creates an RGB565 frame. H restores text controls. Plain mode reports a text summary. The minimum interactive grid is 40×14.

## Silkworks

Press **Z** and send a gust through the flag with **Space**. Move the guide with **Left** or **Right** and press **C**. The loose section falls while the other stays attached. Switch to jelly or metal and launch each with **Space** to compare elastic recovery and permanent dents. **V** lets you scrub back across the cut without rewinding anyone else's live view.

| Key | Action |
| --- | --- |
| 1, 2, 3 or Up, Down | Choose flag, jelly or metal |
| Space, S or Enter | Send a gust or launch a solid |
| Left, Right and C | Position the guide and cut |
| D, R | Switch between 2D and 3D, or reset this specimen |

## Skyline

Press **X** to fly a 24 km city route. A white marker follows your red glider. Fly through yellow rings for points. A registered hit flashes green. Each district spans 6 km. The first ring is lined up for a hands-off glide. Tap **Space** for lift before the next roof. You can also launch from the street after hitting a wall.

| Key | Skyline action |
| --- | --- |
| Space, Enter or S | Climb |
| Left, Right | Set cruise speed to 9 or 22 m/s. Initial speed is 15 m/s |
| Up, Down | Steer toward the far or near lane in 3D |
| G | Restart the group at the next district entrance, cycling back to the start |
| R | Start over from zero |
| D, T | Change dimension or cycle available display tiers |
| I, V | Inspect your pilot or replay recorded blocks, even after eviction |

**Zones** counts active terrain regions. Wider displays also show total loads and evictions since the last restart. In a shared room the first 16 callers fly independently. Pilots collide with the city and pass through one another. Spectators follow the first pilot and take vacant seats in join order. A pilot’s district change or reset affects the whole room. Spectators cannot steer, reset the route or apply inspector impulses. On touchscreens choose **Skyline**, then tap **Action** to climb. Use **Type** for other keys such as **V**.

## Undertow

Press **U**, then **Space** to shoot the dam. Float cargo through the gap to the green dock beneath the lighthouse. Each buoy or soft crate counts once. The dam indicator counts failed bonds, including damage from impacts. Use the current and a gust to steer the floating cargo. The dashed trajectory helps you aim.

| Key | Undertow action |
| --- | --- |
| Up, Down | Raise or lower the launcher |
| Space, S, Enter or F | Fire a shot at the wall |
| Left, Right | Move the cargo chute |
| B, C | Drop a buoy or a deformable crate. Four loads can be in flight |
| G, W | Reverse the current and prevailing wind, or send a gust |
| E | Demonstrate a delayed correction |
| K, L | Save or load a checkpoint in this bay for the current session |
| D, R | Switch dimension or restart the active round |

Both players share the same launcher, dam, water and score. Each dimension has its own 60-second round, capped at 1,024 commands. **R** starts a fresh round. **P** resumes a paused one. The waterline is level. Forces vary with immersion, while the decorative ripples and sun are rendered independently. The soft crates use four linked spheres in 2D and eight in 3D. The open spaces between them remain permeable.

**E** runs a controlled mismatch on the local host. The predicted command reverses the current. After 18 ticks the host supplies a gust for that same input. While the live simulation advances, the corrected simulation replays at most six ticks per update. At the first matching tick it replaces the prediction. The rollback counter advances and remote viewers receive a fresh keyframe. **E** needs enough time left for both the delay and the catch-up. Only the host can start this demonstration. Networked apps can use [the timeline API](#p15--prediction-rollback-and-persistent-rounds) with their own transport.

### Resume after exiting

To keep a local round, start the native Lab with a new save filename. Press **U**, play and exit with **Q**. The first command writes a JSON log for the active dimension. The second loads that round paused and writes to another new file on exit.

```sh
npm run physics -- --save harbor.json
npm run physics -- --resume harbor.json --save next-round.json
```

Existing files are never overwritten. Logs contain confirmed inputs and the current tick. An outstanding prediction is omitted. **K** waits for the correction before allowing a checkpoint. Loading reconstructs the solver from the start of the round, so longer rounds take more time. For an embedded session, serialize `room.saveUndertow()` and restore with `await createLab({undertow: saved})`. The offline browser demo keeps its checkpoints in memory until the page closes.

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

Install the Rapier compatibility package for each dimension you use. The Lab needs both. These Apache-2.0 packages include WebAssembly. The TAF root export imports neither package.

| App | Import from | Install |
| --- | --- | --- |
| 2D | `@lowtolerance/taf/physics/2d` | `@dimforge/rapier2d-compat@0.21.0` |
| 3D | `@lowtolerance/taf/physics/3d` | `@dimforge/rapier3d-compat@0.21.0` |
| Switch between 2D and 3D | `@lowtolerance/taf/physics` | Both packages |

For a single dimension, use the same entry point for all your physics imports. Both `createPhysicsWorld()` and `createPhysicsFactory()` default to that dimension and reject the opposite one. `taf build --web` embeds just the chosen solver even if both packages are installed. The mixed entry still defaults to 2D. Existing apps using it can build with only one solver installed, and requesting a missing solver rejects the creation promise.

This example uses only 2D.

```sh
npm install --save-exact @dimforge/rapier2d-compat@0.21.0
```

```js
import {createElement as h, runView} from '@lowtolerance/taf';
import {createPhysicsWorld} from '@lowtolerance/taf/physics/2d';

export default async function drop(ui) {
  const world = await createPhysicsWorld({gravity:[0,-9.81]});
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

Dynamic bodies respond to gravity and impacts. Fixed bodies stay put. Kinematic bodies use the velocity set by the app. A dynamic body's `applyForce` calls add up for the next tick and then clear. `applyImpulse` changes momentum immediately and accepts an optional world-space point for spin. Read `position`, `rotation`, `velocity` and `sleeping` to render. Use `setGravity` to wake sleeping objects when the field changes. Dynamic bodies stay awake at 1 and 2 Hz because a single coarse step can consume the solver's sleep interval.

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

### P13 · Water, current and wind

Use `world.environment` to place an axis-aligned flow region. Supply its centre and full size in metres. The same calls work with three-component vectors in 3D. This example starts a 1 kg hull at rest halfway through the waterline, then sets a current.

```js
import {createPhysicsWorld} from '@lowtolerance/taf/physics';

const world = await createPhysicsWorld();
const water = world.environment({kind:'water', position:[0,-5], size:[20,10]});
const wind = world.environment({kind:'wind', position:[0,5], size:[20,10], flow:[-1,0]});
const hull = world.box({size:[2,1], mass:1});
const wet = water.sample(hull); // fraction 0.5, volume 1, center [0,-0.25]
water.setFlow([2,0]);
world.step();
wind.remove();
water.remove();
world.free();
```

Water pushes opposite gravity at the centre of displacement, so a tilted hull can roll. `buoyancy` sets displaced mass in kg per square metre in 2D or per cubic metre in 3D. Water defaults to 1. Wind requires zero. Set buoyancy to 1000 for water with a density of 1000 kg/m³ in 3D. Compare the hull mass with the mass of water displaced at full immersion to decide whether it sinks.

`flow` is a velocity in m/s and defaults to zero. `drag` sets the linear and angular damping rate per second, scaled by immersion. Water defaults to 3 and wind to 1. In overlapping regions the lifts add and the drag rates weight the target velocities. Only dynamic solids respond. A region's optional 16-bit `mask` selects body layers independently of collision masks. Regions create no colliders or trigger events.

`sample(body)` returns a frozen reading at the current pose. Empty samples, sensors and filtered bodies report zero displacement and the body origin. Boxes and convex parts use plane clipping. A circle or sphere crossing parallel boundaries uses a circular or spherical segment integral. Partial capsules and balls crossing multiple axes use a normalized polygonal approximation. Compound parts displace fluid separately, including any overlapping sections. Use disjoint parts for accurate displacement.

### P14 · Structural damage and soft bodies

Connect existing solids with breakable welds. Each pair must share a rest orientation and include at least one dynamic body. A structure owns its welds. Calling `free()` on it leaves the members in the world.

```js
import {createPhysicsWorld, createStructure, createSoftBody} from '@lowtolerance/taf/physics';

const world = await createPhysicsWorld();
const post = world.box({type:'fixed', size:[1,2]});
const beam = world.box({position:[2,0], size:[3,0.5]});
const bridge = createStructure(world, {
  bonds:[{a:post,b:beam}], strength:8, impactThreshold:1
});
const bag = createSoftBody(world, {position:[2,4], size:[1,1], mass:2});
bag.applyImpulse([0,-3]);
world.step();
bridge.damage(beam,8);
const pieces = bridge.groups(); // Two disconnected groups
bag.free();
bridge.free();
world.free();
```

Each bond starts with a `strength` budget of 10 N·s by default. For each dynamic endpoint the engine sums normal contact impulses in a tick and subtracts `impactThreshold` (default 1 N·s). Any excess reduces the health of every incident weld. Choose an allowance above the usual resting load. Individual bonds can override `strength` and the optional P12 `breakSpeed`. Read each bond's `health` and `broken` flag for cumulative damage. `damage(body,amount)` applies direct damage and returns the number of welds broken. `groups()` reports the remaining connected components, including isolated members.

A soft body divides its total mass among four corner balls in 2D or eight in 3D. Springs link every pair, including diagonals. Size includes the ball radii. The default radius is one fifth of the smallest side, with a maximum of one quarter. Stiffness defaults to 180 and damping to 5. Optional `breakSpeed` lets springs tear. The `nodes` and `springs` arrays keep the original handles. `center` and `applyImpulse` use all surviving nodes, including detached ones. The balls supply collision and water displacement. `free()` removes them and their attached joints.

### P15 · Prediction, rollback and persistent rounds

A P7 snapshot lets a viewer redraw the world. A timeline rebuilds a playable round from a versioned recipe and an authoritative input log. Await `createPhysicsFactory` once to load a solver and capture its world options. Each factory call synchronously creates an independent tick-zero world.

```js
import {createPhysicsFactory, createPhysicsTimeline} from '@lowtolerance/taf/physics';

const makeWorld = await createPhysicsFactory({dimensions:2, gravity:[0,0]});
const recipe = {
  id:'puck-v1',
  create() {
    const world = makeWorld();
    return {world,puck:world.ball({radius:0.25})};
  },
  validate(input) { return input === -1 || input === 1; },
  step({world,puck},commands) {
    for (const command of commands) puck.applyImpulse([command.input,0]);
    world.step();
  }
};
const round = createPhysicsTimeline(recipe);
const move = {tick:1, player:1, sequence:1, input:1};
round.predict(move);
round.advance();
round.confirm({...move,input:-1}); // Rebuild tick 1 with the corrected impulse
const saved = JSON.stringify(round.save());
round.free();
const resumed = createPhysicsTimeline({...recipe,saved:JSON.parse(saved)});
resumed.advance();
resumed.free();
```

The host assigns player IDs and authenticates senders. Use positive safe integers for player, sequence and tick. Each player uses a sequence number once per round. Commands at one tick run in player order, then sequence order. A prediction must target a future tick. Authority may `confirm` a command even without a prediction, or call `reject(player,sequence)` for a pending prediction. Settled IDs stay final. Check boolean return values for invalid inputs, duplicate messages or exhausted budgets. Inputs are copied, frozen JSON with a maximum depth of 16, 256 values and 4096 string units including object keys.

The synchronous `step` callback must advance the world exactly once. Keep it deterministic. Record external inputs as commands and keep network sends, file writes and other side effects outside replay. Version the recipe ID whenever game logic, solver settings, seed or initial conditions change. A correction to a simulated tick rebuilds from tick zero and retires the old world. Read `round.model` again after correction to get current handles. For time-sensitive play, call `prepare(corrected)` on a pending prediction and `catchUp(6)` each frame to replay up to six ticks. When caught up, `confirm(corrected)` can swap in the prepared model. Check `preparing` after other corrections. `cancelPreparation()` discards only the candidate.

`maxTicks` defaults to 1200 and is capped at 3600. `advance()` returns false at the limit. `maxCommands` defaults to 1024 and is capped at 4096, counting predictions, confirmations and rejections. Save the result of `save()` in host storage. It contains the recipe ID, dimensions, tick rate, current tick, confirmed commands including future inputs, and rejected IDs. Outstanding predictions are omitted. Supply the same recipe and compatible limits to resume. The default disposer frees the world. Supply `dispose(model)` when a model owns extra resources.

### P16 · Streaming terrain and multiplayer updates

`createPhysicsRegions` manages fixed box colliders, including sensors, around moving points of interest. Supply a synchronous chunk generator and the complete list of focus positions. In 2D only X changes the window. In 3D each window covers X and Z. The example streams a road under two players.

```js
import {createPhysicsWorld,createPhysicsRegions} from '@lowtolerance/taf/physics';

const world = await createPhysicsWorld({dimensions:2});
const road = createPhysicsRegions(world,{
  size:24, radius:1, maxRegions:6,
  generate(x) {
    return [{position:[24*x+12,-0.5],size:[24,1],friction:0.8}];
  }
});
const players = [0,3].map(x=>world.ball({position:[x,2],radius:0.5,velocity:[10,0]}));
for (let tick=0; tick<300; tick++) {
  road.update(players.map(body=>body.position));
  world.step();
}
console.log(road.stats);
road.free();
world.free();
```

Positions and sizes use absolute world metres. Chunk indices use floor division, so a point just left of zero is in chunk −1. At radius one a lone player loads three chunks in 2D or nine in 3D. Overlapping windows share colliders. Choose enough padding to cover the largest movement between updates, including teleports before stepping. Keep moving bodies under application ownership.

The source receives integer `(x,z)` coordinates with `z=0` in 2D. Return an array of box descriptions, or an empty array for vacant terrain. Keep generation free of side effects. Store durable edits in the source, then call `refresh(x,z)` to rebuild a loaded region. The new region replaces its old body handles. Other regions retain theirs. Use `update([])` to unload all terrain. Explicitly free the manager before freeing the world.

The default budget is 256 regions. One update accepts up to 4,096 focus vectors and a combined limit of 4,096 regions and 16,384 boxes. Coordinates including padding must fit within ±2²² chunks. Rejected input and generator failures preserve the previous window. The solver uses single precision, so choose units and world bounds appropriate for the desired contact accuracy. Streaming alone does not change the coordinate origin.

For viewers with the same last accepted sequence, `stream.packet(sequence)` reuses a frozen packet. Each successful push invalidates the cached keyframe and up to 16 delta baselines. A host may serialize each distinct packet once per capture and relay the bytes to matching recipients. Maintain each viewer's acknowledgement independently. Only acknowledge a packet after its replica accepts it.

### P17 · Deformable meshes

Use `createDeformable` from the mixed physics entry or the 2D or 3D entry. The original four- and eight-node `createSoftBody` API still works. A deformable belongs to a single world. A host calls `world.step()` once per fixed tick regardless of how many people are watching.

```js
import {createPhysicsWorld,createDeformable} from '@lowtolerance/taf/physics/3d';

const world = await createPhysicsWorld();
try {
  world.box({type:'fixed',position:[0,-.5,0],size:[16,1,8]});
  const banner = createDeformable(world,{
    kind:'flag',position:[0,5,0],size:[8,3,0],resolution:[12,5,1],mass:2
  });
  banner.applyImpulse([0,0,3]);
  for (let i=0;i<20;i++) world.step();
  const cut = banner.cut(0,0);
  console.log(cut, banner.groups().map(part=>part.length));
  const frame = world.snapshot();
  console.log(frame.deformables[0].links.length);
  banner.free();
} finally { world.free(); }
```

`resolution` sets one integer node count per world axis. Any rectangular grid of 2 through 1,024 nodes is supported. For a single layer use count 1 and span 0 on its unused axis. `position` is the centre and `size` measures the distance between the outermost node centres. The collision radius defaults to 24% of the shortest spacing, with a maximum of 50%. At large world coordinates, choose enough spacing for distinct single-precision positions.

The lattice connects immediate neighbours and shear diagonals. Its link count grows linearly with node count. Rapier handles collisions, queries, sensors, water, wind and impacts at the spherical nodes. Small objects can pass through openings between nodes. Rendered faces have no separate collision surface. Increase resolution to reduce the openings. The current builder accepts regular grids, with no imported triangle meshes.

`mass` is the total mass of free nodes. `mesh.applyImpulse(vector)` distributes a single impulse among them. Use `mesh.nodes[i].applyForce(vector)` for a local load. At each fixed tick the solver predicts motion, projects compliant constraints and applies the resulting velocity change before contact resolution. Gravity and applied forces enter this calculation once. Axial stiffness uses N/m, damping uses an exponential rate per second and `iterations` sets 1–24 passes (default 6). Tune these values for the scale and tick rate of the game.

### P18 · Fabric, nets and ropes

`pinned` overrides the fixed node list. Indices start at zero with X changing fastest, then Y and Z. Pass `[]` to release every pin at construction. At least one node must be mobile. Choose a larger grid or override the corner pins for a two-by-two net.

| Kind | Active axes | Default pins and behavior |
| --- | --- | --- |
| `mesh` | Any | Free lattice |
| `rope` | One | First node fixed |
| `cloth` | Two | Free sheet with bending resistance |
| `flag` | Two | Low edge of the first active axis fixed |
| `curtain` | Two | High edge of the second active axis fixed |
| `net` | Two | Four fixed corners and soft diagonal links |

For example, use `size:[6,0,4]` and `resolution:[13,1,9]` for a horizontal net. `bend` sets the stiffness of second-neighbour links relative to the axial stiffness. A tear removes any bending constraint supported by the broken link.

### P19 · Area and volume

`jelly`, `rubber` and `flesh` are gameplay presets. Each requires a full grid spanning every world axis. A rectangle splits into two triangles, a cuboid into six tetrahedra. Signed area or volume constraints resist local compression and inversion. Raise the bulk modulus with `bulk` for stronger preservation, or set it to zero to switch that constraint off. Preservation is approximate and depends on the step size, iterations, contacts and applied load. The presets have different stiffness, damping and bulk values. Rubber also uses a high-restitution contact material.

### P20 · Permanent dents

`kind:'metal'` uses steel contacts and plastic links. Elastic links return toward their rest length. Above `yieldStrain` in compression or tension, plastic links change their rest length toward the deformed length at the `creep` rate per second. Metal defaults to 0.035 yield and 24 per second. `plasticLimit` bounds the total change as a fraction of the original length (default 0.65). Any preset can opt into plasticity by supplying a positive yield threshold.

### P21 · Tearing, cuts and fragments

Give a mesh `tearStrain:0.25` to break links at 25% extension relative to their current rest lengths. Tearing is off by default. Strain is measured after contacts and tearing takes priority over plastic flow. For a deliberate split, `mesh.cut(0,x)` cuts across the current world X coordinate. Use axis 1 for Y or 2 for Z in 3D. Nodes exactly on the plane stay on the positive side. The return value counts severed links.

Cuts remove crossing links and their dependent cells immediately, even while paused. They use existing vertices and leave a gap at grid resolution. `mesh.groups()` returns the current connected components. Each group moves independently and retains its original node IDs, velocities and pins. Removing a node retires its incident constraints. `mesh.nodes` retains the original handles. Read `groups()` for live membership. `mesh.free()` removes all surviving fragments.

### P22 · Multiplayer and replay

A single host simulates the lattice. Read `world.deformables` for active meshes. In a snapshot, `deformables` contains mesh IDs, kinds, live node IDs, links as `[a,b,restLength]` and simplex cells. All references are world body IDs. Get positions from `snapshot.bodies`. An empty world omits the field. Pose-only deltas reuse the previous topology. A cut or permanent dent sends the updated topology, and an explicit empty list in a delta clears the last mesh.

Use the [P7 stream](#p7--multiplayer-state-and-replay) to replay immutable frames. Keep each viewer's last accepted sequence and recover from dropped messages with a delta from that sequence or a full frame. For rollback or a saved game, include mesh creation in the [P15 recipe](#p15--prediction-rollback-and-persistent-rounds) and apply inputs in deterministic order before each step. Record cuts, loads and material changes as commands. Restoring a display snapshot alone cannot restart the solver. Retain host-side packet limits and input authorization.

Run `npm run check:deformables` for the focused checks. Tests compare local and replica output in all four tiers, exercise dropped edits over loopback, reject malformed topology and replay corrected inputs. Use the lab to review visual quality separately.

## Share one Lab in a host

The standalone app owns a private room. For a local multiplayer room, use the [Lab model](../examples/physics-lab/lab.js) and [view](../examples/physics-lab/app.js) from this checkout. Create one room with `await createLab()` and call `runApp(session, ui => playLab(ui, room, {graphics:mode}))` for each participant. Use that session's actual granted mode or omit it for cells. Each participant owns a separate display, sandbox chute and help state. The Foundry has one shared crane. Callers can change gravity, switch bays, pause and reset. In Skyline only pilots can reset the course. The first attached view supplies the clock. When it leaves the next attached view takes over. With no participants the room stops. Free the room after all callers leave.

The original sandbox supports up to 48 displayed parts per bay and rejects overlapping spawns. It shares live state inside one process. Use the P7 state stream to serve remote viewers. As with any fixed-step simulation, choose a tick rate and speeds suitable for the smallest collider.

## Reproduce the checks

Run `npm run check:physics` for solver behavior, region transitions, Skyline scoring, Undertow delivery and recovery, Foundry scoring and crane controls, full Breach and Rally crossings, two loopback viewers, dropped packets, replay, Studio integration, tyre load and braking, thin-wall impacts, edits across four voxel chunks, two callers, all four tiers, 2D and 3D trajectory comparisons, headless Kitty and Sixel output and a packed TypeScript consumer. The protocol checks inspect in-memory terminal output. They cannot verify a particular physical display.


Run `npm run check:physics-package -- DIRECTORY` with a directory containing `playwright-core` to also run the packed web exports offline in Chromium. Set `TAF_CHROMIUM` to the browser executable if Chrome is outside its usual location. This check applies an impulse and verifies a body moves in each exported page.

Run `npm run bench:physics` for a bounded in-process P16 workload. It advances 16 pilots and 48 spectators for 360 ticks in each dimension, changes clock owners, jumps districts and delays selected packets. It checks live and replica frames at all four tiers, then flies a single pilot through every block of the 24 km route at accelerated test speed. The JSON output separates simulation, packet construction, decode and sampled render timings. Offered bytes count uncompressed JSON sent to all recipients before losses. The benchmark uses no sockets or real-time pacing.

### Paced TCP check

Run `node scripts/physics-loopback.mjs` with Node 24.6 or newer. It starts a temporary IPv4 loopback listener on an OS-assigned port in a worker. The worker owns the 60 Hz room. The other thread simulates 64 independent TCP clients, including 16 pilots submitting commands. Each dimension runs for 360 ticks with a 20 Hz publication target. A slow connection can have only one unacknowledged state. Intermediate samples are skipped until the next acknowledged baseline, and every replica must catch up to the final snapshot.

The first load of each solver steps a disposable contact scene before returning a fresh world at tick zero. The JSON lines report room initialization time, the first update and the worst tick index. They separate elapsed update cost (`tickMs`), CPU consumed on the host thread (`cpuMs`), lateness relative to the scheduled tick, sending and acknowledgement round trips. `overBudget` counts samples above 16.67 ms in each category. Acknowledgements include decoding by the synthetic clients. This check excludes display rendering, SSH, Telnet and Internet transit. Run on an idle host for timing comparisons.
