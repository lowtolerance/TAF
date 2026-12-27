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

## When a caller sees pixels

The host passes a grant when it creates the session. The application receives no session, encoder, escape sequence or capability flag.

```js
import {bitmapSurface} from '@lowtolerance/taf/term/bitmap'

const session = new TerminalSession(transport, {bitmap: bitmapSurface(caps, 'auto')})
await runApp(session, app)
```

`run(render, {bitmap})` accepts the same grant for a local terminal. Each session needs its own surface. Without the option nothing changes.

Pixels replace the whole display, so a frame uses them only if the bitmap covers the full screen, is opaque and has no visible text, control or surface painted after it. A status line, menu or dialog switches that frame to half blocks and removes the image first. The next uncovered frame brings the image back. Images inside a layout always use half blocks. Mixing pixels and text on one screen is not supported yet.

A slow connection skips intermediate images and gets the latest after it drains. An image over the packet limit stays on half blocks until its content changes. Plain, CP437, 16-color and cell sessions always use text, even with a grant.

# Host presentation

Use this lower-level interface only for a host that presents frames without a view. Use [cell composition](graphics.md) for text, JSX, layered graphics and ordinary terminal applications. A trusted byte host can present an exclusive fullscreen RGB565 image with `@lowtolerance/taf/term/bitmap`. The default is text. The optional encoder sends no capability probes. It does not run during ordinary cell rendering.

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
