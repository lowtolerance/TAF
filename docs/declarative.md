# Declarative components in 1.6

## C1 implementation audit

Reviewed TAF at 7626302, Nightline #93 at d452859 and DCC's sewer branch
at 483e63b. The examples below are adoption candidates. Downstream
repositories retain their current behavior.

| Recurring work | Existing source | C2 decision |
| --- | --- | --- |
| Mail scroll offsets, chat history, long articles | Nightline bbs/src/apps/mail.js, chat.js and taf-reader/view.js, TAF Kit document.jsx | Share the Kit block reader, createDocument, measure and Surface. Keep bookmarks in logical source units. |
| Inline styling and wrapping | Nightline bbs/src/ui/rich.js, DCC src/games/dcc/ui/hud.jsx, TAF Office rich.js | Accept literal runs and small opt-in dialects. Keep board markup, message cues and Office editing outside the renderer. |
| Command hints, keyboard and pointer actions | Nightline apps/monitor.js and mail.js, TAF ui/commands.js, command-menu.js and Kit actions.jsx | Share the ActionStrip layout and FocusScope. Invoke stable IDs through createCommands. |
| Blocking overlays | Studio app.jsx, Office dialogs.jsx, TAF view.js and pointer.js | Use the existing modal scope for focus restoration, keyboard isolation, pointer routing and plain semantics. Keep ctx.confirm for one-shot prompts. |
| Long lists and data tables | Nightline apps/lists.js, DCC ui/broadcast.jsx, TAF ui/list.js and table.js | Retain List and Table. Row selection, editing and sorting belong to separate data controls. |
| Split views and navigation | Kit split.jsx and navigation.jsx | Evaluate SplitPane, TreeView and MenuBar before adding any new workspace primitives. |

Each controller belongs to one caller and one independent reading position.
No component owns a transport, input loop, timer, permission policy or terminal
escape writer. Scope commands to a session and pass its abort signal for
asynchronous work. Only dispatch unhandled shortcuts from runView's onKey,
after editors and modals have had first refusal. A view redraw reflects
controller changes. Call ctx.invalidate() after an external append.

## C2 component contracts

Use the named exports of @lowtolerance/taf. In Studio press G four times
from Light Table for **Harbor Dispatch**. H opens Help, Escape closes it,
L follows the latest entry, A adds a report and Q exits. Use a narrow
viewport to expose More. Press A in Studio's own gallery controls for
the generated component reference. The four functions have intrinsic
set to null in the API index because they have no lowercase tag.

```jsx
const reader = createScrollReader('First watch\nSecond watch');
const commands = createCommands([{id:'log.end',key:'l',label:'Latest',
  run:()=>reader.follow(true)}]);

<Column w={cols} h={rows}>
  <RichText h={1} encoding={encoding} format="markdown">**Watch log**</RichText>
  <ScrollView id="log" grow={1} reader={reader} encoding={encoding} scrollbar />
  <CommandBar id="actions" commands={commands} onMore={openMenu} />
</Column>
```

- **ScrollView** takes a persistent reader and explicit dimensions or a
  container allocation. The reader accepts text, identified styled blocks
  and bounded cell frames with alt text. It pages visible content, supports
  find, anchor and restore, arrows, Home/End, paging, wheel and negotiated
  drag. End follows appends. Set contentWidth for horizontal panning.
  The optional rail estimates position by source block, avoiding a full
  reflow. Limits are 100,000 blocks, 8,388,608 text units, 8,192 per block,
  65,536 art cells and a 300 by 120 viewport.
- **RichText** is a passive viewport. Supply a height or grow allocation.
  The default accepts literal text or an array of strings and styled
  {text,fg,bg,at} spans. Markdown supports bold and inline code. ANSI
  recognizes reset, bold, normal intensity and basic foreground SGR colors.
  Unsupported controls become safe display characters. No raw control
  forwarding, link activation or HTML. Limit input to 8,192 UTF-16 units
  and 1,024 spans. Pass ctx.encoding to both text views for CP437 reflow.
- **CommandBar** takes a registry from @lowtolerance/taf/ui/commands.
  keep prioritizes IDs. Supply onMore to open a CommandMenu in a dialog.
  Below five columns even the compact button cannot fit. Keyboard dispatch
  remains available through the registry. No global bindings are installed.
- **Dialog** requires a stable id, title and onDismiss. Put it last in
  a Layer, provide a visible close action or menu and control open from the
  parent. Escape requests dismissal. Children may consume Escape first.
  The normal modal scope owns focus and blocks background actions.

Studio uses the public SDK in examples/dispatch/app.jsx. Kit DocumentView
and ActionStrip are compatibility adapters. Install Kit and core from this
same build. The 1.6 work branch still uses its inherited development package
version, so version strings alone cannot identify a compatible pair.

## C3 workspaces

The four new JSX functions share the core layout, input and semantic tree.
Kit re-exports the same TreeView, createTreeView and SplitPane. Existing Kit
imports and English and Spanish catalogs continue to work with matching core.

### Harbor Office

In Studio press G five times from Light Table. Send keys to the preview
or start the sample directly with `node src/dev/cli.js start examples/harbor-office/app.js`.
Right expands the port tree. Down chooses a port. Tab moves through the
divider, search field and grid. On a narrow screen F2 switches panes.
Use Enter from search to focus the grid. Left and Right choose columns,
Space cycles sort order, + and - adjust width and Enter shows berth details.
Escape clears details or leaves the sample.

### Controller ownership

Create state once per caller outside the render callback. See
[the sample](../examples/harbor-office/app.jsx) for the full layout.

```jsx
const grid = createDataGrid({
  rowKey:'id', rows:vessels,
  columns:[{key:'ship', label:'Ship'}, {key:'berth', label:'Berth', w:8}]
});
const tree = createTreeView([{id:'all', label:'Fleet', children:loadPorts}]);

<AppShell id="desk" w={cols} h={rows} sideWidth={size} onResize={setSize}
  showSidebar={browsing} header={<Text>Dock office</Text>}
  sidebar={bounds=><TreeView {...bounds} id="ports" tree={tree} />}>
  {bounds=><DataGrid {...bounds} id="ships" grid={grid}
    accessibleLabel="Vessels" query={search} resizable onActivate={inspectShip} />}
</AppShell>
```

- **TreeView** loads each branch on first expansion, supports retries and
  rejects duplicate IDs. Supply only authorized nodes. Limits are 4096 nodes
  and 32 levels below the roots. Use a new controller when permissions change.
- **SplitPane** accepts two children or render functions. The caller owns the
  preferred size. Arrows, Shift+arrows, Home, End and negotiated pointer drag
  adjust the focused divider. Temporary clamping leaves the preference intact.
- **AppShell** accepts dimensions up to 300 by 120. Header and footer reserve
  one row each. At two rows only the footer remains, at one row only the
  body remains. When both panes fit, onResize enables a divider. Omit it for
  a fixed sidebar. Below minSide + minMain + 1 only the selected pane renders.
  Bind showSidebar to a keyboard action. Keep shared state outside hidden panes.
- **DataGrid** uses Table for paging, visible cells, pointer interaction and
  sorting. Supply immutable rows with unique safe integer or nonempty string
  IDs. Call grid.replace(newRows) after changes. An invalid batch leaves
  current data intact. Selection follows the ID across replacements.
  Filtering hides the stored selection temporarily and highlights the first
  match until selection or activation. Callbacks receive id, row and original
  index. Do not retain indices across replacements.
- A changed query scans searchable fields. Sorting computes one permutation
  and inverse per active result set. Ordinary navigation reuses them. Limit
  inputs to 100,000 rows, 128 columns and 256 query characters. This is
  in-memory data with viewport rendering. Use a bounded page for remote data.
  Use searchable:false to exclude a displayed field from literal search.
  It is not an authorization control. Grid cells accept Table scalar values.
  grid.resize(columnIndex,width) sets a fixed width from 1 to 300 cells.

## C4 charts and meters

In the Studio sample gallery press G six times from Light Table. Select
**Charts and meters** and send Space to cycle line, column and bar modes.
The sample uses fixed synthetic data and requires no audio device.

```jsx
<Column w={cols} h={rows}>
  <Chart title="Response time" type="line" data={[22,31,null,18]} grow={1} />
  <Sparkline accessibleLabel="Trend" values={[22,31,25,18]} />
  <Meter accessibleLabel="Queue" value={7} max={12} warning={10} />
  <Waveform accessibleLabel="Input" samples={samples} h={4} />
</Column>
```

All four use the shared cell screen. Supply a height or grow allocation to
Chart and Waveform. Sparkline and Meter default to one row. The container
render callback receives the allocated size and the current text encoding.
Line charts use Braille on Unicode terminals and half blocks on CP437.
Sparklines use an ASCII intensity scale plus a full block on CP437.
The semantic reader receives numeric summaries independently of glyphs.

- Chart shares Office's renderer. Pass either data or up to eight series
  with name, values and optional color. Use equal lengths up to 4,096
  points per series. Labels, when supplied, must match that length. Null
  and undefined mark gaps. For axis calculations nonzero magnitudes must
  be between 1e-100 and 1e100. Office retains its document parser.
- Sparkline averages adjacent buckets when more than one value maps to a
  cell. It accepts up to 65,536 finite values with magnitude at most 1e100.
- Meter normalizes a bounded range to Progress. The fill is clamped and
  the accessible label includes the supplied value. warningFg defaults to 12.
- Waveform plots the minimum and maximum in each screen column using
  subcells. Supply up to 262,144 normalized samples, including Float32Array
  or Float64Array. Values outside [-1,1] clip visually. Supply bounded
  windows from the application. The component owns no timer or audio stream.

## C5 messages and presence

In Studio press G seven times from Light Table to open **Messages and
presence**. Send 1 for chat, 2 for online callers and 3 for alerts. Activate
the score invitation with Enter, then try F for fullscreen, P for PiP,
A to publish an update and X to revoke the stream. Escape closes the view.
The [sample](../examples/social/app.jsx) uses two local identities and a
fixed clock so Studio replay is deterministic. No network service is needed.

```jsx
const feed = createMessageFeed({limit:256});
const center = createNotificationCenter({now});
const unsubscribe = port.subscribe(topic, event => {
  if (event.kind === 'notice') center.push(event);
  else feed.append(event);
  invalidate();
});
const unwatch = port.watch(invalidate);

// Render one pane or compose them in a layout.
<MessageFeed id="chat" feed={feed} grow={1} encoding={ctx.encoding} />
<PresenceList id="people" source={port} onActivate={openProfile} />
<NotificationCenter id="alerts" center={center} />
<SpectatorView view={view} title="Score" w={32} h={6} />
```

- Allocate controllers once per viewer and channel. The host owns the port,
  clock, authorization, subscriptions, invalidation and lifetime. Subscribe
  once per topic. On teardown call unsubscribe(), unwatch(), view?.close(),
  feed.clear() and center.clear(). Close the port if this invocation owns it.
  Sweep the hub and invalidate after policy changes. Clear retained messages
  and notifications when access is withdrawn or identity changes.
- MessageFeed wraps ScrollView. Optional time is a display string. Home,
  Page Up, arrows, wheel and drag can leave follow mode. End or feed.latest()
  resumes it. Unread counts are capped at the retained history size. On
  eviction a surviving source anchor is preserved. Limits range from 1 to
  1,024 entries, default 256. Provide already authorized messages only.
- PresenceList requests an authorized snapshot on draw and again on activation.
  Only user and app are forwarded. Hosts still check permission for any action.
  Paginate snapshots larger than 4,096 rows at the host.
- NotificationCenter uses the same time base as the publisher (default
  performance.now). Invalidate at expiry or on host ticks. Expiry is checked
  on read, draw and activation. Enter or a click marks a notice read and
  invokes the optional callback once. Delete dismisses it. center.push
  returns a local ID for center.dismiss. The default limit is 64, maximum
  1,024. Capture a view token only in the host callback and call port.openView
  on acceptance. No invitation is opened by drawing a widget.
- SpectatorView reads the currently permitted, bounded public lines each
  draw. It cannot send game input or elevate access. The host chooses layout
  after a successful mode change, enforces any broadcast delay before
  publication and uses openView's invalidator to repaint after revocation.
  The [mail example](../examples/spectator/app.js) demonstrates returning
  from fullscreen without losing a draft.

## C6 games and cutscenes

The [Studio example](../examples/game/app.jsx) uses a caller-local map and
turn-based input. Press G eight times from Light Table. Enter skips the launch
sequence, arrows move the ship, R restarts and Q quits. Clicking steps toward
a cell. No mouse or graphics extension is required.

- **GameViewport** paints a dedicated createTilemap instance at its allocated
  size. Camera and sprite positions use world cells. onPick returns world x,
  y and the frontmost interactive sprite ID, if any. Supply an accessibleLabel
  that describes the current state. Never share a mutable map between views.
  For real-time games update state in the existing fixed-step simulation and
  supply a snapshot to the viewport. Painting never advances simulation time.
- **GameHUD** shows up to 16 numeric stats, one per row. Give each stat a name,
  value and optional positive max and fg. Short ASCII labels with enough space
  get a Meter alongside the numeric text. Allocate enough rows for all stats.
- **DialogueBox** wraps literal speaker and text content using RichText and the
  current encoding. A single row combines both. The app owns paging, decisions,
  input and story state. Keep choices outside the clipped text area.
- **Cutscene** accepts a decoded FrameSequence, unique id and accessibleLabel.
  It uses frameTrack and Timeline like the Harbor example. The timeline ID is
  the surface ID followed by `.playback`. Change revision to replay or replace
  a sequence, timing, markers or cue mappings. The existing motion policy uses
  a zero-based poster (default last frame) in reduced and plain modes. Keep
  essential instructions visible and allow keyboard advance without waiting
  for markers. Audio requires the host's existing audio service and grants.
