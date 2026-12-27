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
