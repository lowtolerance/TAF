# Seeded maps and terrain

Import only the functions your game uses from
`@lowtolerance/taf/game/generation`. The module needs no solver or external
assets. It gives every player the same cells for the same generator version,
options and seed. Build your ANSI 16 map first. Give higher tiers their own
[art](game-assets.md) while retaining the same collision and loot locations.

## Build a playable map

```js
import {generateDungeon,placeLoot,validateConnectivity} from '@lowtolerance/taf/game/generation'
import {createNavGrid} from '@lowtolerance/taf/game'

const map = generateDungeon({width:19,height:10,seed:17})
const {width,height,rows,spawn,exit} = map
const crates = placeLoot(map,{
  seed:'crates-17',count:4,from:spawn,exclude:[spawn,exit],minDistance:2,
  allow:(x,y)=>x>2,
})
const grid = createNavGrid({width,height,cost:(x,y)=>rows[y][x]==='.' ? 1 : 0})
const route = grid.path(spawn,exit)
const report = validateConnectivity(map,spawn)
```

Each generator returns `width`, `height`, `rows`, `spawn` and `exit`. Coordinates
start at the top left. A period marks open floor and a hash marks a wall.
The solid perimeter keeps movement inside the map. Two breadth-first searches
select distant endpoints. The second search places the exit as far from the
spawn as walking permits. Four-direction movement reaches every floor tile.

- `generateDungeon` divides the floor into strips with a preferred
  `roomSpan` of 8 cells. Each room joins a neighbor, sometimes two, so a
  player may find a shortcut. The `rooms` list gives each rectangle's
  `x`, `y`, `width` and `height`.
- `generateCave` starts with wall probability `density` (default 0.45).
  Each of the four default `rounds` uses the majority of eight neighboring
  cells. Ties preserve the existing cell. Only the largest reachable region
  survives. If fewer than nine tiles survive, the generator creates a
  three-by-three refuge.
- `generateCity` lays streets between `blocks` with independent zoning.
  Parks are open, markets have passages and housing and works are solid.
  `blockSize` defaults to 7. The last street interval takes the remainder.

Dungeons and cities need at least 9 × 9 cells and caves need 5 × 5. A side
can have up to 512 cells and the area can reach 65,536 cells. Room span
and block size accept integers from 4 to 32. Cave density ranges from 0 to 1
and rounds range from 0 to 16.

### Author room shapes

```js
const modules = [
  {id:'cross',rows:['#.#','...','#.#']},
  {id:'hall',rows:['.....','.....','.....']},
]
const floor = generateDungeon({seed:7,width:38,height:14,modules})
```

The generator chooses one fitting module per partition and records its ID
in `room.module`. A corridor can cut through walls on its way to the center.
Supply up to 32 distinct modules, each 3 to 31 cells across and down. Every
floor tile must reach the center at `floor(width / 2), floor(height / 2)`.
Include a three-by-three module to fit the smallest partition. Invalid
shapes or partitions without a matching module throw.

### Check changes and place loot

After editing a layout, `validateConnectivity(map,from)` reports
`{connected,reachable,total}`. It starts at the first floor by default. An
empty map or a start in a wall reports zero reachable cells and
`connected:false`.

`placeLoot` samples only the reachable component. The optional synchronous
`allow(x,y)` rule must return a boolean. Each item keeps at least
`minDistance` Manhattan steps from earlier items and excluded points,
including when a wall separates the points. The default of one prevents
overlap. The greedy placement pass throws if it runs out of candidates.
Try a different seed or loosen spacing. It never edits the supplied map.
Request up to 4,096 points and supply at most one exclusion per map cell.

## Reproduce a round

A seed can be a safe integer or a string of 1 to 128 UTF-16 units.
`createSeededRandom(seed)` owns an independent stream. `next()` gives a
fraction in [0,1). `int(limit)` picks an integer from zero up to the
exclusive bound using rejection sampling. The maximum bound and number of
raw draws per stream are both 2³². Save the cursor with `snapshot()` and
resume via `restore(snapshot)` on a stream with the same seed.

Use separate streams for decisions and presentation. Send the host's seed,
generator version, options and subsequent edits to joining players. Pin the
generation recipe when saving a replay. Callers may request terrain in any
order. Restrict changes to the authority and apply them in simulation order.

## Stream the landscape

```js
import {createTerrain,restoreTerrain} from '@lowtolerance/taf/game/generation'

const terrain = createTerrain({seed:17,size:16,scale:32})
const initial = terrain.stream(0,0)
terrain.set(-1,0,{height:126,biome:'meadow'})
const changes = terrain.stream(0,0)
const resumed = restoreTerrain(JSON.parse(JSON.stringify(terrain.snapshot())))
const here = resumed.sample(-1,0)
```

`createGradientNoise(seed)` returns a two-dimensional Perlin noise function.
For features on a triangular lattice, use `createSimplexNoise(seed)`. Both
functions accept fractional coordinates within ±2²⁸. Use world coordinates to
sample across chunk boundaries. Terrain combines three frequencies
of gradient noise with a separate moisture field. `scale` is the base
wavelength in cells, from 4 to 4,096. Each tile has an integer height from
0 to 255 and one biome among water, beach, meadow, forest, desert, mountain
and snow.

- `sample(x,y)` and `set(x,y,cell)` take world coordinates from −2²⁴ through
  2²⁴−1. Use `set(x,y,null)` to discard an override.
- `chunk(cx,cy)` returns an immutable square of 4 to 64 cells per side.
  A cell at local coordinates `x,y` has index `y * size + x` in `cells`.
  Its world coordinates are `cx * size + x, cy * size + y`. Use
  `Math.floor` when converting negative world coordinates back to chunks.
- `stream(cx,cy,radius)` moves the active square. The default radius of one
  keeps nine chunks resident. The maximum is eight with a 65,536-cell area
  cap. Replace entries from `loaded` by chunk ID, including edited chunks,
  and drop the IDs in `unloaded`. Direct queries leave this window intact.
- A snapshot stores the seed, size, scale and up to 4,096 sparse edits in
  stable row order. A restored world starts with an empty active window.

## Fill a tile grid with constraints

```js
import {collapseTiles} from '@lowtolerance/taf/game/generation'

const result = collapseTiles({
  seed:17,width:12,height:8,
  tiles:[
    {id:'grass',edges:['g','g','g','g'],weight:4},
    {id:'path',edges:['g','p','g','p']},
    {id:'bend',edges:['p','p','g','g']},
    {id:'gate',edges:['g','g','g','p']},
  ],
  fixed:[{x:0,y:3,id:'path'}],
})
if (result.status==='solved') console.log(result.cells[3*12])
```

Wave function collapse matches north, east, south and west edge labels with
the opposite edges of adjacent tiles. Outer edges are unrestricted. Start
with up to 16 named tiles, each with an optional weight from 1 to 65,535.
Use nonempty string IDs and edge names of at most 128 UTF-16 units. Pin
at most one tile per cell in a grid of up to 4,096 cells.

The solver propagates constraints, branches on a cell with the fewest
remaining choices and backtracks on contradictions. It returns row-major
IDs on success. A proof of impossibility returns `status:'impossible'`.
Reaching `maxDecisions` (1 to 8,192, default 8,192) or 1,048,576 propagation
visits returns `status:'budget'`. Both failure results have empty `cells`.
Edge matching alone cannot guarantee a path. Map tile IDs to floor and
wall markers and check connectivity before spawning a player.
