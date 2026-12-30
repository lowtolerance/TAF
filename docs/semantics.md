# Reading a terminal view

Run `npm run catalog:web` in a TAF checkout. Press Down to select Community board, Enter to open it and Esc to return. Check the selected application and the focused button in the reader. Try `npm run catalog:web -- --locale es` to review Spanish labels. For a project of your own, start the local preview with `npx --no-install taf dev src/app.jsx --reader`.

## Give controls meaningful names

The same semantic properties work in JSX and with `createElement`. Use a short name for the action, a hint that explains the result and a status for changes that should be announced. For example, a compact mail toolbar can keep the visible button short.

```jsx
import {FocusScope} from '@lowtolerance/taf'

export function MailActions({open, notice}) {
  return (
    <column language="en">
      <text decorative>········</text>
      <FocusScope id="mail" accessibleLabel="Inbox">
        <button accessibleLabel="Open message"
          accessibleDescription="Read the selected message" onActivate={open}>
          Open
        </button>
      </FocusScope>
      {notice && <status>{notice}</status>}
    </column>
  )
}
```

- `language` is inherited. Use a BCP 47 tag such as `es-MX`. A child can override the language for a passage. Invalid tags inherit the nearest valid ancestor.
- `accessibleLabel` can supply the full name when a visual label is abbreviated. For a custom surface, supply a synchronous `describe()` returning a short explanation of the meaningful content. This takes precedence over the surface label. It can run on each observed draw, so keep it cheap and free of side effects.
- `accessibleDescription` adds a hint. A changing description, such as an elapsed time, updates the reader text quietly while focus stays on the same control.
- `decorative` omits passive ornamentation. An interactive child keeps its own entry. Avoid using a changing counter as a status when a user only needs the final result.
- The top modal owns reading order. Eligible controls have a one-based `focusOrder` and the nearest named group when available. Disabled and clipped controls follow the view's keyboard rules. Lists and tables report the selected item.

## Connect a host

Use one reader per session. Supply `onSemantics` to `TerminalSession` to observe the current view across nested apps, or to `createView` or `runView` to observe an individual view. Both callbacks receive the same immutable snapshot after a successful draw. With no observer, the view skips automatic semantic collection.

```js
import {TerminalSession} from '@lowtolerance/taf/session'
import {createReader} from '@lowtolerance/taf/ui/semantics'

export function openSession(wire, review, announce) {
  const read = createReader()
  return new TerminalSession(wire, {
    onSemantics(items) {
      const {text, announcement} = read(items)
      review(text)
      if (announcement) announce(announcement)
    }
  })
}
```

Render `text` as plain text in a review pane. Put only the new `announcement` in a polite live region. A change of focus or selection, a new dialog, an error or a new status can trigger a message. Repeated draws are quiet. Clearing and later restoring the same status announces it again. A host that coalesces frames can retain the newest snapshot and call the reader when it presents the frame. Keep this callback synchronous and avoid blocking the input loop.

Pass `createReader({translate(token, language) { … }})` to localize the reader's terminology. Return a short string for each token or `undefined` for the default. Translate the app's labels, hints and messages separately.

| Kind | Tokens |
| --- | --- |
| Role | `box`, `group`, `dialog`, `form`, `status`, `formError`, `button`, `checkbox`, `input`, `editor`, `list`, `menu`, `tabs`, `table`, `progress`, `text`, `surface` |
| State | `checked`, `unchecked`, `protected`, `disabled`, `invalid`, `required` |
| Action | `activate`, `toggle`, `edit`, `select` |

## Privacy and limits

Automatic snapshots omit input and editor values, raw control IDs, event handlers, component state and frame cells. Password fields report a protected state. Keep private values out of app-provided text, labels, hints, status messages, surface descriptions, table rows and validation errors. These are content visible to the reader. Limit each transcript to its intended caller and avoid logging it.

The automatic snapshot holds up to 256 entries in layout order and preserves the focused control on large screens. Labels, descriptions and values each have a 512 UTF-16 code unit limit. The review text is capped at 8,192 units and each live announcement at 512. Paragraph breaks become spaces. Terminal controls and directional overrides are replaced with question marks.

For an explicit host read, `view.describe()` retains unmasked field values. The existing `renderPlain(items)` and polling `createAnnouncer()` keep their previous behavior. Treat this direct read as sensitive. A host that paints cells without a view should provide its own semantic content and can pass an array of `SemanticItem` objects directly to the reader.
