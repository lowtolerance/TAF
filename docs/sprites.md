# Tilemaps and sprites on a terminal

`createTilemap` draws a scrolling world into a retained [Surface](graphics.md). Use one map per caller. The caller's existing view handles focus, input, clipping, color conversion and the final Screen diff. A map starts no timer and owns no session or transport.

## A keyboard-accessible marker

Call this factory once when the view starts. Render its result in a view with at least six columns. Enter and a primary click on the marker invoke the same action. A plain reader gets a description even without the art.

```js
import {createElement as h, createSurface, createTilemap, prepareFrame, Surface} from '@lowtolerance/taf'

export function makeHarbor(inspect) {
  const water = createSurface(2, 1)
  water.put(0, 0, '~~')
  const marker = createSurface(1, 1)
  marker.set(0, 0, '@', 14)
  const map = createTilemap({
    cols: 4, rows: 1, tiles: [water], cells: [0, 0, 0, 0],
    width: 6, height: 1,
  })
  const ship = {id: 'ship', frame: prepareFrame(marker), x: 3, y: 0}
  map.paint({x: 1, y: 0, sprites: [ship]})
  return h(Surface, {
    id: 'harbor', frame: map.frame, w: 6, h: 1, focusable: true,
    describe: () => 'Ship in column three. Enter to inspect.',
    onKey(event) {
      if (event.key.name === 'enter') inspect('ship')
    },
    onPointer(event) {
      if (event.action !== 'click') return false
      const id = map.hitTest(event.col, event.row)
      if (id) inspect(id)
    },
  })
}
```

## World, camera and viewport

- `cols` and `rows` count **tiles**. The equally sized tile frames are snapshotted at construction. `cells` holds row-major indices. Omit it for an empty world. Use `map.set(col, row, index)` to edit one tile, or pass `-1` to clear it. The next paint applies edits.
- `width` and `height` count **terminal cells**. `map.resize(width, height)` keeps the world and invalidates a changed viewport. Repaint before displaying it and update the Surface bounds. Treat the live `map.frame` as read-only. Use `prepareFrame(map.frame)` for an independent still.
- Call `map.paint({x, y, sprites})` before drawing the Surface. Supply the camera's top left world cell and the full sprite list each time. Defaults are zero, zero and an empty list. Negative origins and partially visible tiles are valid. Empty cells and areas outside the grid are transparent. Sprites can extend beyond the grid.
- Place each sprite's top left at world cell `x, y`. A sprite needs a unique string `id` and a `frame`. Reuse frames from [frame sequences](animation.md). Choose the current frame from simulation state or a still frame for reduced motion. Keep the existing [fixed step](fixed-step.md) in charge of updates.
- Tiles draw first. Sprites draw in increasing `zIndex` order, keeping list order on ties. A written space erases lower art unless `transparentSpaces` is true. A `Uint8Array` mask has one coverage byte per sprite cell before clipping. Ordinary Surface rules govern wide glyphs, partial coverage and cropped halves.
- `map.hitTest(col, row)` takes zero-based **viewport** coordinates from a Surface pointer event. It returns the frontmost sprite ID or `undefined`. Hits include the sprite's full rectangle, even masked cells. Set `pointerEvents: 'none'` on a passive sprite. The view sees a single Surface. Invalidate pending presses with `view.invalidatePointer()` on a pointer-enabled view when an in-place change replaces a hit target. Keep an equivalent keyboard path and a current plain description.

## Work and cleanup

The first paint, a camera move or a viewport resize redraws the viewport. Otherwise the map rebuilds affected rows, including the old and new bounds of changed sprites. It returns dirty rectangles `{x, y, w, h}` in viewport cells. Complete rows allow repair of both halves of wide glyphs. Adjacent rows merge and more than 64 bands collapse to one full repaint. An unchanged repaint returns `[]`. A dirty region describes composition work. Actual terminal bytes depend on the final Screen diff.

Each grid, viewport, tile library and sprite list has an independent limit of 262,144 entries or cells. Supply 1–256 tiles and at most 256 sprites per paint, counting even offscreen sprites. Sprite IDs have 1–64 UTF-16 code units. Camera and sprite coordinates and depth are integers from −2,147,483,647 to 2,147,483,647. Drop the map reference with the view. No external cleanup is needed.

This cell path works with ANSI16/CP437 and UTF-8. Optional [fullscreen bitmap presentation](bitmap.md) stays in the host. Keep this text path available on denial, backpressure and return to text. Never infer Kitty or Sixel support from color depth.
