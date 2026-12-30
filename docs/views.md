# JSX views and TinyCode

TAF draws a view into a `Screen`. With `draw()`, your application owns state, input, resizing and when to flush. For layout, focus, controls and an automatic input loop, see [Interactive views](widgets.md).

For state that follows a component through redraws, see [hooks and composition](components.md). The [Workbench walkthrough](workbench.md) covers keyed rows, timers and focus restoration.

## Try a view

The checkout includes runnable JavaScript for all examples. With Node 22.5 or newer, run `npm run demo:jsx` for the Signal Atlas receiver, `npm run tinycode` for the textmode gallery, `npm run checklist` for the widget demo or `npm run logbook` for [forms and tables](data-entry.md). None requires a compiler at runtime.

For new JSX or TSX files, configure the automatic JSX transform with this TypeScript compiler configuration in an ESM project.

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "jsx": "react-jsx",
    "jsxImportSource": "@lowtolerance/taf",
    "allowJs": true,
    "outDir": "dist"
  }
}
```

Use `react-jsxdev` to include source locations when resolving components. The transform uses TAF's `jsx-runtime` or `jsx-dev-runtime` entry point. With a key after a spread, TypeScript can also import `createElement` from the package root. The resulting app has no React dependency.

```jsx
import { draw } from '@lowtolerance/taf/ui/draw'

function Greeting({ name }) {
  return <box kind="double" w={32} h={3} fg={14}>
    <text align="center" fg={11}>Hello, {name}</text>
  </box>
}

export async function greet(ui) {
  for (;;) {
    ui.screen.clear()
    draw(ui.screen, <Greeting name="Ada" />)
    ui.flush()
    const key = await ui.key()
    if (key.name !== 'resize') return
  }
}
```

Plain JS uses the same tree. This version draws only in the specified region and leaves flushing to the caller.

```js
import { createElement as h } from '@lowtolerance/taf'
import { draw } from '@lowtolerance/taf/ui/draw'

export function drawGreeting(screen, name) {
  const message = h('text', { align:'center', fg:11 }, 'Hello, ', name)
  draw(screen, h('box', { kind:'double', fg:14 }, message), { x:2, y:1, w:32, h:3 })
}
```

## Compose a panel with keyboard and mouse actions

Use a function component for repeated layouts. Here the panel displays public presence text and the command menu stays available while the panel animates. Enter and a click run the same command. The application returns the selection to its host, which can check whether joining is still allowed.

```jsx
import {runView, Timeline} from '@lowtolerance/taf'
import {createPanels, panelTree} from '@lowtolerance/taf/ui/panels'
import {createCommands} from '@lowtolerance/taf/ui/commands'
import {CommandMenu} from '@lowtolerance/taf/ui/command-menu'

const arrival = {id:'arrival', tracks:[
  {target:'friends', transition:'wipe', durationMs:200}
]}

function Friends({group, commands}) {
  return <column>
    <Timeline spec={arrival}>
      {panelTree(group.snapshot()[0], {h:3})}
    </Timeline>
    <CommandMenu commands={commands} accessibleLabel="Friend actions" h={2} />
  </column>
}

export default function lobby(ui) {
  const group = createPanels([{id:'friends', label:'Friends', lines:['Finch']}])
  let finish
  const commands = createCommands([
    {id:'friends.join', label:'Join Finch', key:'j', run:() => finish('join')},
    {id:'friends.back', label:'Back', key:'b', run:() => finish('back')}
  ], {signal:ui.signal})
  return runView(ui, ({exit}) => {
    finish = exit
    return <Friends group={group} commands={commands} />
  }, {
    pointer:true,
    async onKey({key}, {exit}) {
      if (key.name === 'escape') return exit('back')
      await commands.dispatch(key)
    }
  })
}
```

Keep subscriptions, command state and permission checks outside the component. Each render gets a fresh [panel snapshot](panels.md). See [mouse input](widgets.md#enable-mouse-input) for host settings.

## Drawing contract

- Components are trusted synchronous functions. They receive props with the original children. Their return values can include elements, fragments, arrays, text and numbers. TAF ignores null, undefined and boolean children, preserves zero, and flattens arrays in order. Interactive views use keys for component identity. Stateless draws resolve each tree anew.
- `draw(screen, view, bounds?)` reads the current dimensions, clips to the screen and paints siblings in order. It leaves the cursor and front buffer alone. It never reads keys, renders bytes or flushes. A later sibling can cover an earlier one.
- Positions are zero-based cell offsets from the parent content origin. Coordinates `x` and `y` default to zero. Nonnegative `w` and `h` default to the remaining extent. Negative offsets clip without moving the origin. A box consumes one cell per edge. All bounds are integers.
- Styles `fg`, `bg` and `at` inherit individually. Use TAF palette indices, packed RGB or `-1` for default colors. Attributes use the existing bit flags. A literal zero overrides an inherited setting.
- A draw does not erase the page. Clear a full page explicitly, use a filled box, or repaint the region you own when text shrinks. A one-frame view should call `ui.flush()` once after composition. A byte session diffs the screen and encodes once. A virtual session delivers a complete detached snapshot on each accepted flush.

| Element | Behavior |
| --- | --- |
| `box` | Border kinds are single, double, round, heavy and block. Supply a literal `title`, optional `titleStyle`, and `fillInside={false}` for a transparent interior. The default fills the interior with spaces using the background color. |
| `text` | Concatenates text and numeric children. Set `align` to start, center or end. LF and CRLF start a new row. A clipped half of a wide glyph becomes a space. The renderer skips zero-width characters and replaces remaining C0/C1 controls, DEL and unpaired surrogates with question marks. Text never invokes ANSI or MCI parsing. |
| `surface` | Copies an independent `Screen` or snapshot via `frame`. Each source cell supplies its own glyph and style, including blanks. Use `screen.snapshot()` for a copy of the destination. No children, scaling or alignment. |

A surface expects positive `cols` and `rows` with equally sized row-major arrays `ch`, `fg`, `bg` and `at` of length `cols * rows`. Each visible glyph must be one printable code point of width one or a width-two code point followed by an empty continuation cell with identical styling. A clip through a wide pair shows a styled blank. See [scene replacement](widgets.md#replace-a-scene) for transitions between snapshots. The source is borrowed during the call. For an example, see [the TinyCode player](../examples/tinycode/gallery.jsx).

## Pick a surface cell

Run `node src/dev/cli.js dev examples/surface/app.js` in the checkout. Click the X in the [Survey example](../examples/surface/app.jsx). The centered 17 by 7 map reports `(8,3)`. Press Right and Enter to select `(9,3)`. One surface handles every cell. The map identifies Mill Bridge at the first location and Trail at the second.

Survey and [Stepdeck](development.md#stepdeck) share [CellGrid](../examples/components/cell-grid.jsx), an example function component. Copy the component into your project to adapt its key bindings. Render it inside a view with `pointer:true`.

```jsx
<CellGrid id="board" frame={frame} col={cursor.col} row={cursor.row}
  cellWidth={4} cellHeight={2}
  onMove={(col,row) => { cursor = {col,row} }}
  onActivate={(col,row) => { cursor = {col,row}; toggle(col,row) }}
  describe={() => describeBoard(cursor)} />
```

With a 64×8 frame the example has 16 columns and four rows. Every character in a 4×2 pad activates the same logical cell. Supply whole cells and an in-bounds cursor. A click calls `onActivate` directly, so update the cursor there too. Arrows call `onMove` and Enter activates the current cell. Optional `onWheel` receives the signed row delta. Omit it to allow a scrollable ancestor to handle the wheel.

Enable [pointer input](widgets.md#enable-mouse-input) on the host and pass `{pointer:true}` to `runView`. In the render callback, pass your frame and handlers to the surface.

```jsx
<surface id="map" frame={frame} focusable onKey={navigate}
  onPointer={event => {
    if (event.action === 'wheel') return false
    selectCell(event.col, event.row)
  }} />
```

The handler receives a `SurfacePointerEvent` exported by `@lowtolerance/taf`. Its `col` and `row` are zero-based offsets from the frame origin, even if the top or left edge is clipped. For example, screen cell (14,9) on a frame starting at (10,6) selects (4,3). A wide glyph occupies two addressable cells. Hidden cells and layout space beyond the frame cannot be picked.

- `action:'click'` requires a primary press and release on the same cell. It carries `button:0` and `deltaRows:0`.
- `action:'wheel'` carries `button:null` and `deltaRows:-1` for up or `1` for down. The wheel leaves focus in place.
- Both include `type:'pointer'`, the surface ID in `target`, zero-based `screenCol` and `screenRow`, and boolean `shift`, `ctrl` and `alt`.

TAF awaits the handler. Returning nothing or `true` handles the gesture. Returning `false` declines a click or lets a wheel step reach `onScroll`. A surface with `onPointer` receives gestures directly without a synthetic Enter. Add `focusable` and an `onKey` handler for keyboard access. A surface without either pointer handler keeps its existing behavior. Right-click and drag have no default action.

## Drag across a surface

Give the surface a stable ID and enable `pointer:true`. Import `Surface` and `Text` alongside `Row` and `Column` from `@lowtolerance/taf`. These aliases and the lowercase elements share the same layout and input behavior.

```jsx
<Surface id="selection" frame={frame} focusable onKey={keyboard}
  onPointer={e => {
    if (e.action === 'wheel') return false
    select(e.col, e.row)
  }}
  onDrag={e => {
    if (e.action === 'end' && inside(e.col, e.row))
      selectRange(e.startCol, e.startRow, e.col, e.row)
  }}
  describe={describeSelection} />
```

Primary movement captures the gesture for the pressed surface. Moving across another control cannot activate it. A stationary press and release is still a single click. The separate `onDrag` callback receives a `SurfaceDragEvent` and may be asynchronous.

- `action` is `move` or `end`. The first report can be an end when only the endpoints arrive. Returning to the start after a move still counts as a drag.
- `startCol` and `startRow` identify the pressed cell. `previousCol` and `previousRow` give the preceding point, initially the press. Draw a segment from there to `col` and `row` when intermediate moves are combined.
- Local coordinates are zero-based from the logical frame origin. During capture they can be negative or exceed the frame. Check or clip before indexing. `screenCol` and `screenRow` stay on screen.
- `target` is the original ID. `button` is zero. Shift, Alt and Ctrl have the same boolean fields as a click.

Use `context.drag` in a render callback or `view.drag` on a pointer controller for a temporary preview. Commit a reversible change on `end`. A key, resize, changed source bounds, modal takeover, loss of capture or input handoff clears the preview without an end. Keys still reach their normal handlers. Keep the capture geometry stable until release and provide a keyboard alternative.

## TinyCode

Run `npm run tinycode` in a terminal at least 66 columns by 22 rows. The gallery shows a still from each sketch. The player draws one 64×18 surface inside a JSX frame.

| Key | Action |
| --- | --- |
| Arrows, Enter | Select and play a sketch in the gallery |
| Space, Left, Right | Pause or resume, step backward or forward one logical frame |
| S | Inspect the literal source from the gallery or player. Escape returns to the same view. |
| N, R | Play the next sketch or restart this one |
| L | Switch between 20 and 5 frames per second |
| Escape or Q | Return one level, or quit from the gallery |

### Add a trusted local sketch

Add an entry to the array in [demos.js](../examples/tinycode/demos.js). For example, this dot traces an ellipse once per loop.

```js
defineDemo({
  name: 'Orbit',
  credit: 'Example',
  draw({p, S, C, a}) {p(31+25*C(a),8+7*S(a),'*',14)},
})
```

Restart the example to see it. Keep this file as plain JavaScript. The gallery reads the exact method body with `Function.prototype.toString` for display and scoring. Every space, comment and line break inside the braces counts toward the 140 UTF-8 bytes, after normalizing line endings to LF. The wrapper, name and credit are excluded.

| Input | Meaning |
| --- | --- |
| `w`, `h` | Stage dimensions of 64 and 18 |
| `f`, `t`, `a` | Frame 0–159, seconds `f/20` and angle `2πf/160` |
| `S`, `C` | Sine and cosine in radians |
| `p(x,y,glyph,fg,bg=0)` | Plot a printable CP437 glyph at rounded coordinates. Foreground is 0–15, background 0–7, in ANSI palette order. The last write to a cell wins. |

Every frame starts blank. Coordinate overflow clips to the stage. All calls including clipped plots count toward the 2,048-plot limit. Use only frame inputs for motion. The player skips late ticks, waits for input when paused or too small, and samples every fourth frame at 5 fps. Both rates preserve the eight-second loop. Source inspection suspends the player through `ui.push`.

**Only run reviewed sketches.** These functions execute as ordinary JavaScript with the privileges of the process. Byte and plot limits do not provide isolation or bound execution time. The app never evaluates text from a user or a file as a program.

## Development checks

Run `npm ci` once to install the pinned TypeScript development dependency. Edit the JSX sources and run `npm run build:jsx` to regenerate the JavaScript siblings. Commit both together. `npm run check:jsx` detects stale output. The generated examples use ESM and the automatic production transform.

`npm test` covers the original example, recorded screens and bytes, layout, JSX, frame rendering, player timing and gallery navigation. Compiler checks require the development dependencies. SQLite tests require a Node build with SQLite authorization support. `npm run check:package` packs the current tree, installs the tarball offline into a temporary consumer and exercises both transforms and the compiled examples. It never publishes.
