# Post-freeze preview · Actions and rails

This optional draft is separate from the frozen 1.5 RC1 candidate. The walkthrough uses the development checkout. No release or archive is promoted by these checks.

## Try Post

Run `npm ci --ignore-scripts` then `npm run post` in the framework checkout. For the browser preview use `npm run post:web`. [Post](example/post.jsx) uses synthetic letters and three updates. Nothing is sent, stored or fetched.

- At 40×13 or 80×25, press Down to read the second letter. F2 opens activity. Move through the updates, then press Escape to return to the same letter.
- Press P to pin the activity rail. The compact hint remains until the body has space for 80 columns of mail, one divider and 35 columns of activity. At 116 columns the rail appears. At 120 or more, Tab to the divider and use Left, Right, Shift+Left, Shift+Right, Home or End. A drag applies on release.
- Shrink and expand again. The rail keeps its preferred width and selected update. Tab and arrow keys reach every visible button. More or F10 opens the command menu, including hidden actions. Escape returns or exits the visit.

## Fit the available space

Use the optional kit when a view needs whole button labels or a user-controlled side pane. Both components render native TAF widgets. The host supplies data, keyboard shortcuts and service lifetimes.

## Give overflow a destination

```jsx
import { createCommands } from '@lowtolerance/taf/ui/commands'
import { ActionStrip } from '@lowtolerance/taf-kit'

const commands = createCommands([
  {id:'view.expand', label:'Expand', run:openUpdates},
  {id:'view.save', label:'Save a copy', enabled:canSave, run:saveCopy},
  {id:'view.back', label:'Back', run:returnToList},
])

const bar = <ActionStrip id="actions" commands={commands}
  keep={['view.expand','view.back']} onMore={showCommandMenu} />
```

Create one registry per caller. Open a modal `CommandMenu` using the same registry in `onMore`. See [Post](example/post.jsx) for focus restoration. The menu should show all allowed actions, since a resize can change which ones fit while the menu is open. Use the registry's `enabled` for availability and recheck authorization in the service performing the operation. A revoked item disappears on redraw. Invocation rechecks availability, even between a draw and a press.

The strip uses one row and the width allocated to its container. Supply `w` inside horizontal stacks or to reserve a terminal's last cell. Priority IDs in `keep` win space first. Registry order breaks ties and determines the final order. Native button labels cost their display width plus four cells. If anything overflows the first button opens More. A translated `moreLabel` also sets its accessible name. With space for only five cells a plus sign replaces an oversized More label. Below five cells the strip has no interactive targets. Provide a host shortcut or a resize prompt. Post keeps Expand and Back visible at its minimum 32×10 and accepts Escape below that minimum.

Use Left and Right within the group. `focus('actions')` restores the last eligible member. The list uses stable IDs such as `actions/view.save` and `actions/more`. When a focused button is hidden, More receives fallback focus. Expanding restores the previous control until a deliberate action. An old pointer revision cannot invoke the button beneath it. For destructive operations require a separate, visible confirmation.

## Make the second pane optional

```jsx
import { Container } from '@lowtolerance/taf'
import { RailPane } from '@lowtolerance/taf-kit'

const body = <Container grow={1}>
  {({cols,rows}) => cols && rows ?
    <RailPane id="width" open={pinned} w={cols} h={rows} size={preferred}
      minMain={80} minRail={35} minHeight={7} onResize={rememberWidth} focused={focused}>
      {({w,h,paired}) => renderLetter(w,h,paired)}
      {({w,h}) => renderActivity(w,h)}
    </RailPane> : null}
</Container>
```

The dimensions belong to the allocated body, even when the app is inside another split. The primary renderer receives all cells when closed, shorter than `minHeight` or narrower than `minMain + 1 + minRail`. The unmounted rail does no rendering then. Keep the selected item and any draft above the conditional layout. Use stable control IDs. Keep the first primary focus target safe because it may receive focus if the divider or rail disappears. A modal opened from a visible control returns to that control when possible.

Pass the caller’s kit locale in `locale` to translate divider descriptions. Supply a localized `moreLabel` and localized command labels to ActionStrip. The host stores the trailing width in cells. Only a deliberate keyboard or pointer resize updates that preference. The divider inherits keyboard and drag behavior from SplitPane. Stop subscriptions on unmount unless a separately authorized host task needs them. Never start an app, socket or timer just to paint a count.

## Reproduce the fixture

Run these from a framework checkout with the kit linked.

```sh
npm run kit:setup
npm run --silent check:post
npm run check:post-sessions
npm run check:post-package
```

The [matrix](example/verify-post.mjs) records and replays one deterministic journey at nine sizes across three profiles. Each trace includes the settled frames after selection, pinning, expansion, moving in activity and returning. The verifier checks focus, actions, selected letter, visibility, encoded dividers and teardown. Its JSON output has version numbers, selected source digests, fixture grants, transforms, trace hashes, wire sizes and outcomes. It omits raw frames. A blocked import exits unsuccessfully. A replay of the same build checks determinism. Keep a reviewed output with the exact checkout commit to compare later revisions.

The offline package check compares every observation from the checkout with one from the installed kit and core, then prints both archive integrity strings. Capture the commit, dependency lock, target runtime and each archive pin separately when adapting this fixture for a different app. Report any source transformations, service grants and missing dependencies. Keep test data synthetic.

The separate 200-session command varies selection, rail state, final size, motion preference and profile. It checks clean teardown and queue limits in memory. Timing here includes process scheduling and excludes network, physical clients and application services. Use the app's own workload for release qualification.
