# Game AI • experimental 1.7

Run `npm run night-watch` in a terminal or `npm run night-watch:web` in
the development preview. [Night Watch](../examples/night-watch/app.js) is
a turn-based museum heist. Steal the key and reach the exit. Each move,
wait or whistle advances one tick, including an attempt to walk into a wall.

| ANSI 16 | Meaning |
|---|---|
| Teal mask, gold K, green E | Runner, key, exit |
| Blue steel, dark deck | Wall, open floor |
| `^`, `»`, `v`, `«` | Guard facing |
| Red hatching | Current sight cone, cropped by walls |
| `+` | Planned route when inspecting a guard |

Move with the arrows or WASD. Press X to whistle and draw a guard toward
your current location. Space waits one turn. I inspects the first guard,
then the second, then returns to the normal view. Inspection costs no
turns. T changes the display tier, R resets and Q quits. The text view fits 38 × 14 and includes a
plain description. The web pixel view uses red hatching for sight.

## From evidence to action

[The simulation](../examples/night-watch/simulation.js) registers ordered
systems on one [ECS world](game-world.md). This keeps every caller on the
same timeline, independent of the display.

1. Move the runner, pick up the key and emit the current turn's sound.
2. Check [sight and hearing](game-perception.md). Each guard has a five-cell,
   90-degree field of view. A whistle reaches eight cells and loses another
   two cells of range per wall crossing. Each guard remembers a location for
   six further ticks. A hidden runner can slip away from that location.
3. Apply [decision rules](game-behavior.md). Seeing the runner wins over a
   simultaneous whistle. A remembered location prompts a search. A guard
   reaching an empty target turns to scan, and resumes patrol after expiry.
4. Use [A*](game-navigation.md) to plan one step per guard. Submit all
   proposed steps together and commit the accepted positions. Patrolling
   guards move on alternate ticks. Chasing guards can move every tick.
5. Use the same visibility checks for the display and the guard. The
   inspector reads the route and last known evidence without moving an NPC.

JSON saves retain the guard's decision state, patrol waypoint, facing and
observations. Keep the compiled policies and map outside components. Recreate
them before restoring. Rebuild any derived spatial index or flow field when
the underlying world changes.

## Shared paths and queues

For many NPCs heading to the same cell, share a reverse flow field. Check
`flow.stale` after editing costs. For separate destinations, use a bounded
path search and handle a budget result explicitly.

```js
import {createNavGrid,resolveGridMoves} from '@lowtolerance/taf/game'

const grid = createNavGrid({width:10,height:4})
const flow = grid.flow({x:9,y:2})
const agents = [{id:1,x:1,y:2},{id:2,x:2,y:2}]
const moves = resolveGridMoves(agents.map(({id,x,y})=>{
  const from = {x,y}
  return {id,from,to:flow.next(from) ?? from}
}))
// Both advance. Agent 1 enters the cell that agent 2 vacates.
```

Submit every occupant of the grid, including stationary agents. Each
proposal has a unique positive safe integer ID and a distinct starting
cell. Supply one legal cardinal step or omit the destination to wait.
Check terrain first. Reservations handle occupancy. The highest priority
wins a contested cell, with lower ID breaking ties. A stationary agent
keeps its cell. Head-on swaps stop both agents, and stopped agents block
the queue behind them. Longer disjoint rotations can proceed. Each result
has the original ID, final x and y and a moved flag, in input order.
Rotate priorities in your system if an agent repeatedly loses a tie.

## Continuous movement

```js
import {steerCrowd} from '@lowtolerance/taf/game'

const agents = [
  {id:1,position:{x:0,y:0},velocity:{x:0,y:0},
   target:{x:8,y:2},targetVelocity:{x:0,y:1}},
  {id:2,position:{x:0,y:1},velocity:{x:0,y:0},target:{x:8,y:2}},
]
const proposed = steerCrowd(agents,{speed:1,acceleration:.2,lookAhead:2})
```

Use a fixed tick. The result supplies each ID, proposed position and
velocity. Retain the caller's targets separately. Agents seek a point or
flee it with `flee:true`. A target velocity projects the target forward by
`lookAhead` ticks. A spatial index supplies neighbors in stable order.
The update reads a single snapshot, so changing the iteration order does
not change an agent's motion.

| Option | Default | Effect |
|---|---:|---|
| speed | 1 | Maximum units per tick, including an initially faster agent |
| acceleration | 0.25 | Maximum velocity change before the final speed cap |
| arrival | 2 | Slow down within this radius, or use zero for constant speed |
| lookAhead | 0 | Ticks of target motion to predict |
| radius | 6 | Neighborhood radius |
| spacing | 1 | Repulsion distance, at most the radius |
| separation | 1 | Weight of short-range repulsion |
| cohesion | 0.1 | Weight toward neighbor center |
| alignment | 0.25 | Weight toward neighbor velocity |

Weights and distances are finite and nonnegative. Steering is a motion
proposal. For solid objects, send proposed velocities to the [physics
world](physics.md) and use the resolved positions on the next tick.
For 3D paths supply indexed walkable triangles with appropriate clearance.

## Reproduce the checks

`npm run check:game` plays a 31-turn escape and a failed attempt in ANSI
16, indexed 256, truecolor and web pixel sessions at 40 × 14. It also checks
the plain description, a restored pursuit, sight boundaries, blocked paths,
agent queues and interrupted behaviors.

`npm run bench:game-ai` runs 200 agents on a 64 × 40 grid for 220 ticks.
They follow a shared moving goal while sensing it and switching alert state.
Compare the trace digest across platforms to check every saved tick.
Timing samples separate the world step, flow rebuild and local drawing.
Step and drawing measurements omit the first 20 ticks. Rebuild timing
includes the first field. The exercise has no connected callers or network
transport. Treat timings as local diagnostics.
