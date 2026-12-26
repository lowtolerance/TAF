# Focus in JSX

Use `autoFocus` to select a control when a view opens. Use `FocusScope` to move between groups and return to the last control someone used. The component renders one ordinary row or column. It adds no tab stop.

```jsx
import {Button, Column, FocusScope, Input, runView} from '@lowtolerance/taf'

export function search(ui) {
  let query = ''
  return runView(ui, ({focus, exit}) =>
    <Column>
      <Input id="query" autoFocus accessibleLabel="Search"
        onChange={e => { query = e.value }}
        onActivate={() => { focus('actions') }} />
      <FocusScope id="actions" as="row" arrows="horizontal" gap={1}>
        <Button id="find" onActivate={() => exit(query)}>Find</Button>
        <Button id="edit" onActivate={() => { focus('query') }}>Edit</Button>
      </FocusScope>
    </Column>,
    {pointer:true})
}
```

Press Enter in the search field, then Right and Enter to edit the query again. Press Enter once more to return to Edit. Clicking a button also records the last focus in its group.

## Entry and restoration

- A valid `initialFocus` on the view takes priority at startup. It can name a control or a scope. Otherwise TAF picks the first eligible `autoFocus` control in tree order, then the first eligible control. Disabled, fully clipped and noninteractive nodes are skipped.
- Redrawing a tree keeps the current control while it remains eligible. A new `autoFocus` elsewhere leaves it in place. If the control disappears, TAF tries its scope before falling back to the rest of the active view.
- `focus(id)` returns a boolean. A scope restores its last eligible descendant, then tries a descendant with `autoFocus`, then its first eligible control. An empty or inaccessible scope returns `false` and preserves current focus. Use unique stable IDs on groups and controls. Unmounting the group clears its memory.
- Add `modal` to the scope for a dialog. Only the top modal can receive focus, pointer actions and keyboard input. Its own `autoFocus` can select a safe default such as Cancel. Closing the dialog restores the opener when possible. A fully clipped or disabled modal continues to block background input.

## Movement

`as` accepts `column` (default) or `row`. It controls layout independently of keyboard navigation. Tab and Shift+Tab keep the ordinary traversal order across groups within the active modal or view.

Arrow navigation is off by default. Set `arrows="horizontal"` for Left and Right or `arrows="vertical"` for Up and Down. The nearest scope wraps between its eligible descendants. Existing widget commands, key handlers that prevent the default, and nested scroll handling take priority. Modified arrows and wheel steps never trigger group navigation.

With an imperative loop, use `createElement(FocusScope, props, ...children)` and `view.focus(id)`. Both paths use the same control IDs and synchronous focus notifications.
