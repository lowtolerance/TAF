# Composable panels · 1.3.0 candidate

Use one group per view. In JSX, place `{panelTree(panel, {h:4, kind:'double', fg:14})}` inside a row or column. The snapshot supplies the ID, heading and content. Supply public text only. The group describes ordered regions, their available commands and which region has command focus.

```js
import { createPanels, panelTree } from '@lowtolerance/taf/ui/panels';
import { Row, createElement as h } from '@lowtolerance/taf';

const group = createPanels([
  {id:'friends', label:'Friends', lines:['Finch'],
    actions:[{id:'join', key:'j', label:'Join'}]},
  {id:'activity', label:'Activity', lines:['Finch entered DCC']},
]);
const render = () => h(Row, null,
  group.snapshot().map(panel => panelTree(panel, {grow:1, h:5})));
```

- Draw the tree with the existing renderer. Each box clips to its slot. Use a column on narrow displays. To compose a custom view use the semantic snapshots directly.
- Call `group.focus(id)` or `group.next()` when the view transfers command focus. `toggle(id)` keeps the heading available while hiding text and disabling commands. `update(id, {lines, actions})` replaces that region's content. Request a view redraw after edits.
- Call `group.command(key.ch)` only in a command context, after editors and dialogs have first refusal. It returns the focused region's action ID. The host validates and executes the action. The group owns no input reader, timers, screen focus or permissions.
- Use `group.plain()` for the initial text and `group.plain({changesOnly:true})` for subsequent announcements. Both advance one read cursor per group. Unchanged and collapsed content stays quiet. Visual redraws leave the cursor alone. Provide this text to the accessible output channel separately from terminal frames.
- Region order and IDs stay fixed for the group's lifetime. Reserve IDs starting with `@` for the renderer. Action keys are single ASCII letters or digits, unique within each panel. This preview covers explicit region text and commands. It does not infer accessibility information from pixels or provide a screen reader.

Run `node --test test/ui/panels.test.js` from the checkout.

Use `setVisible(id, false)` to remove an entire region from rendering, announcements and command traversal. At least one region must remain. If focus moves, the first remaining region receives it. Restoring a region announces its latest content on the next plain read without stealing focus. Visibility is presentation state only. Enforce authorization before supplying content.
