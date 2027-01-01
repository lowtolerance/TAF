# RBI sessions

Render by instruction lets a client such as [Relay](https://github.com/lowtolerance/Relay/tree/experimental/rbi) keep the picture and the letters. TAF sends the background rectangles, rows of tile numbers and strokes that changed. Every TAF application gets this from its host, with no change to the application. This is experimental and follows [RBI1 terminal framing](https://github.com/lowtolerance/RBI/blob/main/PROTOCOL.md).

## Turn it on

```js
const session = await openLocalSession(terminal, {detect:true, rbi:true})
const session = await openRemoteSession(transport, {rbi:true})
```

`rbi` is off by default. It takes effect only when the client lists `RBI1` in its XTVERSION reply. Everyone else gets exactly the output they had before. Plain, CP437, 16-color and cell sessions never use it. A host that already negotiated can pass `scene: rbiSurface()` from `@lowtolerance/taf/term/rbi` to `TerminalSession`.

TAF Office uses it with `npm run office -- --detect`. Add `--no-rbi` to stay in text.

## What happens

1. The first screen goes out as text, so nobody waits for negotiation.
2. TAF sends a setup of about 2.2 KB. When the client is ready, the picture replaces the text.
3. Each flush sends only changed cells, and each letter's artwork the first time it appears. A large change is split into several packets to respect the client's time limit per frame.

When text moves up or down inside a rectangle and its neighbors stand still, TAF reuses the client's map rows: it sends the new lines and asks for the moved rows to be drawn from where they already are. Chat, logs and lists get this without asking. Screens with chart strokes use ordinary updates.

The session returns to text, with the same content, when

- a character on screen has no glyph anywhere in the bundled fonts. RBI returns by itself once it is gone.
- a door, transfer, full-screen `Bitmap` or another image needs the display. RBI returns about a second after the last one.
- the client asks for a reset. TAF starts over, and stays in text after four resets in a row.
- the client does not answer the setup within four seconds.
- the grid is larger than the client accepts. That is 8,192 cells for RBI1 alone. A client that also lists `VIEW1`, such as Relay's `experimental/rbi-view` build, takes every size TAF supports.

Cells are 8 pixels wide and 16, 14, 12, 10 or 8 tall, the tallest that fits. With RBI1 alone, 80×25 and 128×32 use 16, 120×36 uses 14 and 160×50 uses 8. With `VIEW1` everything up to 2,359,296 pixels is allowed, so 200×60 uses 16 and 300×120 uses 8. The client scales the picture to its window. Colors on screen when RBI starts are exact. Later ones are rounded to a fixed table that is finest in the dark. Blinking text and the cursor stay steady.

Letters are [Spleen](https://github.com/fcambus/spleen). Chinese, Japanese, Korean, emoji and other scripts are [GNU Unifont](https://unifoundry.com/unifont/), in one color, loaded the first time a picture is offered. Lines and blocks are drawn to join at every size.

## Selecting and copying

The text behind a picture goes out of date as the picture changes. With `VIEW1`, TAF announces that it can supply the current text, and a client asks for it when someone starts selecting or copies the screen.

```text
ESC _ RBI1;V;session ST    host, after setup: I can send the text
ESC _ RBI1;T;session ST    client: send it
(ordinary text output, never a full clear)
ESC _ RBI1;T;session ST    host: that was all of it
```

The picture stays, no frame number is used, and nothing is sent until someone asks. Without `VIEW1`, use `--no-rbi` or `rbi:false` for someone who needs to copy.

## A host with its own decoder or images

Call `detectClient` with `allow: {renderInstructions:true}`, then pass `scene: await sceneFor(transport.caps)` to `TerminalSession`. A custom `createDecoder` keeps receiving every reply that RBI does not claim. `session.tryBitmap` puts the picture away first, sends the text the image expects beneath it, and lets RBI return about a second after the image is released. For raw output that TAF cannot track, such as a door with its own RBI stream, call `const release = scene.hold()` first and `release()` afterwards.

## Strokes

A cell picture can carry the strokes it stands for. Line charts from `drawChart` do this, so Office documents, sheets and slides show real lines.

```js
import {attachDrawing, carryDrawings} from '@lowtolerance/taf/term/drawing'

attachDrawing(picture, {base, ops:[['line',2,5,20,1,color,2], ['disc',20,1,3,color]]})
carryDrawings(picture, page, x, y) // after copying the cells to another screen
```

`base` is the same picture without the cells the strokes replace. Coordinates are in cells, widths in pixels. Cells painted over a drawing stay on top of it. Callers without RBI see the original cells.

## Check it

`clientDiagnostics(session).effective` reports `activeGraphics: 'rbi'` while the picture shows, and `scene` with its state, packets, bytes and resets. Run `node --test test/rbi-session.test.js` for updates against complete redraws, covered charts, lost frames, resizes, handoffs and blocked writers. The simulated client uses the reference decoder. It does not replace a check on a physical display.
