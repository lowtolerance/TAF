# Reading a document or live log

Give each caller a reader and reuse it across draws. Supply the pane's actual width and height in cells. The component renders a single focusable TAF surface. Plain output includes the label, visible text and a description of each visible image.

```jsx
import {runView} from '@lowtolerance/taf'
import {createReader, DocumentView} from '@lowtolerance/taf-kit'

export function readLog(ui, blocks, encoding = 'utf8') {
  const reader = createReader(blocks)
  return runView(ui, ({cols, rows, focused}) =>
    <DocumentView id="log" accessibleLabel="Activity log" reader={reader}
      w={cols} h={rows} wrap="word" focused={focused} encoding={encoding} />,
    {pointer:true, onKey({key}, ctx) {
      if (key.name === 'f3') reader.find('joined')
      if (key.name === 'escape') ctx.exit(reader.anchor)
    }})
}
```

- Use Up or Down for one row, Page Up or Page Down for a page with one row of overlap, and Home for the beginning. Click to focus. The wheel scrolls without stealing focus and bubbles at either edge. Pass the view's `focused` ID to underline the first text row when focused.
- End follows the tail on each draw. Scrolling away, Home, restoring a bookmark or finding a match pauses following. The host can call `reader.follow(false)` to pause in place or `reader.follow(true)` to resume. Use `reader.following` for a status indicator.
- For live data, call `reader.append({id, text})` and request a redraw with the view context's `invalidate()` after an external update. The reader owns no timers or subscriptions. Keep the feed scoped to the caller and stop it on exit.

## Source and limits

Pass a string or a synchronous iterable of blocks. Strings split on CR, LF or CRLF with stable IDs starting at `line-1`. For a changing source, provide your own stable IDs. Each ID must be unique and contain 1–96 ASCII letters, digits, periods, underscores or hyphens.

- A text block is `{id, text, style?}`. The optional style has TAF's numeric `fg`, `bg` and `at` fields. Text wraps on grapheme boundaries using TAF's document viewport, with controls replaced for display. Set `wrap="word"` to prefer breaks at single ASCII spaces in prose. Long words still wrap as graphemes. For fixed text and logs, the default is `wrap="grapheme"`. Set `encoding="cp437"` for CP437 callers. The default is UTF-8.
- An art block is `{id, frame, alt}`. For trusted ANSI art, pass the bounded canvas returned by `renderArt(bytes).canvas` from `@lowtolerance/taf/term/ansi`. The host must review and bound the asset **before** parsing. The reader validates and copies a cell frame, clips it to the pane and uses the required alternative text for search and plain output. It never interprets embedded markup, follows URLs or executes ANSI in document strings. Extra block properties such as `href` are rejected.

The reader retains up to 100,000 blocks and 8,388,608 UTF-16 text units in memory, with at most 8,192 units per text block or 512 per art description. The viewport and each frame are limited to 300 × 120 cells, with at most 65,536 art cells per reader. Appending beyond a limit throws and preserves existing bookmarks. Rotate logs in the host. This initial version supports styling whole blocks and reading bounded sources. Inline rich text, remote paging and automatic eviction are outside its scope.

## Search and bookmarks

`reader.find(query)` searches one block at a time for a case-sensitive literal of 1–256 UTF-16 units. It starts at the beginning, advances on consecutive calls with the same query and wraps once. A match returns a bookmark and moves to the matching row. The first text row is highlighted. No match returns `undefined` without moving. Use an app-owned input for the query.

Save `reader.anchor` with the caller's document identity. It is `undefined` for an empty source, otherwise a copy of `{id, offset}`. The offset is the UTF-16 source position in text or the row in an art frame. Reflow displays the row containing that position. Restore it with `createReader(blocks, {anchor})` or `reader.restore(anchor)`. An unknown ID or invalid offset throws. If a source has been replaced or truncated, the host decides how to recover.

## Local measurement

One Linux x64 run on Node 24.24.0 used the 100,000-block generator in `test/kit/document.test.js`. Ingest took 164 ms. Retained JavaScript heap increased by 15.1 MiB, measured with explicit GC before and after ingestion. Finding `99998` took 27.5 ms. At 80 × 25, after restoring block 90000 at offset 2 and warming up for 30 draws, 100 synchronous `createView().draw` calls on the same controller took 0.29 / 2.83 / 4.02 ms at p50 / p95 / p99. These measurements exclude terminal encoding, transport and other callers. Tests check behavior without machine-specific timing thresholds.
