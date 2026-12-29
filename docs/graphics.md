# Compose graphics and JSX

Run `npm run light-table:web` from a trusted checkout, or `npm run light-table` for a terminal. [Light Table](../examples/light-table/app.jsx) draws a 12 km elevation chart, a masked glow and a moving trail marker in one ordinary JSX view. Press **Enter** on the first button or **N** to switch between dawn and night. **M** toggles walking and a still summit view. Reduced motion holds the marker still. **Q** or **Escape** exits. The application needs 40×14 or more.

Use the public APIs in an app that already uses [the JSX workflow](sdk.md). A layer is a borderless group. It clips its children and uses the same cell coordinates as a panel's interior. The following still scene needs no timer or transport access.

```jsx
import {Layer, Surface, Text, createSurface, drawing, subcells} from '@lowtolerance/taf'

const chart = subcells(32, 6, 0)
chart.line(0, 11, 31, 0, 11)
const marks = createSurface(32, 6)
drawing(marks, {glyph:'+'}).plot(16, 2, 15)

export function Plot() {
  return <Layer w={32} h={6}>
    <Text zIndex={2} w={8} h={1} fg={15} bg={4}>Altitude</Text>
    <Surface frame={chart.frame} describe={()=>'Altitude rises across the chart'} />
    <Surface frame={marks} zIndex={1} decorative pointerEvents="none" />
  </Layer>
}
```

Use `draw(target, tree, bounds)` for a stateless frame, or mount controls with `createView` or `runView`. Only the host flushes the screen. Repaint the base before drawing a moved or translucent overlay. Repeated blending into an uncleared destination accumulates color. The existing terminal diff compares the final frame with the previous one. Drawing alone never sends bytes.

## Order, layout and interaction

- A signed safe integer `zIndex` orders siblings from back to front. Equal values keep source order. Each subtree stays together. A child's depth cannot escape its parent. Breakpoints can override depth. Layout, component identity, form binding, semantic reading order and Tab order remain in declaration order.
- Use `x`, `y`, `w`, `h`, padding and centering on a Layer. Coordinates remain relative to the allocated origin when clipped. In a row or column a layer gets an ordinary flow slot. [Timeline](animation.md) position and reveal effects update the same rectangles used by pointer input. Use the ordinary container API for size queries.
- Hit testing walks the painted order in reverse. The foremost modal owns focus and restricts pointer and keyboard dispatch. Removing it restores eligible focus. Changing stacking order invalidates stale gestures. A passive Layer leaves gaps between children available to earlier targets. A Surface retains rectangular hit bounds even with holes or a mask. Use `pointerEvents="none"` on a passive Surface to pass through, including during reveals. Give an interactive surface an explicit size and a keyboard action.
- An effective opacity below the glyph threshold makes a group or surface a tint. Its controls cannot receive focus or activate and are omitted from reading order. Its allocation remains. A disabled or modal region still blocks hits. Use `hidden` to remove the allocation and modal barrier. Use a modal for dialogs. Visual overlap alone does not remove a covered control from Tab order. A later opaque write over a focused editor hides its caret until exposed.
- Keep labels and a plain reading path. A mask does not define a control's shape. Use separate controls or check local pointer coordinates for nonrectangular interactions.

## Surfaces and drawing

`createSurface(cols, rows)` supplies a caller-owned offscreen buffer. Use the existing Screen writers (`put`, `set`, `fill`, `box`) or paint JSX with `draw`. Untouched cells have zero coverage. Writing a space covers the cell. `clear()` writes opaque spaces. `erase()` restores transparency. A resize discards existing content. A snapshot copies the current cells and coverage. `prepareFrame` validates and freezes a detached frame for reuse. Do not use a destination as its own source.

`drawing(target, {glyph, bg, at})` accepts an existing screen, canvas or offscreen surface. The default glyph is a full block. Use `plot(x,y,brush)`, inclusive `line(x0,y0,x1,y1,brush)`, outline `rect(x,y,w,h,brush)` or `fill(x,y,w,h,brush)`. Chain `translate(dx,dy)` and `clip(x,y,w,h)` for local coordinates. A clip keeps the original sample phase. Recreate the drawing after resizing its target. A brush may be a color, `solid(color)`, `linearGradient(x0,y0,x1,y1,fromRGB,toRGB)` or a synchronous function of local integer x and y.

`subcells(cols, rows, background)` exposes the same drawing operations with twice the vertical samples and a live `frame`. Each pair becomes one space, full block or CP437 half block. Both samples use ordinary color fields. This is a text-mode fallback that needs no bitmap protocol.

## Coverage and color

Both Layer and Surface accept `opacity` in [0,1], `blend` and an optional array of up to 256 replacement colors indexed by source palette ID. A Surface also accepts a `mask` of exactly one Uint8Array byte per source cell. Coverage in a supplied frame is optional. Existing frames default to 255. Apply `transparentSpaces` first if requested.

1. Round source coverage × mask / 255 × opacity to the nearest byte. Zero is a hole. A wide glyph uses the smaller coverage of its two cells. A cropped half becomes a styled space. A layer clip never tears a destination pair.
2. Apply the source palette. Convert indexed colors through the framework's 16-color palette, the xterm color cube or its grayscale ramp when mixing. Terminal default colors have no fixed RGB. For them, select the color on the winning glyph's side.
3. Blend encoded RGB channels independently. Normal uses source S, multiply rounds S×D/255, screen uses 255 − round((255−S)×(255−D)/255), and add saturates S+D at 255. Apply the blend only to covered destination pixels. Use source-over coverage with nearest-integer rounding, half up. On an opaque destination, coverage 128 or greater selects source glyph and attributes. Lower values tint the existing glyph. A narrow tint cannot recolor just half of an existing wide glyph.
4. Layer effects apply to the finished group once. Only the visible rectangle needs intermediate storage. Each offscreen buffer and the combined isolated layer work per paint are limited to 262,144 cells. Plain groups write directly. Keep reusable art outside the render loop and mutable buffers scoped to one caller.
5. The final backend chooses output color depth. On ANSI16 even explicit indices 16–255 are downgraded. Palette ties use the first equally close entry. Static redraws should emit no bytes after the first diff.

## Verification

Run `npm run bench:graphics` for a deterministic 80×25 chart, sprite and editor on one screen. Inspect paint time, diff and encoding time, initial payload and per-update bytes on ANSI and modern profiles. The synthetic clock advances at 20 Hz. Reduced-motion repeats must emit no new bytes. These measurements exclude network framing, terminal latency and client display quality.

```sh
node src/dev/cli.js api --component Layer --json
node src/dev/cli.js capture examples/light-table/app.js --profile ansi --size 80x25 --advance 7000 --key enter --inspect --json
node src/dev/cli.js capture examples/light-table/app.js --profile web --size 40x14 --reduced-motion --inspect --json
```

[Bitmap](bitmap.md) draws an RGB565 image as half blocks in any layout. A host can grant a caller Sixel or Kitty pixels for a full-screen image. Pixels reserve the display and return to the shared text screen before ordinary overlays. They cannot interleave arbitrary bitmaps and text layers. Rotation, general resampling, programmable filters and concurrent bitmap admission need separate engineering and measurement.

## Terminal cell-art compatibility

The same `Screen.render` projection writes ANSI for SSH, Telnet and web
clients. The logical frame, cell-transport snapshots, input locations and
saved artwork are unchanged. UTF-8 profiles default to **balanced**:
explicit solid blocks and same-color tiles become colored background spaces;
selected partial blocks use the complementary glyph with swapped colors.
The intended subcell colors are identical, with less area reliant on a font
glyph covering the cell. The 256-color projection also considers xterm's
24 grayscale entries. CP437 and bold-as-bright profiles retain native bytes.

A host can offer per-terminal choices using
`clientCaps(transport.caps, {cellArt:'balanced'})` (or `makeCaps`'s
`cellArt` override):

- **balanced**: preserve shapes and colors, reducing dependence on block
  glyph coverage when equivalent encodings exist.
- **native**: retain original glyphs (including literal blocks in selection
  and copied text). Useful with a terminal that already draws them reliably.
- **solid**: last-resort approximation for incompatible fonts. Color-mix
  explicit-color block/shade/sextant cells to background spaces and use
  ASCII line art; this trades subcell detail and line styles for portability.
  Styled blocks and unknown default colors remain native rather than guessing
  the terminal palette. RGB mixes of indexed colors assume the standard
  palette, so custom terminal themes may differ.

Changing this choice invalidates the terminal diff and repaints, without
requiring a reconnect. It grants no protocol, bitmap, or input capability.
ANSI cannot control a third-party font's pixel metrics or draw exact
subcell geometry without supported glyphs. Use independently negotiated
bitmap protocols only when available. Do not infer physical terminal
appearance from a valid ANSI transcript. See `test/term/cell-art.test.js`
and `scripts/check-clients.js` for decoded colors, glyphs and wire checks.

## Wave 6 · Draw with terminal characters

Run `node src/dev/cli.js start examples/harbor-lights.js` at 40×14 or larger. [Harbor Lights](../examples/harbor-lights.js) draws moving water, clouds and a lighthouse in the ordinary cell grid. **B** switches the lantern between shading and Braille on UTF-8 clients. **Q** or **Escape** exits. The ANSI version has its own palette. All four presentation tiers follow the same text path, including terminals with graphics enabled.

Import the optional drawing functions inside a view. Supply a current capability snapshot and use the view's existing clock. For example, the following function returns a frame that fits a 40×10 Surface.

```js
import {textArt, texture} from '@lowtolerance/taf/term/text-art';

function watch(ui, ctx) {
  const art = textArt(40, 10, ui.capabilities, {
    atMs: ctx.animationMs, mode: ctx.motion.mode,
  });
  art.layer((x, y) => texture(x / 6, y / 2, 91), {
    dx: 0.5, ink: [4, 6, 14], paper: 0, dither: 'spatial',
    lights: [{x: 24, y: 4, radius: 8, strength: 0.6}],
  }).particles({count: 18, seed: 30, dx: 1.2, dy: -0.7, ink: 15});
  art.type.box(0, 0, 40, 10).rule(0, 7, 39, 7)
    .label(1, 8, 38, 'First watch', {align: 'center', fg: 14, bg: 0});
  return art.frame;
}
```

Pass the frame to a Surface with a meaningful `describe` callback, or mark it decorative when equivalent text is already present. Keep controls and focus in the view. Plain readers skip all decorative sampling and particles. They receive unstyled labels and ASCII borders. Prefer an explicit description of any information conveyed by the scene.

### Samples and motion

- Build one surface per paint. The usual 262,144-cell limit applies. Paint backgrounds first, then particles, rules and labels. Rebuild when the caller resizes or changes capabilities.
- `layer(sample, options)` calls a trusted synchronous function with fractional cell coordinates and elapsed milliseconds. Return a density between zero and one or `null` for a missing sample. A cell with all samples missing leaves the previous layer intact. Other cells paint their own paper. Use `clip: {x,y,w,h}` to bound work without shifting the pattern.
- The default `shade` mask uses space, three shades and full block. Choose `half` for two vertical samples, `quadrants` for a 2×2 block or `braille` for 2×4 dots. Both fine masks use half blocks on CP437. Choose Braille only when the terminal font supports the dots.
- `ink` takes a single TAF color or 2–32 evenly spaced color stops. Density selects the ink as well as the glyph. The palette fit uses red-mean weighted RGB distance, with dark paper on classic clients. Use explicit indices to art-direct ANSI16. Spatial dithering uses a fixed 4×4 pattern. Optional temporal dithering changes its phase every 125 ms, which can increase traffic. Dithering defaults to off.
- Use different horizontal and vertical velocities (`dx`, `dy` in cells per second) on separate layers for parallax. Sample `texture(x,y,seed)` at different scales for smooth, repeatable variation. Up to 16 radial lights or shadows modify density in screen space. Radius uses cell widths, counting each row as two widths. Strength ranges from −1 to 1.
- `particles` distributes up to 1,024 wrapping, single-cell marks over the surface. An unsigned 32-bit seed and time determine their positions. Clipping hides points without redistributing them. Skipping intermediate frames leaves subsequent positions unchanged.
- `art.transitionFrom(previous, progress, kind, seed)` returns a detached frame using the existing [transition rules](animation.md). The default is a seeded dissolve. Use progress from 0 to 1. Reduced or disabled motion freezes the sampling clock at zero and settles transitions immediately. Omit scheduled animation ticks for static callers.

### Labels and shared borders

For direct drawing on a Screen or offscreen surface, import `lettering(target, caps)` from `@lowtolerance/taf/term/lettering`. Each paint gets one context. Its `box` and horizontal or vertical `rule` calls join at shared cells, including corners and crossings. Both rule endpoints are included. The latest stroke supplies the style. `label(x, y, width, text, style)` measures the caller's encoded graphemes, clips at whole glyph boundaries and supports left, center and right alignment. Labels leave unused cells untouched.
