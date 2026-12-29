# TAF-Voxel · experimental 1.7

The optional ESM subpath has no terminal, clock, filesystem or network side effects.
Each world is independent. Hold one per local game and discard it on exit.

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

The viewport reuses its frame. Copy before holding a snapshot. Cells contain
ch, fg and bg arrays in row-major order. ANSI 16 uses CP437 and dark papers,
indexed256 uses palette indices, truecolor uses TAF-flagged RGB. Each samples
the world twice per cell. The graphics tier takes width and height in pixels
and returns RGB565 for a host-granted fullscreen Bitmap. Choose a new viewport
on resize or tier change. Do not change the player or regenerate the world.

The renderer uses first-hit grid traversal with a depth limit of 48, so it
does not need a mesh rebuild on edits. The sun, contact shading and fog are
static. There is no save store, inventory economy or network synchronization.
