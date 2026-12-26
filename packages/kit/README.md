# TAF Kit

Build a terminal interface with JSX. The components share TAF's focus order, keyboard dispatch, semantic descriptions and pointer routing. Keep a separate set of controllers for each caller. Core has no dependency on the kit.

## Try Post

Run `npm ci --ignore-scripts` then `npm run post` in the framework checkout. For the browser preview use `npm run post:web`. [Post](example/post.jsx) uses synthetic letters and three updates. Nothing is sent, stored or fetched.

- At 40×13 or 80×25, press Down to read the second letter. F2 opens activity. Move through the updates, then press Escape to return to the same letter.
- Press P to pin the activity rail. The compact hint remains until the body has space for 80 columns of mail, one divider and 35 columns of activity. At 116 columns the rail appears. At 120 or more, Tab to the divider and use Left, Right, Shift+Left, Shift+Right, Home or End. A drag applies on release.
- Shrink and expand again. The rail keeps its preferred width and selected update. Tab and arrow keys reach every visible button. More or F10 opens the command menu, including hidden actions. Escape returns or exits the visit.

[Actions and rails](actions.md) describes sizing, focus, permissions and the reproducible compatibility fixture.

## Try the field guide

From the TAF source checkout, run `npm ci` and then `npm run kit:web`. Open the printed URL. For the compiled terminal app run `npm run kit`. These commands install the local development link offline. The [JSX source](example/app.jsx) and [compiled app](example/app.js) live together.

1. Expand Components and choose A first component. Keyboard users can press Down, Right, Right, Enter.
2. Drag the divider or Tab to it and press Left or Right. The chapter stays open at its current bookmark.
3. F10 opens the menu. Right switches to View. Choose Reset divider, or press Escape to cancel.
4. Tab to the page and use arrows or Page Down. Q quits from the main view.

The guide fits 36×12 and larger screens. Its state stays in memory for one visit. To change a kit component, edit its `.jsx` source and run `npm run build:jsx` in the checkout. The guide imports the kit's compiled public entry.

The archive includes a `taf.json` descriptor for the field guide. Use `--target 1.4.0` with `taf packages` and bind the compiled guide to `example.kit-guide`, entry `guide`, app version `0.2.0` and the approved archive digest. The kit library has its own package version.

## Compose a workspace

```jsx
import { runView } from '@lowtolerance/taf'
import { SplitPane, TreeView, DocumentView, createTreeView, createReader } from '@lowtolerance/taf-kit'

export default function notes(ui) {
  const index = createTreeView([{id:'one', label:'Draft'}, {id:'two', label:'Reply'}])
  const text = {one:'Welcome to the board.', two:'Thanks for having me.'}
  let width = 16
  let reader = createReader(text.one)
  return runView(ui, ({cols, rows, focused}) =>
    cols < 12 ? <text>Resize</text> :
    <SplitPane id="divider" size={width} w={cols} h={rows} focused={focused}
      onResize={next => { width = next }} minFirst={6} minSecond={5}>
      <TreeView id="notes" tree={index} grow={1}
        onActivate={({id}) => { reader = createReader(text[id]) }} />
      {({w,h}) => <DocumentView id="text" w={w} h={h} reader={reader} wrap="word" focused={focused} />}
    </SplitPane>,
    {pointer:true, onKey({key}, ctx) { if (key.name === 'escape') ctx.exit() }})
}
```

- [Menus and lazy trees](navigation.md) use host command registries, modal focus and per-caller child loaders.
- [DocumentView](document.md) supports search, word or grapheme wrapping, source bookmarks, described artwork and following live logs.
- `SplitPane` takes two children. Each can be a normal JSX child or a function receiving its allocated `{w,h}`. In plain JavaScript pass the pair in the `children` prop of `createElement(SplitPane, props)`.

### Resizing

Choose `axis="columns"` (default) or `axis="rows"`. Supply the actual width and height within the 300×120 grid limit, with at least three cells along the split. The divider uses one cell. The app owns the preferred first pane `size` and updates it in `onResize`. Minimums default to one. If they cannot both fit, each side still receives at least one cell. A temporary width clamp leaves the saved preference intact.

Pass the focused ID to highlight the handle. Tab to its stable ID. Arrows along the split move one cell, Shift moves five and Home or End jumps to a limit. A primary drag commits on release. A normal click focuses the divider. For a live position readout, use the render context's `drag` as in the guide. The component's description includes the current size and controls for plain output.

### Offline installation

Use matching development archives. From the checkout run `npm pack --offline --ignore-scripts` and then `npm pack ./packages/kit --offline --ignore-scripts`. Move both archives to your project and install them together.

```sh
npm install --offline --ignore-scripts ./lowtolerance-taf-1.5.0-dev.1.tgz ./lowtolerance-taf-kit-1.5.0-dev.1.tgz
```

The kit ships precompiled JavaScript, JSX source and declarations. Its only peer is TAF. Both packages are private development builds. The core-only starter and older consumers can run without the kit.
