# TAF-Voxel · experimental 1.7

The optional ESM subpath has no terminal, clock, filesystem or network side effects.
Each world is independent. Share one instance among callers in the same room.
Give each caller a separate player and viewport.

```js
import {createWorld,createPlayer,createVoxelViewport,step,target,place,mine,BLOCK} from '@lowtolerance/taf/voxel';

const world=createWorld(1701), player=createPlayer(world);
const view=createVoxelViewport({cols:80,rows:25}); // ANSI 16 by default
const frame=view.render(world,player);
const hit=target(world,player); // opening crystal
mine(world,player);
place(world,player,BLOCK.WOOD);
step(world,player,{forward:1,strafe:-1},1/30);
```

- **V1**. Each 16×16 column chunk has 48 layers, including immutable bedrock.
  Coordinates are integer indices, Y up. The horizontal range is −33554432
  through 33554431. Outside the sides or below the floor is solid. Above
  the build ceiling is air. Generation uses 32-bit seeds. The cache holds
  121 chunks, and a sparse in-memory map retains changed blocks after eviction.
  Setting a block back to its generated value discards its override.
- **V2**. A player position denotes the centre of the feet. Yaw zero looks
  along +Z, positive yaw turns toward +X and positive pitch looks up, in radians.
  Apply signed movement and look axes in [−1,1] and a jump pulse at a fixed
  cadence. Time is in seconds, capped at 0.25 per call. Movement resolves each
  axis separately in at most 1/120 second increments.
- **V3**. Targeting uses the exact camera ray with a five-block reach.
  A successful edit returns the original hit. Placement uses the adjacent cell
  along its outward normal and checks the player's whole body. A miss or denied
  edit returns null. Low-level raycast returns the parameter t in origin + t ×
  direction, bounded to 8192 cells. Use unit vectors for distances in blocks.
- **V4**. Turn around at spawn. Walk between the twin crystal beacons toward
  −Z to descend into the chamber near (0, 5, −21). Jump up the steps to return.
  Tunnels wind under the hills and open onto lower ground. On the surface,
  `world.biome(x, z)` floors the horizontal position to a cell and returns its
  region. Out-of-bounds positions throw a RangeError.

| Region | Terrain | Example X, Z for seed 1701 |
| --- | --- | --- |
| Sunspire | Moss shelf, riverbed and two spires | 0, 0 |
| Grove | Leaf canopies over moss and earth | −85, 0 |
| Dunes | Rolling sand with exposed stone in the cuts | 32, 0 |
| Crags | Stone ridges and crystal outcrops | −55, 0 |

## Shared worlds and saves

`world.changes()` yields live [x, y, z, block] overrides. Preserve the seed
and generator version alongside the list. To restore, create a fresh matching
world and replay the validated tuples with `world.set(...tuple)`. For a single
cell, `world.override(x, y, z)` returns the changed block, including zero for
mined air, or null for an unchanged or invalid coordinate. Remove the saved
override when a block returns to its original value.

Use `canOccupy(world, position)` to check body clearance when a caller returns.
Pass the other players' foot positions to `place(world, player, id, occupants)`
to avoid building through them. `view.project(world, player, point)` returns
{x, y, depth} in screen cells or pixels for a visible point, and null for a
hidden or out-of-view point. The host owns persistence and player state.

## Rendering

The viewport reuses its frame. Copy before holding a snapshot. Cells contain
ch, fg and bg arrays in row-major order. ANSI 16 uses CP437 and dark papers,
indexed256 uses palette indices, truecolor uses TAF-flagged RGB. Each samples
the world twice per cell. The graphics tier takes width and height in pixels
and returns RGB565 for a host-granted fullscreen Bitmap. Choose a new viewport
on resize or tier change. Do not change the player or regenerate the world.

Set `reuseTerrain:true` on a viewport for stationary shots. A fresh
`view.terrainStats` reports cumulative hits and misses and the bytes in
the retained sample arrays. At 80×25 this costs 8,000 bytes in ANSI 16
or indexed color and 40,000 bytes in truecolor. A 320×180 pixel view
holds 576,000 bytes. Other callers pay no cache storage by default.

Use the original world reader. Its `lastEdit()` returns null before a
change, then an immutable record with a revision and block coordinates.
A replaced reader disables reuse. A changed camera or multiple edits
force a new trace. A single edit can skip it only beyond the expanded
camera volume. Render lighting and overlays anew even on a cache hit.

The renderer uses first-hit grid traversal with a depth limit of 48, so it
does not need a mesh rebuild on edits. Without a sky state, the lighting stays
static.

## V7 · Light and wildlife

Use the same room clock and animal population for every viewport. Advance
the population once per simulation step. The engine creates no timers.
For a five-tick-per-second host the following code goes inside the room.

```js
import {createWildlife,daylight} from '@lowtolerance/taf/voxel';

const herd=createWildlife(world,1701);
let tick=600;
function advance(players) {
  tick=(tick+1)%3000;
  const sky=daylight(tick/5);
  const victims=herd.step(players,sky,0.2);
  return {sky,victims};
}
```

Pass the returned sky to `view.render(world, player, sky)`. The cycle wraps at
600 seconds. Dawn starts at 0, Day at 60, Dusk at 300 and Night at 360.
The light value ranges from zero to one. ANSI 16 uses hand-picked moonlit
pens and dark backgrounds. Indexed, RGB and pixel tiers add color detail.
Crystal highlights, selection outlines and the underlying camera stay stable.

Motes wander and flee. Briars hunt at night and disperse at dawn. The
population stays within 24 blocks of an active player and caps at 16. Project
each animal at its feet plus 0.8 on the Y axis. Skip null projections and
include live animals in the list of occupants for block placement.

`herd.focus(player)` checks aim, visibility and four-block reach.
`herd.strike(player, beforeHit)` returns null on a miss or during recovery.
It calls the optional synchronous callback with the hit result before changing
HP, which lets a failed inventory transaction abort a kill. A strike takes
0.4 seconds to recover. `step` returns the actual player objects that took
a hit. Apply damage once per victim. The five-block radius around spawn is
safe from bites. Solid blocks interrupt the line of sight in either direction.
The host owns health, food, rewards and the saved clock.
