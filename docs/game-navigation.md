# Game navigation

Plan in simulation coordinates. On an ANSI 16 map, a dot can mark each
walkable cell, a hash can mark a wall and a plus can highlight the next
step. The same coordinates drive sprites, lighting and cameras on richer
displays. Update movement once per simulation step.

## Weighted grid routes

```js
import {createNavGrid} from '@lowtolerance/taf/game'

const rows = ['.....', '.###.', '..~..']
const grid = createNavGrid({
  width:5, height:3,
  cost:(x,y)=>rows[y][x]==='#' ? 0 : rows[y][x]==='~' ? 6 : 1,
})
const here = {x:0,y:2}
const dock = {x:4,y:2}
const route = grid.path(here,dock,{maxVisited:15})
if (route.status==='found' && route.points.length>1) {
  const next = route.points[1]
  // Move one square, or keep the path until the map changes.
}
```

Grid points use integer coordinates starting at zero. The constructor
samples a cost function once per cell in row order. Costs default to 1.
Zero blocks movement. An open cell costs 1–65,535 integer units **to enter**.
A grid holds up to 262,144 cells. Out-of-bounds coordinates throw.

- The default is four directions. With `diagonal:true`, diagonal steps cost
  1.4 times the destination weight. Both adjoining side cells must be open.
  A* uses integer tenths internally and breaks equal priorities by remaining
  estimate, then row-major index.
- `path(from,to)` returns `status`, `points`, `cost` and `visited`. A found
  path includes the start and goal. A blocked endpoint or disconnected
  goal returns `unreachable`. An exhausted work limit returns `budget`.
  Both failures return an empty path and a null cost.
- Optional `maxVisited` limits the number of settled cells in a search,
  including the origin. It must be a positive safe integer. Without it the
  search may cover the grid. A budget result can be retried with more work.
- Read with `grid.cost(x,y)`. Change doors, hazards or terrain with
  `grid.setCost(x,y,value)`. A real change increments `grid.revision`.
  Invalidate cached paths when the revision changes.

## Many agents, one destination

Compute a reverse Dijkstra field once and share it among agents pursuing
the same goal on a map with the same movement rules.

```js
let field = grid.flow(dock)
function suggestedMove(position) {
  if (field.stale) field = grid.flow(dock)
  return field.next(position)
}
```

`field.next(point)` suggests one step toward the goal. It returns null
at the goal or in an unsettled cell. `field.distance(point)` gives the
remaining weighted cost, zero at the goal and Infinity if unsettled.
Reserve destinations or apply steering separately to resolve collisions
among agents. Recompute the field when the target moves.

`flow(goal,{maxVisited})` can bound work. Check `field.complete` before
treating an unsettled cell as unreachable. A partial field exposes only
finalized distances. `field.visited` counts those cells. After a grid edit,
both query methods throw until you replace the stale field.

## Walkable surfaces in 3D

```js
import {createNavMesh} from '@lowtolerance/taf/game'

const mesh = createNavMesh({
  vertices:[
    {x:0,y:0,z:0}, {x:2,y:0,z:0},
    {x:0,y:0,z:2}, {x:2,y:2,z:2},
  ],
  triangles:[[0,1,2],[2,1,3]],
})
const start = {x:.25,y:0,z:.25}
const end = {x:1.75,y:1.5,z:1.75}
const ramp = mesh.path(start,end)
// Follow start, then {x:1,y:0,z:1}, then end.
mesh.setBlocked(1,true)
```

Supply indexed walkable triangles in any orientation. Units are shared with
your simulation. Vertices must have finite coordinates with magnitude at
most 1 billion. Limits are 196,608 vertices and 65,536 triangles. Degenerate
faces, duplicate faces and edges shared by more than two faces are rejected.

Two faces connect only through a common edge with the same vertex indices.
Overlapping floors remain independent. `locate(point)` scans for the first
open face containing the point within a plane tolerance of 0.000001 world
units. It returns the zero-based face index or null. Project onto the
walkable surface first if the agent position is above the floor.

Mesh paths use the grid result format and include `triangles`, the ordered
face IDs. The optional visit budget bounds face expansion after endpoint
lookup. A* selects a corridor by centroid distances. Two passes shorten
the polyline while keeping each crossing on its shared edge. The reported
cost is the resulting 3D length. The corridor can be longer than a globally
shortest path. Consume coincident waypoints before normalizing movement.
Author clearance for the agent radius and exclude unwanted slopes. The
router treats agents as points. A change to `setBlocked(index,boolean)`
increments `mesh.revision` and requires a fresh path.
