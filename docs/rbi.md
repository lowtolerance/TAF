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

The session returns to text, with the same content, when

- the font lacks a character on screen, such as a Chinese letter or an emoji, or one row has more than 128 letter colors. Text stays until the next resize.
- the client asks for a reset. TAF starts over, and stays in text after four resets in a row.
- the client does not answer the setup within four seconds.
- the grid is larger than 8,192 cells, such as 200×60.

A door, transfer or full-screen `Bitmap` borrows the display and RBI resumes afterwards.

Cells are 8 pixels wide and 16, 14, 12, 10 or 8 tall, the tallest that fits the client's limit of 524,288 pixels. 80×25 and 128×32 use 16, 120×36 uses 14 and 160×50 uses 8. The client scales the picture to its window. Colors on screen when RBI starts are exact. Later ones are rounded to a fixed table that is finest in the dark. The letters are [Spleen](https://github.com/fcambus/spleen), and lines and blocks are drawn to join at every size. Blinking text and the cursor stay steady.

While a picture is showing, the client has no text underneath to select or copy. Use `--no-rbi` or `rbi:false` for someone who needs that.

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
