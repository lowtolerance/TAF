# Game assets

A version 1 pack contains named sprites and optional tilemaps. Every sprite
starts with a readable CP437 glyph and an ANSI 16 foreground. A text-only
caller needs no bitmap support. Save asset IDs with [game entities](game.md)
and keep compiled objects in the presentation layer.

## Build a pack

```js
import {packGameAssets,loadGameAssets} from '@lowtolerance/taf/game'

const pack = packGameAssets({
  version:1,
  sprites:{
    pilot:{glyph:'@',fg:15},
    beacon:{
      glyph:'!',fg:11,
      rows:[' Y ','YYY',' R '],
      palette:{Y:0xffd640,R:0xcf4932},
      variants:{
        indexed256:{fg:220},
        truecolor:{glyph:'*',fg:0xffd640},
        graphics:{rows:[' W ','WYW',' R '],palette:{W:0xffffff,Y:0xffd640,R:0xcf4932}},
      },
    },
  },
  maps:{pier:{cols:3,rows:1,tiles:['beacon'],cells:[-1,0,-1]}},
})
const assets = loadGameAssets(pack)
```

`packGameAssets` checks the serialized source and returns JSON text suitable
for bundling. Provide plain JSON data. The loader validates the complete
pack again, including every variant and tile reference. It never evaluates
code or fetches resources. Run packing at build time and load before play.

## Choose a view

```js
// Text, including the default ANSI 16 path
const {glyph,fg} = assets.cell('pilot')
screen.set(4,2,glyph,fg,0)
const id = assets.tile('pier',1,0) // 'beacon', or null for an empty cell
```

Use the caller's negotiated tier for richer views. Omitted tiers default
to `ansi16`. A glyph-only sprite also has a one-pixel representation.
Shared art is compiled once. The [2D renderer](2d.md) applies lighting and
the final palette for each caller.

```js
import {createRenderer2D} from '@lowtolerance/taf/2d'

function makePier(tier='ansi16') {
  const r = createRenderer2D({width:12,height:4,tier})
  const map = assets.tilemap('pier',tier)
  return x => r.begin().tiles(map).sprite(assets.sprite('pilot',tier),x,3).finish()
}
```

The host decides whether and how to present a bitmap. Retain the text view
and a plain reading description. Change renderers and reacquire the map
when a caller changes tiers. Keep collisions and world coordinates
independent of pixel dimensions.

| Tier | Input foreground | Generated cell when omitted |
|---|---|---|
| `ansi16` | 0–15 | Required on the base sprite |
| `indexed256` | 0–255 | Closest xterm cube or gray to a truecolor override, otherwise the base index |
| `truecolor` | `0xRRGGBB` | Base VGA color |
| `graphics` | `0xRRGGBB` | Truecolor foreground |

`cell` adds the TAF RGB marker for the two full-color tiers. Each variant
can override the base glyph, foreground or art. Supply both rows and a
palette when replacing art. Each row uses one palette key per pixel, with
spaces transparent. Each glyph must occupy one visible cell. ANSI glyphs
must encode directly in CP437. Tilemap cells are row-major indices into
`tiles`, with `-1` for empty space. Tile sizes must agree within each tier.

## Import a sprite sheet

Use decoded RGBA bytes from an image tool or a canvas. This example crops
an 8 × 8 tile at pixel 16,0 from an existing ImageData object.

```js
import {gameSpriteFromRGBA} from '@lowtolerance/taf/game'

const boat = gameSpriteFromRGBA({
  width:image.width,height:image.height,pixels:image.data,
  x:16,y:0,w:8,h:8,glyph:'V',fg:14,
})
const boats = packGameAssets({version:1,sprites:{boat}})
```

The source must be a tightly packed Uint8Array or Uint8ClampedArray.
The crop defaults to the entire image from the given origin. Alpha below
128 is transparent. Opaque pixels retain their RGB colors. Reduce the
palette first if a crop contains more than 4,096 colors. Decode binary
image formats in the authoring tool.

## Refresh without interrupting play

Call `assets.reload(nextPack)` between frames. On failure it throws and
leaves all old lookups intact. On success reacquire cached sprites and
maps. Existing references keep their old contents. Each `tilemap` call
creates a separate editable map. The `tile` query always reads the pack.
Store gameplay edits separately if multiple views must share them.

Packs accept up to 4,194,304 UTF-16 code units and 4,096 named entries in
total. IDs use 1–64 ASCII letters, digits, periods, underscores or hyphens
and start with a letter or digit. A sprite has up to 4,096 palette entries
and 524,288 pixels, at most 8,192 per side. Maps accept up to 256 tile
references and 262,144 cells.

## Timed clips and Tiled maps

A clip returns a sprite ID for the current simulation tick. Use that ID with
either `assets.cell` or `assets.sprite`. A non-looping clip holds its final
frame. Supply 1–4,096 frames with durations of 1–65,535 ticks each.

```js
import {gameMapFromTiled} from '@lowtolerance/taf/game'

const source = {
  version:1,
  sprites:{off:{glyph:'.',fg:7},on:{glyph:'!',fg:14}},
  animations:{blink:{loop:true,frames:[
    {sprite:'off',ticks:4},{sprite:'on',ticks:2},
  ]}},
  maps:{lamps:gameMapFromTiled(layer,{12:'off',13:'on'})},
}
const lights = loadGameAssets(packGameAssets(source))
const cell = lights.cell(lights.frame('blink',4))
```

Pass one finite Tiled JSON tile layer with an array of global tile IDs.
Bind each used nonzero ID to a sprite. Zero is empty. Position the returned
map yourself. Flipped or rotated tiles, empty layers, compressed data and
chunked layers are rejected. No external tilesets are read.
