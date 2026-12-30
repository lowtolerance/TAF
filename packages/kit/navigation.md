# Menus and trees

Build each controller once per caller, outside the render function. The components use TAF's regular buttons, menu, focus traversal and modal scope. The same trees work with JSX or `createElement`.

```jsx
import {runView} from '@lowtolerance/taf'
import {createCommands} from '@lowtolerance/taf/ui/commands'
import {createMenuBar, MenuBar, createTreeView, TreeView} from '@lowtolerance/taf-kit'

export function library(ui) {
  let status = 'F8 File   Right expand   Enter open'
  const tree = createTreeView([
    {id:'books', label:'Books', children:() => [{id:'guide', label:'Field guide'}]}
  ])
  const commands = createCommands([{
    id:'file.info', label:'Info', key:'i',
    run() { status = tree.selected.label }
  }])
  const bar = createMenuBar([{label:'File', commands}], {shortcut:'f8'})
  return runView(ui, () =>
    <column>
      <MenuBar id="actions" bar={bar} />
      <TreeView id="shelf" tree={tree} grow={1} accessibleLabel="Bookshelf"
        onActivate={node => { status = 'Reading ' + node.label }}
        onError={() => { status = 'Could not load this folder. Press Enter to retry.' }} />
      <status label={status} />
    </column>,
    {pointer:true, initialFocus:'shelf', onKey(event) { bar.onKey(event) }})
}
```

## MenuBar

Pass one to 32 groups with a label and a TAF command registry. Use concise headings that fit the available width. Give the bar its own ID and reserve the IDs starting with that ID followed by `:` for its controls.

Call `bar.onKey(event)` for **unhandled** keys in this view while the bar is mounted. A return value of `true` means the bar handled the event. The default shortcut is F10. Choose `f1` through `f12` to suit the terminal. Tab to a heading and press Enter or Down, or click the heading. In the open menu, Left and Right switch groups. Use the arrow keys and Enter, click a command or type its displayed shortcut. Escape, Back or the configured function key closes the menu. TAF restores the previous focus if available.

Place the bar at the top of a column. It takes one row when closed. The open inline menu shows its heading and up to eight rows of actions including Back. Allow at least two visible rows and use a flexible sibling below it. `bar.open` indicates the current mode. The registry checks each command's availability again on activation.

## TreeView

Give each node a globally unique ID within the tree and a label. A `children()` loader makes it a branch. Drawing never calls the loader. Enter or a click toggles a branch or activates a leaf. Right opens a branch, then moves to its first child. Left collapses an open branch or selects the parent. Up, Down, Page Up, Page Down, Home, End and the wheel use TAF menu navigation.

- `tree.selected` starts at the first root or `undefined` for an empty tree. `onSelect(node)` runs when selection changes. `onActivate(node)` runs for a leaf.
- Return an array or a promise of one. Input dispatch awaits each load, so keep loaders brief and set deadlines for external services. A successful result, including an empty array, stays cached while collapsed. Treat nodes as immutable. Create a new controller when the data source or access scope changes.
- A failed batch leaves the branch collapsed and can be retried. Supply `onError(error, node)` to report failure. Otherwise the error propagates to the view owner.
- There is a limit of 4,096 loaded nodes, including collapsed subtrees. Depth starts at zero and ends at 32. IDs allow 1–128 code units and labels 1–256. The component builds a menu of visible nodes on each render. Indentation is capped for narrow panes and the plain description gives the full level and branch state.
