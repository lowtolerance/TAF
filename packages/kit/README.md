# TAF Kit

Build a terminal interface with JSX. The four components share TAF's focus order, keyboard dispatch, semantic descriptions and pointer routing. Keep a separate set of controllers for each caller. Core has no dependency on the kit.

## Try the field guide

From the TAF source checkout, run `npm ci` and then `npm run kit:web`. Open the printed URL. For the compiled terminal app run `npm run kit`. These commands install the local development link offline. The [JSX source](example/app.jsx) and [compiled app](example/app.js) live together.

1. Expand Components and choose A first component. Keyboard users can press Down, Right, Right, Enter.
2. Drag the divider or Tab to it and press Left or Right. The chapter stays open at its current bookmark.
3. F10 opens the menu. Right switches to View. Choose Reset divider, or press Escape to cancel.
4. Tab to the page and use arrows or Page Down. Q quits from the main view.

The guide fits 36×12 and larger screens. Its state stays in memory for one visit. To change a kit component, edit its `.jsx` source and run `npm run build:jsx` in the checkout. The guide imports the kit's compiled public entry.

The archive includes a `taf.json` descriptor for the field guide. Use `--target 1.4.0` with `taf packages` and bind the compiled guide to `example.kit-guide`, entry `guide`, app version `0.2.3` and the approved archive digest. The kit library has its own package version. The 1.6 release replaces guide 0.2.2 and has a new digest. Keep the previous digest and matching host binding for rollback.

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

### Translate control hints

Pass a per-caller `locale` to `MenuBar`, `TreeView`, `SplitPane` and `DocumentView`. This translates navigation hints, state announcements, divider instructions and document status. Keep the controllers mounted when changing languages. Supply your own translated content and custom labels. English remains the fallback.

```jsx
import {createLocale} from '@lowtolerance/taf/locale'
import {kitCatalogs, TreeView} from '@lowtolerance/taf-kit'

const locale = createLocale({locale:'es-MX', catalogs:kitCatalogs})
const folders = <TreeView id="folders" tree={tree} locale={locale} accessibleLabel="Carpetas" />
```

The exported `kitCatalogs.en` and `kitCatalogs.es` contain the namespaced control messages. Combine each with the application's pack for that language. Use `locale={useLocale()}` inside an application that already provides the combined catalogs.

### Offline installation

Use matching 1.6.0 archives. From the checkout run `npm pack --offline --ignore-scripts` and then `npm pack ./packages/kit --offline --ignore-scripts`. Move both archives to your project and install them together.

```sh
npm install --offline --ignore-scripts ./lowtolerance-taf-1.6.0.tgz ./lowtolerance-taf-kit-1.6.0.tgz
```

The kit ships precompiled JavaScript, JSX source and declarations. Its only peer is TAF. Both packages ship as [GitHub release archives](https://github.com/lowtolerance/TAF/releases/tag/v1.6.0). The core-only starter and older consumers can run without the kit.
