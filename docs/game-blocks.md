# Drawing with ANSI blocks

Use the optional `@lowtolerance/taf/game/blocks` import for a scene drawn
in square samples on a typical 8 by 16 terminal font. A 40 by 12 Surface
holds a 40 by 24 drawing. Compose scenery, actors and light in that order.
Keep the HUD as readable text and put coordinates and objectives in the
Surface description for plain readers.

```js
import {createBlockArt} from '@lowtolerance/taf/game/blocks'

const art = createBlockArt(40,12,{
  b: [4,24,0x1d4579],
  r: [1,167,0xe25a5c],
  w: [15,231,0xfffdd2],
  y: [11,222,0xffde79,3]
},'ansi16')

art.rect(0,0,40,24,'b')
art.stamp(18,10,['  r  ',' rrr ',' wyw ','rrrrr',' www ',' rrr ',' www '])
const frame = art.finish()
```

Each swatch uses a single code point. The values are the ANSI 16 ink,
the 256-color index, an unmarked RGB value and an optional dark background
index. A space in a stamp preserves the scenery underneath. Use integer
positions and sizes. Dots, rectangles and stamps clip at the drawing edges.
Each finish refreshes the same frame. Snapshot it to keep a previous pose.

On a classic terminal, use the upper or lower half block to put the bright
ink on the foreground channel. Two identical colors make a full block. If
two different bright samples meet, the bottom uses its dark background
index (by default, the low three bits). The indexed and truecolor tiers
retain both colors. Check the scene on a classic palette before adjusting
the richer swatches. A route, player or hazard should always have a
distinctive shape even if the caller changes the palette.

See [Tidepost](../examples/tidepost/art.js) for a changing shore and
[Star Ferry](../examples/star-ferry/art.js) for a scene shared with a pixel
renderer. [Night Watch](../examples/night-watch/art.js) and
[Echo Vault](../examples/echo-vault/art.js) use the public Surface directly
for shaded masonry, partial columns and directional markers.
