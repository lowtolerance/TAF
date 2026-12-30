# Perception and spatial queries

A guard can see a courier through an open door, hear footsteps through a
closed door and lose the trail after a few quiet turns. Keep these decisions
in the simulation. In ANSI 16 a guard can display `!` for sight, `?` for
investigation and `.` for patrol. Other tiers can add animation to the same
state. Give a plain reader the corresponding status in words.

## Follow the last observation

```js
import {canSee,canHear,createWorld,updateAwareness} from '@lowtolerance/taf/game'

const world = createWorld()
const guard = world.spawn({position:{x:1,y:1},facing:{x:1,y:0}})
const courier = world.spawn({position:{x:5,y:1}})
const opaque = (x,y)=> x===3 && y===1

world.system('perceive',(w,input)=>{
  const here = w.get(guard,'position')
  const there = w.get(courier,'position')
  const visible = canSee(here,there,{
    range:8,facing:w.get(guard,'facing'),fov:100,opaque,
  })
  const audible = input?.footstep && canHear(here,there,{range:7,opaque})
  w.set(guard,'memory',updateAwareness(w.get(guard,'memory'),{
    tick:w.tick,ttl:2,
    seen:visible ? there : null,
    heard:audible ? there : null,
  }))
})

world.step({footstep:true})
// One wall blocks vision. The sound reaches the guard at distance 4 + 3.
const memory = world.get(guard,'memory')
// memory.sense is 'sound', memory.target is {x:5,y:1,tick:0}
world.step()
world.step()
world.step()
// The observation is three ticks old. The guard now has no target.
```

Give the AI the remembered point, even if the courier has since moved.
[Navigation](game-navigation.md) can use that point as a search destination.
Use one memory per tracked subject or select a single sight and sound before
calling the function.

- `updateAwareness` returns fresh plain data. Pass `null` or `undefined` on
  first use, then the previous result. Each call updates `lastSeen` and
  `lastHeard` independently. The most recent contact wins. Sight breaks a tie.
- `target` is the winning point with its observation tick. `sense` is
  `'sight'`, `'sound'` or `null`. Compare `lastSeen?.tick` with the current
  simulation tick to distinguish visible contact from a memory.
- Call once each tick, including quiet ticks. An observation remains valid
  through age `ttl` inclusive. The default is 30 ticks. Zero retains current
  observations only. Tick and TTL must be nonnegative safe integers. Restore
  the simulation clock with the memory when loading a save.

## Sight and hearing rules

Both functions trace between integer grid cell centers. Supply a Euclidean
range from 0 to 65,536 cells and an optional synchronous `opaque(x,y)`
predicate. The predicate reads the current map on each query. Keep it free of
side effects. Endpoints are excluded so an actor never blocks its own signal.
A ray crossing an exact corner checks both side cells. Either can block it.

- `canSee` accepts the full viewing angle `fov` in degrees from 0 through
  360. Defaults to 360. Supply a nonzero `facing` vector for any smaller
  angle. Range and cone edges are inclusive.
- `canHear` ignores facing. Each intervening opaque cell adds `wallCost`
  units of effective distance, default 3. At a corner the two touching side
  cells cost at most one penalty together. Use zero for sound that passes
  freely. This straight-line model omits echoes and routing around walls.

## Find nearby entities

```js
import {createSpatialIndex} from '@lowtolerance/taf/game'

const index = createSpatialIndex({cellSize:8})
for (const id of world.query('position')) index.set(id,world.get(id,'position'))
const candidates = index.nearby(world.get(guard,'position'),8)
  .filter(id=>id!==guard)
```

The index accepts continuous points, including negative coordinates. All
positions and facing components must be finite and within ±2³⁰. Use a
positive integer cell size up to 2³⁰, typically close to the query radius.
IDs are positive safe integers. An inclusive radius query returns IDs by
distance, with lower IDs first on ties. The result includes the observer if
present. A very large query scans the occupants once.

`set` samples the position and updates membership. Call it on movement.
`remove(id)` drops a departed entity and returns whether it was indexed.
`size` reports the number of occupants. After a scene change or restore,
`clear()` the index and repopulate it from the [world](game-world.md).
Collect all positions before running perception to give every agent the
same view of a turn.
