# Interactive views

[Browse reusable JSX widgets](../examples/widgets/README.md) for source files, live demos and import instructions.

TAF 0.3 adds [forms, tables, the multiline editor and themes](data-entry.md) to these 0.2 controls. Existing apps can keep their original view loops.

Run `npm run checklist` in a 52×16 or larger terminal. [Checklist](../examples/checklist/app.jsx) builds the whole screen from one tree. Try selecting a task, pressing Tab to reach Actions and choosing Delete. Tab now cycles between Cancel and OK. Escape closes the dialog and returns focus to Actions.

## Start a view

Use `run` for a local terminal, or call `runView` inside an existing `runApp` application. Both take a synchronous render function. A render creates a new tree. The controller keeps focus, selections and edits across draws. Store your application data outside the render function, once per session.

```jsx
import { runView, Panel, Column, Input, Button, Status } from '@lowtolerance/taf'

export function greet(ui) {
  let name = ''
  return runView(ui, ({ exit, confirm }) =>
    <Panel title="Guest book" center w={34} padding={1}>
      <Column gap={1}>
        <Input id="name" placeholder="Name" maxLength={24}
               onChange={e => { name = e.value }} />
        <Button disabled={!name.trim()} onActivate={async () => {
          if (await confirm('Sign the book?')) exit(name.trim())
        }}>Sign</Button>
        <Status align="center">Tab to move   Esc to cancel</Status>
      </Column>
    </Panel>,
    { onKey({ key }, { exit }) { if (key.name === 'escape') exit(null) } }
  )
}
```

See [JSX setup](views.md) for the automatic transform. The named exports are aliases for intrinsic tag names. `<Button>OK</Button>`, `<button>OK</button>` and `createElement('button', null, 'OK')` produce the same node. The package also exports the TypeScript types for the tree, widget props and handlers.

| API | What it owns |
| --- | --- |
| `await run(render, options?)` | A local TTY, one session and the view loop. Restores the terminal on exit and returns undefined on disconnect. |
| `await runView(ui, render, options?)` | One loop on a host-supplied app view. Redraws after input, resize, invalidation or an optional idle timeout. Returns the first value passed to `exit`. Disconnects and handler failures propagate to the host. |
| `createView(options?)` | An independent controller for a manual loop. It never reads from a session or flushes the screen. |
| `draw(screen, tree, bounds?)` | A stateless picture using current props or defaults. Preserves the cursor and ignores events. |

The render context has live `cols`, `rows`, `focused`, `focus(id)`, `invalidate()`, `confirm(message, options?)` and `exit(value?)`. During render, focus describes the last mounted tree. Use `focusStyle` to highlight the active widget on the first frame. Call `focus` and `exit` in handlers. Options include `initialFocus`, `onKey(event, context)`, `onResize(context)`, `tickMs` and `clear` (true by default). Set `clear:false` for overlays that repaint their entire region. Resize always triggers a fresh layout.

## Redraw when data changes

Capture the render context's `invalidate` function and call it after an external update. For example, a chat feed can update the latest message while the user types. Subscribe once per session and remove the listener on exit.

```js
import { createElement as h, runView } from '@lowtolerance/taf'

export async function chat(ui, feed) {
  let latest = 'Waiting for messages'
  let redraw
  function receive(message) {
    latest = message
    redraw?.()
  }
  feed.on('message', receive)
  try {
    return await runView(ui, ({invalidate}) => {
      redraw = invalidate
      return h('column', null,
        h('text', null, latest),
        h('input', {id:'draft', placeholder:'Type a message'}))
    }, {onKey({key}, {exit}) { if (key.name === 'escape') exit() }})
  } finally {
    feed.off('message', receive)
  }
}
```

Synchronous requests coalesce into one redraw. If `onFocus` or `onBlur` changes a hint during a draw, call `invalidate()` to repaint it after the current frame finishes. For requests made during a draw, `runView` yields to Node's event loop before repainting so timers and other sessions can run. Calling `invalidate()` on every draw still wastes CPU.

The view keeps its pending key read. A parent waiting on a handler or child repaints when it resumes. Calls after exit have no effect. `screen.invalidate()` serves a different purpose. It forces a full repaint on the next flush.

For a clock or a spectator view that polls state, pass `{tickMs: 1000}` as the last argument to `runView` or `run`. The view redraws after one second without input. A key or resize redraws immediately and starts a fresh wait. Set an integer from 1 through 2,147,483,647 milliseconds. Omit the option to wait indefinitely. Neither refresh mechanism synthesizes key events.

TAF sessions implement timeouts and cancellation. A custom host should implement `key(ms, signal)` so that a timeout returns `null` and an aborted signal releases a pending read. The host owns its clock.

## Layout in terminal cells

```jsx
<column padding={1} gap={1}>
  <text>Inbox</text>
  <row grow={1} gap={2}>
    <list w={20} items={folders} />
    <box grow={1} title="Preview"><text>{message}</text></box>
  </row>
  <status bg={1}>F1 Help</status>
</column>
```

- `row` lays children out left to right. `column` lays them out top to bottom. Fragments and function components expand before measurement. Adjacent literals form a single text run. Sizes are whole cells, including borders and padding.
- `w` and `h` specify dimensions. Along the layout axis, children normally take their intrinsic size, such as the display width of a label or one row per list item. Positive integer `grow` weights divide the remaining cells. A flexible child starts at zero, or at its explicit size if supplied. For a scrolling list between two fixed lines, use `grow={1}` on the list.
- `gap` reserves cells between siblings. `padding` insets all four sides of a row, column or box. `justify` positions unused space along the layout axis. `align` positions children across it. Both accept `start`, `center` and `end`. Justification defaults to start. Alignment defaults to `stretch` for children without a cross-axis size.
- At the root and inside a `box`, children retain absolute placement and sibling paint order. A `Panel` is a `box`. Put a row or column inside it to arrange multiple controls. `center` in absolute placement centers an explicit or measured rectangle and clamps it to its parent. Within a row or column, `x` and `y` offset content inside the assigned slot.
- Surplus content clips to its slot and enclosing bounds. Fixed sizes do not shrink. Give long text a flexible slot or choose a compact tree based on `cols` and `rows`. Literal labels use the existing terminal cell width rules and never parse ANSI or markup.

## Focus and events

Give each stateful control a unique, stable string `id` if the tree can change. Otherwise TAF uses its structural position, prefixed with the reserved character `@`. JSX keys identify [component instances](components.md) independently of widget IDs. Use [focus scopes](focus.md) to remember a group’s last control. A control keeps its state while its id and element type stay mounted. Removing a control discards its local state. Controlled values can outlive a control.

1. The first enabled, visible control receives focus unless `initialFocus` names another eligible control. Tab and Shift+Tab wrap in tree order. Disabled subtrees, fully clipped controls, empty lists and lists with no enabled options are skipped. A custom text, box, surface, row or column can opt in with `focusable`.
2. Keys travel from the root to the focused element through `onKeyCapture`, then back up through `onKey`. The event exposes `key`, `target` and `currentTarget` ids for routing. Inspect `key.name`, `key.ch` and `key.ctrl`. Shift+Tab decodes as `backtab`. A virtual host can also send `{ name:'tab', shift:true }`.
3. `event.stopPropagation()` skips further routing. `event.preventDefault()` cancels automatic traversal and widget behavior. Changing focus in a handler also prevents the key from activating a control. The options-level `onKey` gets unhandled keys, making it suitable for Escape and application shortcuts.
4. Widgets notify their own `onChange` or `onActivate` callbacks with `{ type, target, key, value }`. For menu items, the item's `action` follows `onActivate`. Key, action and change handlers can be async. Await every modal or child app before returning.
5. `onBlur` and `onFocus` are synchronous notifications with `{ type, target, relatedTarget }`. They run in that order on a focus transition. Avoid changing focus inside a focus notification.

`await confirm(ui, message, {title})` and the render context's `await confirm(message, {title})` open a child via `ui.push`. The child owns input until it returns. Cancel is selected initially. Escape returns false. The message wraps to fit. If it cannot fit, only resize and Escape are available. A custom dialog can use its own `runView` in a child app.

## Widgets

| Element | Keyboard and value |
| --- | --- |
| `button` | Enter or Space activates. Supply literal children or `label`. |
| `checkbox` | Enter or Space toggles a boolean and fires `onChange`. Use `checked` or `defaultChecked`. |
| `input` | Single-line `value` or `defaultValue`. Left, Right, Home, End, Backspace and Delete edit by code point. Enter activates with the current string. Supports `placeholder`, `maxLength` in code points, horizontal scrolling and `password` masking. |
| `list`, `menu` | Up, Down, Home, End, Page Up and Page Down move selection. Enter activates. Both events give a zero-based item index. |
| `tabs` | Left, Right, Home and End select a tab. Enter activates. Render the corresponding content in your tree. |
| `progress` | A passive bar with finite `value` clamped to the range 0–1. |
| `status` | One filled row of literal text. Supports `align` just like text. |

Lists, menus and tabs accept `items` containing strings or `{label, disabled?, action?}`. Use `selected` or `defaultSelected` for their index. With a controlled prop such as `value`, `checked` or `selected`, update app state in `onChange` to retain the edit on the next render. A default is used only on first mount.

Use `fg`, `bg` and `at` on any element. `focusStyle` overrides the default reverse-video highlight. `selectedStyle` styles the selected list, menu or tab item while unfocused. Password masking affects display only. The application and its handlers still receive the original input.

## Pointer and modal input

### Enable mouse input

In 1.3.0, both the host and the application opt in. Keep keyboard commands available on every path.

```js
import { createElement as h, runView } from '@lowtolerance/taf'

export default function app(ui) {
  return runView(ui, ({exit}) =>
    h('menu', {items:['Read','Back'], onActivate:({value}) => exit(value)}),
    {pointer:true})
}
```

The web preview handles cell coordinates automatically. For a local TTY, TAF infers SGR support from familiar terminal names such as xterm, screen and tmux or the Windows Terminal session marker. Override with `taf start src/app.js --mouse none`, `--mouse sgr` or `--mouse legacy`. An unknown terminal defaults to keyboard input. An app that omits `pointer:true` never requests tracking. A confirmation inherits its parent's setting unless overridden.

| Host | Setting |
| --- | --- |
| SSH, Telnet or an xterm-style WebSocket | After checking the caller's settings, use `new TerminalSession(transport, {mouse:'sgr'})` for normal button reports (1000) with SGR coordinates (1006). It also accepts three-byte replies. WebSocket clients forward terminal data in the existing text channel. |
| Classic byte client | Use `{mouse:'legacy'}` for mode 1000 alone. Coordinates use one byte each, through column 223. Preserve the raw bytes even with CP437. This protocol reports a release without a button ID. |
| Virtual cell host | Use `{mouse:true}`. When a snapshot has a `pointerRevision`, echo that value as `revision` in `transport.emit('pointer', event)` or `MemoryTransport.send(event)`. Map to cells on the actual displayed grid. |
| Unsupported or disabled | Omit the grant or set `{mouse:false}`. An explicit byte session setting overrides `caps.mouse`. An injected custom key decoder keeps its keyboard path and cannot be combined with terminal mouse reporting. |

The host chooses a protocol per caller. Encoding and remote terminal names alone do not enable it. TAF sends no probes and never requests continuous movement. Raw doors and binary transfers pause tracking. The next participating redraw restores it. The same bounded queue, backpressure and single pending read apply throughout. TAF discards reports that carry a previous dialog or grid revision. Always preserve the original frame token. Byte terminals have no frame ID, so TAF can only stamp reports from the first Escape it receives.

### Manual view loops

Use `const reader = ui.openPointer?.()` once inside `runApp`. If it returns undefined, use `ui.flush()` and `ui.key()`. Otherwise draw a `createView({pointer:true})` controller, call `reader.flush(view.revision)` and await `reader.read(timeoutMs, signal)`. Dispatch `event.key` for `kind:'key'` or the whole event for `kind:'pointer'`. A timeout or superseded layout can yield null. Call `reader.close()` in a finally block before returning to `ui.key()` or allowing a live upgrade. A manual controller must call `view.invalidatePointer()` before child apps, transfers or replacing a target under the same ID. The managed loop handles child and transfer boundaries automatically.

For a custom host that already owns its input loop, dispatch reports to the controller directly. It shares the layout, clipping, focus and widget state used by keyboard dispatch.

```js
import { createElement as h, createView } from '@lowtolerance/taf'
import { Screen } from '@lowtolerance/taf/term/screen'

const view = createView({pointer:true})
const screen = new Screen(40, 8)
const lines = ['First line', 'Second line', 'Last line']
let top = 0
function draw() {
  view.draw(screen, h('box', {id:'reader', modal:true, title:'Read'},
    h('column', {
      id:'page', focusable:true,
      onScroll({deltaRows}) {
        const next = Math.max(0, Math.min(lines.length - 1, top + deltaRows))
        if (next === top) return false
        top = next
        return true
      }
    }, h('text', null, lines[top]))))
}
draw()
async function handle(event) {
  if (event.kind === 'pointer') await view.dispatchPointer(event)
  else if (event.kind === 'key') await view.dispatch(event.key)
  draw()
}
```

Await one dispatch at a time. For a pointer report, use zero-based integer `col` and `row`, `kind:'pointer'`, boolean `ctrl`, `alt`, `shift` and the `view.revision` associated with the represented frame. Stamp byte reports at the start of the sequence. Preserve the original revision through queueing. Never restamp a delayed event on delivery.

| Report | Behavior |
| --- | --- |
| `action:'press'`, `button:0`, `deltaRows:0` | Focus the topmost eligible control. An input or editor also places the caret in the painted viewport. |
| `action:'release'`, same primary button and part | Button and checkbox use Enter. Menu selects and activates. List and table select on the first click and activate an already selected row. A sortable header uses Space. Tabs select. |
| `action:'wheel'`, `button:null`, `deltaRows:1` or `-1` | Scroll down or up one step at the pointer without changing focus. A list or table moves selection without wrapping. An unfocused editor scrolls its viewport. |

An ordinary redraw with the same targets preserves a held press. A new modal, resize, changed bounds, intervening key, mismatched release or explicit `view.invalidatePointer()` cancels it. After invalidation draw a fresh frame before accepting new reports. Invalidate explicitly when replacing a command or data set under unchanged IDs and geometry, switching input owners or crossing raw/binary mode. Secondary buttons, drags and horizontal wheels have no default action.

### Captured primary motion

A managed view with an active [drag surface](views.md#drag-across-a-surface) requests button-motion tracking (1002) for SGR hosts. Other views continue to use 1000. Legacy terminals stay on 1000 and can supply endpoints. A cell snapshot advertises `pointerDrag:true` only when enabled. For that frame a host can send `move` or `cancel` with button 0, deltaRows 0 and the same coordinates, modifiers and revision fields as a press. Use the last valid cell for a lost capture. The preview maps a primary touch to the same path. Motion bursts retain the first and latest queued positions when possible, with discrete input taking priority.

For a typed manual loop use `const reader = ui.openPointer?.({drag:true})` and call `reader.flush(view.revision, {drag:view.dragEnabled})`. The returned reader accepts the same key events and adds `DragPointerInput` to its possible pointer reports. The no-argument reader keeps its 1.3 contract. For a standalone SGR decoder use `{pointer:'sgr',drag:true}` and manage the terminal modes in the host.

**Modal scope.** Set `modal:true` and a stable `id` on a box, row, column or form. Draw the active dialog last. The last modal in paint order owns pointer hits, Tab, Backtab, programmatic focus, key routing and scrolling. A disabled or fully clipped dialog still blocks the background. Handle Escape on the modal itself. Background ancestors and the view-wide key fallback stay inactive. Removing a modal restores the previous eligible focus. These rules also work with keyboard-only controllers.

**Nested scrolling.** Give a container `onScroll({target,currentTarget,deltaRows})`. Return true when the viewport moved, false at an edge. Requests travel from the hit or focused widget toward the enclosing containers, stopping at the first consumer or modal boundary. Up and Down follow this chain inside a configured scroll region. Elsewhere keyboard wrapping is unchanged. Set `focusable:true` on custom scroll regions without a focusable child.

For a map or canvas, use [surface onPointer](views.md#pick-a-surface-cell) to receive the exact local cell and screen position on a primary click or wheel step. The handler runs directly, without a synthetic key.

For standard widgets, clicks and wheel steps use the normal key capture and bubble paths before applying defaults. Direct selection uses the corresponding navigation direction. A menu activation routes Enter separately. Use `preventDefault()` to cancel or `stopPropagation()` to keep a step inside the target. Form validation and callbacks run through the keyboard path.

## Timelines and transitions

Run `npm run animation` from this checkout. In the [friends demo](../examples/animation/app.js), press Enter during a wipe to change Finch's status, R to replay, M to change motion mode and Q to exit. The button remains available while the neighboring panel moves.

### Declare a timeline

`Timeline` groups targets without adding a layout box. This wipe reveals the panel over 240 ms. At 120 ms the label begins moving within its slot. The timeline finishes at 280 ms, even if a slow client skips intermediate frames.

```jsx
import { Timeline, Panel, runView } from '@lowtolerance/taf'

const reveal = {
  id: 'arrival',
  tracks: [
    {target:'friends', transition:'wipe', durationMs:240},
    {target:'label', property:'x', from:-4, to:0, atMs:120, durationMs:160, easing:'easeOut'}
  ],
  markers: [{name:'revealed', atMs:280}]
}

export default function app(ui) {
  let revision = 0
  return runView(ui, () =>
    <Timeline spec={reveal} revision={revision}>
      <Panel id="friends" title="Friends" w={32} h={4}>
        <text id="label">Finch is online</text>
      </Panel>
    </Timeline>, {
      motion: {fps:20, mode:'full'},
      onKey({key}, ctx) {
        if (key.name === 'enter') revision++
        if (key.name === 'escape') ctx.exit()
      }
    })
}
```

Use unique timeline IDs within each view and explicit target IDs inside the wrapper. Ordinary rerenders preserve the compiled tracks and playhead. Change `revision` when replacing the specification or replaying it. An unmounted wrapper cancels its player. A stateless `draw()` shows the underlying tree without playback.

### Drive playback from an event

For an imperative equivalent, render the same named targets without the wrapper. Call `const handle = ctx.motion.play(reveal)` in the event handler. The same controller is available as `view.motion` on a manual `createView()`. Playing the same imperative ID again cancels the previous playback. An absent target on the next draw retires that timeline. Use `motion.remove(id)` to release an imperative timeline, including its final styling. For a declarative timeline, use `motion.get(id)` to control the mounted player.

- Handles expose `pause()`, `resume()`, `seek(ms)`, `reverse()`, `setRate(positiveSpeed)`, `finish()` and `cancel()`. Read `status`, `positionMs` and single-pass `durationMs`. Completion holds the directional endpoint. Cancellation restores the base tree. The `finished` promise resolves once to `'finished'` or `'cancelled'`.
- **Return from the handler immediately.** The view awaits its event handler before drawing again. Waiting for `handle.finished` inside that handler would prevent playback from advancing. Commit navigation and data changes independently of visual cues.
- Manual loops clear or repaint their own drawing area, draw the view, flush once and use `view.nextUpdateIn()` for the next cosmetic deadline. Call `view.motion.dispose()` when done. `runView` handles this automatically. With `clear:false`, supply an opaque background or repaint the exposed cells.
- For custom drawing, `createTimeline(reveal, {now, onMarker})` starts a standalone player. Call `sample()` to obtain an array of `{target, property, value}` records and `nextUpdateIn(fps)` for a delay in milliseconds. Pass a monotonic `now` in milliseconds for deterministic playback. The player owns no timers, input or transport.

### Track rules

See [the animation toolkit](animation.md) for nested groups, sprite and ANSI assets, optional sound and developer controls.

| Field | Behavior |
| --- | --- |
| `atMs`, `durationMs` | Nonnegative integer milliseconds. Start defaults to zero. Equal offsets run in parallel. Use a prior end time to sequence tracks. Each channel holds its initial and final values outside its interval. |
| `property` | `x` and `y` add whole-cell offsets. `fg` and `bg` interpolate RGB or step palette colors. `frame` selects an index in a surface's `frames` array. Its required `frame` supplies static content and intrinsic size. |
| `from`, `to` or `keyframes` | Provide two endpoints or 2–128 increasing `{atMs, value}` points spanning local time zero through the duration. Easing applies per segment. Choose `linear`, `easeIn`, `easeOut`, `easeInOut` or the [1.4 curves](animation.md#compose-a-scene) including `hold`. |
| `transition` | Choose `wipe`, `slide`, `wipeDown`, `slideDown`, `dissolve` (1.4) or `cut` in place of a property. Wipes reveal stationary content. Slides move it into place. Both enter from the left by default or from the top with the downward variant. Cut reveals at the offset. Earlier layers show through. For two-scene replacement on a surface, supply an outgoing snapshot. |
| `repeat` or `loop` | Use a count of additional passes or `loop:true`. A zero-length timeline cannot repeat. Reverse motion wraps across zero on loops. |
| `markers` | Up to 256 named positive offsets per pass. Use a synchronous `onMarker(name)` on the wrapper or as a playback option. Forward crossings fire once per pass in time and declaration order. Seeking is silent. A large jump delivers at most 16 cues per sample and the view caps delivery at 16 per draw. |

### Replace a scene

Import `createReveal` and `createPulse` from `@lowtolerance/taf/ui/effects` for reusable timeline specs. For example, `createReveal({id:'open',targets:['pane'],transition:'slideDown'},motion)` picks a downward wipe at five frames per second or less. It cuts immediately if no intermediate frame fits. `createPulse({id:'ping',targets:['notice'],base:7,accent:11},motion)` briefly highlights a label before restoring its color. Pass the current motion controller when creating each spec to respect the effective cadence and mode.

Keep a detached snapshot of the outgoing panel and render the new scene into a separate screen. Use a single surface to avoid mounting both sets of controls. The same track works with `motion.play(spec)`.

```jsx
const spec = {id:'switch', tracks:[
  {target:'pane', transition:'slide', durationMs:240}
]}

<Timeline spec={spec} revision={changeId}>
  <surface id="pane" frame={current} outgoingFrame={previous} />
</Timeline>
```

The wipe replaces columns left to right. The slide pushes the prior scene to the right as the new scene enters from the left. A cut switches at its track offset. A size change, cancellation, reduced motion or disabled motion settles on the incoming frame. Each surface remains subject to layout and parent clipping. A snapshot owns no interactive controls. Keep destination focus, input and announcements outside the decorative layer. Never capture secrets or carry snapshots between callers. Drop the prior frame on completion or disposal, and use a fresh revision for the next change.

Manual renderers can sample a transition track from `createTimeline` and pass its numeric value to the same compositor.

```js
import { composeTransition } from '@lowtolerance/taf/ui/transition'

const frame = composeTransition(previous, current, progress, {transition:'slide', mode:'full'})
```

Progress ranges from 0 to 1. A manual cut switches at 1. The result is a detached snapshot. On interruption it can serve as the next outgoing frame. Each call copies one incoming panel's worth of cells, capped at 262,144 cells. Use panel-sized sources even if the visible area is smaller. No timer, reader or extra flush is involved.

Run `node scripts/bench-transition.js` from the checkout to measure composition, restore and ANSI encoding at 80×25 and 132×43. The script reports elapsed percentiles and total encoded bytes for 400 frames per case after warmup. These local measurements exclude transport, client rendering and input latency.

### Input, lifecycle and limits

The view uses one pending input read and one cosmetic wake for marquees and timelines. Animation preserves the idle deadline. Input quiet time freezes the timeline. A pushed child in `runApp` suspends the parent player. A fully clipped group sleeps until at least one target's layout slot is visible. A blocked built-in session waits for drain before a cosmetic redraw. Independent input and data refreshes still run.

Motion follows ancestor clipping and sibling paint order. The focused control and its ancestors stay at their destination so the caret remains visible. Pointer-enabled manual views reject stale reports and block clicks through unrevealed transition cells. A held press on a stationary control can survive unrelated motion. A geometry change to the pressed control, including a focus change that snaps it into place, can require another click.

Set `motion.mode` at construction or call `motion.setMode('reduced')` or `motion.setMode('off')`. Both settle current playback, show static view content and suppress automatic marquee movement. Returning to `'full'` allows new playback. Provide a way to read important overflow text without scrolling.

`motion.fps` defaults to 20 (range 1–60). Built-in sessions cap the requested cadence at 5 for CP437 and scale cell sessions by a target of 40,000 snapshot cells per second. Input, final endpoints and required redraws can occur sooner. `motion.maxTracks` defaults to 64 (range 1–64) across registered players. Overlapping tracks on the same channel and competing timelines writing the same target property are rejected. Use `motion.maxCompositeCells` to lower the snapshot budget below one visible viewport. Zero cuts all replacements. A resize mismatch or budget cut leaves the destination visible until its timeline is replaced. Other tracks, timing and markers continue. These controls limit scheduled work. Enforced byte and CPU budgets, automatic scene capture and live-generation integration remain open for later increments.

## Manual loops and tests

```js
import { createView, createElement as h } from '@lowtolerance/taf'
import { Screen } from '@lowtolerance/taf/term/screen'

const screen = new Screen(20, 3)
const view = createView()
const menu = h('menu', { id:'files', items:['Read', 'Write'] })
view.draw(screen, menu)
await view.dispatch({ name:'down' })
view.draw(screen, menu)
console.log(view.focused, screen.ch.slice(20, 40).join('').trim()) // files > Write
```

Use one controller per app instance. Call `view.dispose()` when finished to release component effects, pointer capture and motion resources. `view.draw(screen, tree, bounds?)` updates the back buffer and cursor. Clear any old content you own first. Call `view.focus(id)`, `view.next()` or `view.previous()` to move focus. Await `view.dispatch(key)` before drawing again. It resolves to true for consumed keys. The controller's `onKey(event)` and `onResize(key)` options receive no render context. See the session tests in `test/ui/session.test.js` in the checkout for examples using memory transports.

### Horizontal text overflow

Interactive views automatically marquee overflowing `text`, `status`, and
`formError` lines, plus the focused list/menu selection and focused table's
selected row. The field stays still for one second, advances one terminal cell
every 150 ms, holds at the end, then restarts. List selection markers and table
headers stay fixed. Inputs keep their existing caret-controlled viewport.

Use `overflow: 'clip'` to preserve the prior clipping behavior, or
`overflow: 'ellipsis'` for a stationary truncated label. Set
`overflow: 'scroll'` explicitly on a list or table (or individual table column)
to animate all overflowing visible values, not only the focused selection.
Tabs do not scroll their labels. Text uses the framework's existing literal
text and style rules; embedded terminal control codes are not interpreted.

`runView` handles idle updates automatically without replacing the pending key read.
Marquee frames reuse the current tree. Input, idle ticks and explicit
invalidations rebuild it. Animation never resets the idle deadline.
For applications managing their own loop, use the delay returned by
`view.nextUpdateIn()` (undefined if no visible marquee needs an update).
For example:

```js
for (;;) {
  screen.clear()
  view.draw(screen, render())
  ui.flush()
  const key = await ui.key(view.nextUpdateIn())
  if (!key) continue // timeout: redraw, do not dispatch as a key
  await view.dispatch(key)
}
```

The stateless `draw()` API has no animation clock and does not take input
ownership; explicit scroll displays its first window. No timer survives a
screen exit or needs to be stopped by the application.

### Pause decorative animation during input

In 1.1, pass `quietMs` to freeze the render context's `animationMs` after each
non-resize key. It defaults to zero for existing views. The clock resumes
without jumping forward through the pause. It never schedules frames itself.

```js
await runView(ui, ({animationMs}) =>
  h('text', null, 'Waiting ' + '.'.repeat(Math.floor(animationMs / 250) % 4)),
  {quietMs: 500, tickMs: 250, onKey: ({key}, ctx) => {
    if (key.name === 'escape') ctx.exit()
  }})
```

For imperative loops, import `createAnimationClock` from the package root.
Create one per caller. Call `clock.input()` for each user key and sample
`clock.time()` in milliseconds for decorative art. The standalone default
is 500 ms. `clock.remaining()` gives the delay until motion resumes. Both APIs
accept a monotonic `now` function for testing. Host timers remain independent.
Keep required data updates on their own deadlines or use `invalidate()`.
Use real application time for gameplay and expiry. The clock does not reduce
drawing cost by itself. Reuse cached art while its phase is unchanged.

### Responsive input and bounded dispatch

`runView` gives a settled input read priority over a simultaneous cosmetic
wake. It processes keys in order, including repeats. After 16 events or
8 ms of work, whichever comes first, it presents the frame and yields to
Node so timers, network I/O and other callers can run. The check happens
between events. A long synchronous handler can still block the event loop.

```js
await runView(ui, render, {
  maxKeysPerTurn: 8,
  maxTurnMs: 6,
  coalesceFrames: true,
  onFrame({durationMs, coalesced, yieldDue}) {
    if (coalesced) counts.skipped++
    if (yieldDue) counts.yields++
    counts.worstMs = Math.max(counts.worstMs, durationMs)
  }
})
```

By default every frame flushes. Opt into coalescing when only the newest
screen matters. The runtime still applies each key, rebuilds the tree and
updates focus. It may skip intermediate flushes while another event is
queued. Leave it disabled if the caller must see every intermediate frame.
Custom hosts can expose a live boolean `inputPending` getter. Without it,
all frames flush. The optional frame callback includes synchronous layout,
drawing and any flush work. Keep it cheap and do not log user input.

For manual loops, `createDispatchBudget(options)` accepts the same two
limits and an optional monotonic `now`. Call `begin()` at the start of a
burst and `spent()` once after each dispatched event. On true, flush,
await an event-loop turn and begin again. Keep a single input reader.
Use a separate deadline for required updates during sustained typing.
An idle tick resets after input and cannot substitute for that deadline.

### Retaining independent screen regions

Use `createRegions` for a screen you own. Supply non-overlapping integer
rectangles. Each builder returns a stateless tree in local coordinates.
The first render clears the screen and builds every region. Later renders
clear and rebuild only invalidated regions. The application owns its cursor,
focus, event handling and flush. A resize or restored grid rebuilds everything.

```js
import {createElement as h, createRegions} from '@lowtolerance/taf'

const layers = createRegions((cols, rows) => ({
  scene: {x:0, y:0, w:cols, h:rows-1, build:() => scenery()},
  line: {x:0, y:rows-1, w:cols, h:1, build:() => h('text', null, message)}
}))
layers.render(ui.screen)
ui.flush()
// Inside the existing key handler, after editing message
layers.invalidate('line')
if (layers.render(ui.screen)) ui.flush()
```

For this example require at least two rows. Calling `invalidate()` without
an ID forces a full layout. Use it after changing themes, replacing layout
or drawing an overlay directly. Avoid clearing the screen between partial
updates. Region rendering reduces application work. A cell transport still
gets a complete snapshot and a byte transport keeps its normal terminal diff.

### Measuring responsiveness

Pass `{diagnostics:true}` to TerminalSession. Read `session.diagnostics`
for a numeric snapshot of queue depth and high water, overflow count,
blocked writes, deferred flushes, flush attempts while writable and
input-to-flush samples (count, last and maximum in milliseconds). Each
sample starts at the oldest delivered event's arrival since the previous
writable flush and ends on entry to the next writable flush, even for an
unchanged frame. This includes queue wait and excludes transport/display
time. No raw keys, text or identifiers appear in the report. Diagnostics are
off by default. The queue holds 1024 waiting events by default. Size maxKeys
for the largest supported burst plus pending work. Overflow closes the
session and discards pending work. A larger queue can increase wait time.

From a source checkout with Python Playwright and Chromium installed,
run `python scripts/latency.py` (optionally set CHROMIUM_PATH). Compare the
same scripts on both revisions, same host, serially. The synthetic animated
preview exercises a text input and list navigation. Each scenario at each
size uses 100 sequential DOM key events followed by 128 rapid
events. Times run through the first animation-frame observation of the
matching canvas fallback text, including the synchronous painting work.
They exclude physical display and public network time. Investigate high
percentiles over multiple runs. Test the real host separately.

### Interrupting a scene replacement

Set `continueTransition` on a surface with an explicit `outgoingFrame` to restart from its most recent composite when replacing a timeline directly. Keep both timeline and target IDs stable. Change the revision for each replacement. Each participating surface may retain the prior and current blended snapshots while playing. Unmount to clear history when ownership changes. Use only for non-sensitive decoration.
