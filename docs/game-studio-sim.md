# Inspect a Skyglass flight

A [Game Studio project](game-studio-project.md) describes one scene.
Create one simulation per independent run. Render its current frame as
often as needed in any display tier. Only the host advances the flight.

```js
import {createEditor,createSimulation} from '@lowtolerance/taf/game/studio'

const editor = createEditor()
const sim = createSimulation(editor.project)
const launch = sim.step({x:1})
const parked = sim.step()
sim.rewind()
console.log(sim.frame.tick, launch.tick) // 1 1
sim.replay()
console.log(sim.frame.tick, parked.tick) // 2 2

editor.edit(p => { p.entities[0].shape = 'circle' })
sim.reload(editor.project)
console.log(sim.frame.tick, sim.canRewind) // 2 false
```

## Step and rewind

Each step advances 1/12 second. A location of (0, 0) is the center of
the top left tile. X increases rightward and Y downward. Input axes each
range from −1 to 1. The motor limits diagonal thrust to the actor's speed.
Omitting an axis releases it. Body velocities are resolved displacements
in tiles per second. The frame also gives the current sprite index.

The last 180 steps can be rewound, including their AI decisions, effects
and undelivered commands. Pass a positive integer to `rewind(n)` to undo
several at once. Going past the oldest saved step returns false and
leaves the timeline alone. `replay()` re-simulates one saved input and
returns false when there are no more. Calling `step()` after rewinding
branches the timeline. `reset()` starts at tick zero in the current project.

## Inspect collisions and decisions

The browser-safe solver sweeps each box or circle against the solid
tiles and map edges along X, then Y. For circles, the cross-section
narrows near a corner. A blocked actor can slide along the other axis.
The pilot and warden also test their relative motion during both sweeps.
Contact sends the pilot to its spawn with 18 protected ticks. Collected
shards stay collected. The wing can pass through other ships.

The navigation overlay exposes two linked triangles per clear tile in
`frame.triangles`, plus the tile centers in `frame.mesh`. The warden
routes across shared edges using [navigation meshes](game-navigation.md).
The displayed path passes through the centers of the traversed cells
to keep the widest hull clear of walls. Disconnected destinations
make the corresponding action fail. A patrol stays in the connected
region around the warden's spawn.

The [behavior tree](game-behavior.md) runs the edited children in order.
The selector tries the highest priority available action each tick.
A sequence stops at a failed condition, resumes a running action and
advances to the next child after 12 action ticks. Check `activeNode`
for the running child's zero-based index. A value of −1 means no action
is running.

| Child | Effect |
| --- | --- |
| near | Succeeds inside the detection radius. Use as a sequence guard. |
| seek | Follows the pilot if in range and reachable. |
| patrol | Alternates between reachable points near the warden's spawn. |
| idle | Holds position. |

## Simulate a second player

With the wing enabled, supply `wingX` or `wingY` on each step to control
it directly. Send zero to stop. Omitting both sends a follow command
toward an open formation position next to the pilot. The wing can
collect shards for the team. Only the pilot opens the gate.

The simulated link sends one command per tick. A lag of three delivers
a command sent on tick 1 at tick 4. A deterministic loss pattern drops
the configured percentage over every 100 sends. When no command arrives
the wing holds still. Compare `sent` with the sum of `queued`, `delivered`
and `dropped` in `frame.network`. This local input simulation opens no
sockets. See [multiplayer](game-multiplayer.md) for server sessions.

## Inspect effects and reload

Engine, pickup and impact events emit particles and spatial sound cues.
Each cue contains the bus, stereo pan, caption and linear gain after the
master and source levels and distance attenuation. The host decides
whether to play them. A muted bus still records the event at zero gain.
Each particle carries color, position, per-tick velocity and remaining
life in ticks.

`reload()` validates the complete document before committing changes.
A changed project starts new rewind history at the same tick. A moved
spawn or a collider that no longer fits moves that actor to its authored
spawn. Unchanged shard tiles retain their collected state. Changing the
link resets the simulated queue and counters. Changing the behavior tree
resets its progress. Invalid reloads leave the flight and history intact.

## Reproduce a complete flight

From a fresh unedited scene, wait ten ticks to let the warden move.
Then use the following inputs. Each letter holds one direction for
three ticks. Collect all three shards and arrive on tick 66. The
simulation holds the winning frame until reset, rewind or a relevant edit.

```js
import {createSimulation,starterProject} from '@lowtolerance/taf/game/studio'

const flight = createSimulation(starterProject())
const directions = {r:{x:1}, u:{y:-1}, d:{y:1}}
for (let tick=0; tick<10; tick++) flight.step()
for (const key of 'rrrrrruurrrrdddrrru') {
  for (let tick=0; tick<3; tick++) flight.step(directions[key])
}
console.log(flight.frame.tick, flight.frame.score, flight.frame.won) // 66 3 true
```
