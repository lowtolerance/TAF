# Bitmaps

TAF draws RGB565 images in any view with `Bitmap`. Every caller gets half-block text. A caller whose host granted graphics gets the original pixels through Kitty or Sixel while the image has the screen to itself. The application is the same in both cases.

```jsx
import {Bitmap, runView} from '@lowtolerance/taf'

export default ui => runView(ui, () =>
  <Bitmap frame={{width, height, pixels}} describe={() => 'Level one, door ahead'} />)
```

Run `npm run bitmap` for the half-block version of a moving plasma. In a terminal you know supports the protocol, run `npm run bitmap -- --graphics kitty` or `npm run bitmap -- --graphics sixel --cell 8x16` with your real cell size.

## The component

- `frame` holds `pixels: Uint16Array`, `width`, `height` and an optional `pitch` in pixels, up to 524,288 pixels. An invalid frame throws. The image keeps its proportions inside its allocation. Half blocks average the source when shrinking and repeat pixels when growing.
- Layout, focus, keyboard, pointer, opacity and semantics work as they do on a [Surface](graphics.md). Pointer events report cells of the allocation, not source pixels. Give the image a `describe` function or mark it `decorative`, and keep controls on the keyboard.
- Reuse and mutate one pixel buffer if you like, then redraw. The session compares image content, so an unchanged image sends no bytes.

## In an exported page

A page written by [`taf build --web`](web.md) shows the original pixels of every `Bitmap`, at any size and beside other content. There is nothing to grant and the application does not change. The live preview and Studio still show half blocks.

- The image replaces only the cells that still show it. A label, menu or dialog painted later keeps its own cells, in full.
- Opacity, blends, palettes and masks apply to cells. An image under one of them stays half blocks. So does an image during a transition.
- `ui.capabilities.graphicsMode` is `'web'` and `ui.capabilities.cellPixels` holds the size of one cell in device pixels. Multiply by the full cell count before rounding. Read it on each render. Rotation, zoom and moving to another display can trigger a resize even if the cell count stays the same. `presentationTier(caps, caps.graphicsMode)` returns `graphics`.
- The page fits each image to its measured allocation before clipping. A matching aspect ratio fills the box, allowing for whole-pixel rounding of the source dimensions up to a 1% difference in scale. Other images stay centered with their proportions intact. Terminal half blocks retain their usual two samples per cell.
- Enlarged pixels keep hard edges. Reduced images are smoothed. Up to 16 images are drawn per frame, keeping the latest painted.
- Pass `pixels:false` to `mount` for the half-block version.

```js
// Full-screen game with a 512 × 512 pixel budget and a terminal fallback.
const {cellPixels} = ui.capabilities
const w = cols * (cellPixels?.width ?? 2)
const h = rows * (cellPixels?.height ?? 4)
const scale = Math.max(1, Math.sqrt(w * h / (512 * 512)), w / 8192, h / 8192)
const width = Math.max(1, Math.round(w / scale))
const height = Math.max(1, Math.round(h / scale))
```

## When a caller sees pixels

The host passes a grant when it creates the session. The application receives no session, encoder, escape sequence or capability flag.

```js
import {bitmapSurface} from '@lowtolerance/taf/term/bitmap'

const session = new TerminalSession(transport, {bitmap: bitmapSurface(caps, 'auto')})
await runApp(session, app)
```

`run(render, {bitmap})` accepts the same grant for a local terminal. Each session needs its own surface. Without the option nothing changes.

Pixels replace the whole display, so a frame uses them only if the bitmap covers the full screen, is opaque and has no visible text, control or surface painted after it. A status line, menu or dialog switches that frame to half blocks and removes the image first. The next uncovered frame brings the image back. Inside a layout the component keeps its half blocks. A trusted host can place a bounded pixel preview over a reserved set of cells using the region API below.

A slow connection skips intermediate images and gets the latest after it drains. An image over the packet limit stays on half blocks until its content changes. Plain, CP437, 16-color and cell sessions always use text, even with a grant.

# Host presentation

Use this lower-level interface only for a host that presents frames without a view. Use [cell composition](graphics.md) for text, JSX, layered graphics and ordinary terminal applications. A trusted byte host can present an exclusive fullscreen RGB565 image with `@lowtolerance/taf/term/bitmap`. The default is text. The optional encoder sends no capability probes. It does not run during ordinary cell rendering.

## Adaptive host graphics

Use `adaptiveDisplay` for game frames and for previews of photos, charts and artwork. The session selects the protocol from its current grants, cell dimensions and link budget. Choose `request:'auto'` to prefer Kitty, then Sixel. The default request is text. No protocol is inferred from the terminal name.

```js
import {adaptiveDisplay,rasterFrame} from '@lowtolerance/taf/term/bitmap'

const display = adaptiveDisplay(session, {request:'auto',id:732})
const frame = rasterFrame({
  width:256, height:128,
  sample:(x,y)=>x < 2*y ? 0x116688 : 0xf0b040
})

// Paint labels, controls and usable fallback content first.
session.screen.put(4,2,'Sample chart')
session.screen.put(4,3,'Diagonal split')
session.flush()
const mode = display.presentRegion(frame,{x:4,y:3,w:32,h:8})
```

`rasterFrame` samples packed RGB numbers or values from `rgb()`. Resolve palette indexes first. A host with RGB565 scanlines can pass its frame directly. The same 524,288 source pixel limit applies. Keep escape sequences and transport control in trusted host code.

* `display.present(frame,description)` takes over the screen. It returns `kitty`, `sixel`, `blocks`, `plain` or `skipped`. Plain mode uses the description. Classic clients keep the ordinary character and palette projection.
* `display.presentRegion(frame,{x,y,w,h})` returns `kitty` or `sixel` on acceptance. The existing cells remain the fallback on `text` or `skipped`. Use zero-based coordinates in whole cells. The default `fit:'contain'` centers the image. Choose `fit:'stretch'` to cover every cell in a reserved pane. Leave the last terminal row free for Sixel. Never cover a dialog or split a wide glyph. Submit one region per flush.
* For a browser that explicitly supports Kitty with absolute cell offsets, pass `webRegion:true` to `adaptiveDisplay`. These offsets are only used on web transports. Ordinary Kitty and Sixel use the terminal cursor.
* A flush retires the previous region before diffing the next cell screen. Repaint the fallback, flush and resubmit after a resize or frame change. The session never queues stale pictures. An over-budget image stays in text and later frames can use recovered bandwidth. Leave cleanly with `display.release()` and `session.flush()` in a finally block. Kitty deletes only the granted image. Sixel clears only the reserved rectangle and invalidates its cells for redraw.

## Host contract

Keep the keyboard, resize, semantics, reduced-motion and text paths usable independently. Draw the current text fallback on the shared screen and flush it if bitmap presentation returns false. Keep consent and client capabilities specific to the caller. Use a new surface after changing a grant or cell geometry. The host controls the session. Do not hand applications a session, raw writer or escape sequences.

```js
import {bitmapSurface} from '@lowtolerance/taf/term/bitmap'

export async function preview(session, caps, request, frames, paintText) {
  const display = bitmapSurface(caps, request)
  try {
    for await (const frame of frames) {
      if (session.closed) break
      paintText(session.screen, frame)
      if (!display.present(session, frame)) session.flush()
    }
  } finally {
    display.release(session)
    session.flush()
  }
}
```

Supply the effective transport capabilities and independently verified host assertions. Never derive permission from a terminal name, key protocol or color depth. A mode can be selected with `graphicsMode(caps, request)` before creating a surface.

| Request | Required assertions | Missing or incompatible |
| --- | --- | --- |
| `text` or omitted | None | Text |
| `auto` | Prefer `kittyGraphics: true`, then an eligible Sixel client | Text |
| `kitty` | `kittyGraphics: true` | Text |
| `sixel` | `sixel: true`, positive integer `cellWidth` and `cellHeight` in pixels | Text |

Classic CP437, 16-color, plain and cell presentations use text. A managed session checks its actual transport even if the host supplies conflicting assertions. The optional module uses synchronous compression and runs on Node hosts only. It remains outside the ordinary text import path.

## Presentation and cleanup

- Frames contain `pixels: Uint16Array`, `width`, `height` and optional `pitch` in RGB565 pixels. Pitch defaults to width. Dimensions and cell sizes are integers from 1 through 8192. Reserve at least two terminal rows. At most 524,288 source pixels and 1 MiB per encoded image payload are accepted. Invalid sizes, truncated scanlines and oversized packets request text fallback.
- Kitty compresses RGB24 into chunks of up to 4,096 base64 characters. Placement assumes cells twice as tall as they are wide. Reserve an image ID per exclusive host, default 731. Pass a different integer from 1 through 8192 as the third argument to `bitmapSurface` if needed.
- Sixel picks up to 256 colors for each image. An image with no more distinct RGB565 colors than that is exact. Set `sixelColors` from 2 to 256 for a terminal with fewer registers or to save bandwidth on smooth images. Sixel has no scaling of its own, so TAF enlarges or reduces with nearest pixels to fill the same cells as Kitty. An enlargement stops at 1,048,576 display pixels, and falls back to the original size if it exceeds the packet limit. Cleanup erases the display. Both modes reserve one row to avoid scrolling and restore the saved cursor.
- `display.present(session, frame, {clear: true})` erases the text and hides the cursor in the same packet as the first image.
- A true return from `display.present(session, frame)` means the transport accepted this frame. It cannot confirm that the client displayed it. A blocked session drops the next frame before encoding. On false, flush text. Cleanup uses the session's existing bounded control queue so it precedes the latest deferred text frame. No bitmap queue accumulates.
- Call `display.release(session)` in a finally block and flush the intended text screen. Managed images also retire before a text flush, terminal resize, raw or binary handoff and writable close. Releasing twice is safe. The session invalidates its text front buffer so even unchanged cells redraw. No final write is guaranteed on a broken, closed or blocked connection.
- The standalone interface from [PR #53](https://github.com/lowtolerance/TAF/pull/53) remains available. `display.draw(frame, cols, rows)` returns ASCII controls or an empty string. `display.clear()` returns cleanup controls once per active image. The host must send cleanup on rejection, before overlays, geometry changes, transfer and exit, then invalidate its text buffer and flush. Do not mix standalone and managed calls.
- `session.bitmapReady` reports byte-path availability. Check the explicit host grant separately. `session.tryBitmap(bytes)` is a low-level host-only write of one bounded packet up to 1 MiB plus a 128-byte control allowance. It never queues blocked frames or interprets the packet. Use `session.control` for short standalone cleanup commands so they survive backpressure.

Use `node --test test/bitmap.test.js` in the checkout for capability, encoding, bounds, handoff and recovery tests. These tests inspect generated bytes in memory. Physical client support, sustained concurrent bitmap traffic and deployment limits require separate qualification.

See [R2 artwork and tests](integration-r2.md) for native ink pairs, vertical edges and stable downsampling on classic and indexed terminals.

## W10.4 adaptive fullscreen output

Use the host renderer after [client negotiation](client-negotiation.md). Keep one display per session. Each call takes a complete RGB565 frame with optional row pitch and an accessible summary.

```js
import {adaptiveDisplay} from '@lowtolerance/taf/term/bitmap';

export async function show(session, frames) {
  const display = adaptiveDisplay(session, {request:'auto', maxBitmapBytes:262144});
  try {
    for await (const frame of frames) {
      if (session.closed) break;
      display.present(frame, frame.description);
    }
  } finally {
    display.release();
  }
}
```

The default request is text. Auto prefers explicitly granted Kitty graphics, then granted Sixel with known geometry. A request for one protocol never enables the other. The renderer checks live transport assertions on each call. Update or revoke pixel geometry when fonts change. The renderer fits the raster to the current viewport before encoding and reserves a row for bitmap protocols. Kitty and half blocks assume 8×16 cells if no measurement is available.

If a bitmap exceeds the per-frame limit (1 to 1,048,576 bytes), the renderer samples the area covered by each output cell. ANSI 16 uses CP437 half or full blocks and can flip the glyph to keep a bright lower half. Eligible UTF-8 terminals may use quadrants. This budget excludes cleanup and ordinary screen diffs. CP437, 16-color and cell hosts stay on that same screen path. Plain mode sends the description through the semantic reader. Use meaningful descriptions and honor reduced motion when scheduling frames. No frame queue is added. A blocked, disconnected or transferring session skips new bitmap writes. When a grant is withdrawn, cleanup precedes the replacement cell frame, even if the writer must drain first. Resume with the newest complete frame. A malformed frame retires the previous image. The host retains control of input and timing.

For an optional text status row, call `display.present(frame, description, hud, compact)`. A nonempty string or a function `(screen, row) => void` reserves the last row when at least three rows are available. Include essential status in the plain description as well. Set `compact` to true to request a 16-color half-block rendering on the text path. It never grants or denies a graphics protocol.

## W10.8 negotiated components

After client detection with explicit host permission for Kitty or Sixel,
use `new TerminalSession(transport, {bitmap: caps => bitmapSurface(caps, 'auto')})`.
The factory sees current grants when geometry, permissions or link budgets
change. A fixed surface is for an explicit static host grant. Both paths
obey the session byte limit. At 32 KiB or less the encoder caps Sixel at
64 colors, tries the source size if enlargement exceeds the budget, then
uses text if necessary. Slow links use text and blocked writes defer.
See [Studio](studio.md#bitmap-plasma) for the bundled sample.

## Indexed host frames

Import `indexedDisplay` from `@lowtolerance/taf/term/indexed` for native 320×200 palette sources. It accepts `{width,height,indices,palette}` or a regular RGB565 frame. With no options it draws text. After explicit [client negotiation](client-negotiation.md), choose `{request:'auto'}` for per-frame selection and `motion:true` to try bounded extra prediction. Supply final display RGB values in the palette. The producer owns any gamma or DAC conversion. Use `reset()` after external image loss and `release()` when leaving the display. The next eligible native frame starts a fresh reference.

## Incremental Kitty frames

By default each Kitty update sends the complete picture. With `kittyFrames`, a fullscreen image is sent once. Later updates patch the pixels that changed, copy rectangles that moved, or send nothing if the picture is the same. Images with up to 256 colors use indexed PNG. The result matches the RGB565 source exactly.

```js
const session = await openRemoteSession(transport, {kittyFrames:true});
```

With `detectClient`, allow both `kittyGraphics` and `kittyFrames`. TAF sends [feature queries](https://sw.kovidgoyal.net/kitty/graphics-protocol/) for the exact frame edit, copy and switch keys it uses. Kitty answers these from version 0.50. A missing or partial reply leaves complete images in place. The terminal name is never used as evidence. A host with equivalent verified evidence may set `transport.caps.kittyFrames`.

`adaptiveDisplay().present` and `bitmapSurface().present` use the grant. Regions, standalone `draw`, Sixel and browser output are unchanged. TAF keeps the last accepted picture per session and drops it on release, resize, transfer, ordinary flush or a rejected write. The next image is then complete. The terminal stores at most two frames.

Average KB and encoding time per update, on one ARM64 server core, December 31, 2026:

| Scene | Complete images | Incremental |
| --- | ---: | ---: |
| DOOM, playing, 320x200 | 45.6 KB, 1.2 ms | 23.7 KB, 3.5 ms |
| DOOM, turning, 320x200 | 53.5 KB, 1.5 ms | 28.6 KB, 3.2 ms |
| DOOM, standing still | 55.3 KB, 1.3 ms | 0.8 KB, 0.3 ms |
| Side-scroller, 320x240 | 65.6 KB, 1.5 ms | 20.9 KB, 2.3 ms |
| Side-scroller, 640x480 | 269.2 KB, 6.1 ms | 41.2 KB, 7.3 ms |
| Palette cycling, 320x240 | 58.4 KB, 1.3 ms | 19.4 KB, 1.8 ms |

DOOM is Freedoom at 17.5 frames a second. The other scenes are synthetic. The graphics engine from Kitty 0.51.1 replayed the incremental streams offline, and all 690 frames matched. No window, network or other terminal was tested.
