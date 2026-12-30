# Data entry in TAF

Run `npm run logbook` in a 56×17 or larger terminal. Select the MHz column with Right, press Space to sort, then Home and Enter to edit the lowest frequency. Press Tab three times to reach Notes. Add a line, press Ctrl+S to save and F2 to switch themes. Data lasts for this session. [Signal Logbook](../examples/logbook/app.jsx) uses a child app for editing and the same view loop as [Checklist](../examples/checklist/app.jsx).

## Save a form

This plain JavaScript example runs as an ES module from a TAF project. Tab cycles through fields and buttons. Ctrl+S saves from any field. Escape cancels.

```js
import { run, createElement as h, Form, FormError, Input, Editor, Button, themes } from '@lowtolerance/taf'

const note = await run(({ exit }) =>
  h(Form, { padding:1, gap:1, onSubmit:({ values }) => exit(values) },
    h(Input, { name:'title', placeholder:'Title', required:'Add a title', maxLength:60 }),
    h(Editor, { name:'body', grow:1, placeholder:'Write a note', maxLength:2000 }),
    h(FormError),
    h(Button, { submit:true }, 'Save')),
  {
    theme:themes.ocean,
    onKey({ key }, { exit }) { if (key.name === 'escape') exit(null) }
  }
)
if (note) console.log(note)
```

A form lays out its children like a column. Use any combination of nested rows, panels and columns. Each named input, editor, checkbox, list, menu, tab strip or table contributes one value. A checkbox gives a boolean, text controls give strings, and selection controls give source indices. An empty selection gives −1. Disabled controls and unnamed controls are omitted. Names must be unique within each form. Forms cannot nest.

Named controls inherit an identity from the form id and field name. Set an explicit control `id` to target `focus(id)`. Give a form a stable id if you rearrange it. A control retains local state while it stays mounted. For a temporary resize warning, keep the original form mounted in a zero-size panel as Logbook does.

### Validation and events

```jsx
<form id="invite" gap={1}
      validate={({name, recipient}) => name === recipient ? {recipient:'Choose another recipient'} : {}}
      onSubmit={async ({values}) => { await saveInvitation(values) }}>
  <input name="name" required="Enter your name" maxLength={32} />
  <input name="recipient" required validate={v => v.includes(' ') ? 'Use one handle' : null} />
  <checkbox name="copy">Send me a copy</checkbox>
  <formError />
  <row gap={2}><button reset>Reset</button><button submit>Send</button></row>
</form>
```

- Ctrl+S, a submit button, or Enter in a named input without an `onActivate` handler submits. An editor uses Enter for a new line. Existing key capture and bubbling run first. Calling `preventDefault()` cancels the action.
- TAF takes a frozen snapshot of enabled field values. It checks `required` and then calls each field's `validate(value, values)` in tree order. Required fields reject whitespace-only text, unchecked boxes and missing selections. Set `required` to a message or true.
- A field validator returns a message on failure, otherwise null, undefined or an empty string. A form validator receives all values and can return a map of messages by enabled field name. Field errors take precedence. Validators can return promises. TAF awaits them before reading another key. Exceptions propagate to the host.
- On failure, focus moves to the first eligible invalid field, then `onInvalid({target, key, values, errors})` runs. On success, `onSubmit({target, key, values})` runs. The target is the form id. Both callbacks can be async. The host decides what to persist.
- `<formError />` reserves a row for the first error. `<formError name="recipient" />` displays one field's message. A changed field clears its own error. The next submit validates again. Use `errorStyle` on a field to override its invalid style.
- A reset button restores enabled controls to their current defaults, clears errors and calls `onReset({target, key, values})`. Controlled props keep their supplied values. Reset controlled state in your handler.

## Select and sort records

```jsx
<table id="people" grow={1}
       columns={[
         {key:'name', label:'Name', grow:2},
         {key:'count', label:'Visits', w:10, align:'end'},
         {key:'city', label:'City', sortable:false}
       ]}
       rows={people}
       defaultSort={{column:1, direction:'desc'}}
       onActivate={({value}) => editPerson(people[value])} />
```

A row can be an array or an object. For array rows, column labels alone are enough, for example `columns={['Name','Visits']}`. Object columns use a `key` to read an own property. Use strings, finite numbers, booleans or empty cells. Null and undefined display as blanks. Terminal control codes display as question marks.

| Key | Action |
| --- | --- |
| Up / Down | Move the selected row, wrapping at the ends |
| Home / End | First or last row in display order |
| Page Up / Page Down | Move a page with one overlapping row |
| Left / Right | Choose a column and scroll horizontally if necessary |
| Space | Cycle ascending, descending and original order on a sortable column |
| Enter | Activate the selected record |

**Indices always address the original rows.** Sorting preserves source order for ties and leaves the supplied array untouched. `selected`, `defaultSelected`, `onChange` and `onActivate` use zero-based source indices. Sorting keeps the selected record in view. Numbers compare numerically and strings use JavaScript string order. An unsorted draw reads only visible rows. A sorted draw builds a permutation from the chosen column.

Use `defaultSort` to initialize the order or `sort` to control it. `onSort` receives an event whose value is `{ column, direction }` or null for source order. Update the controlled prop in your handler. `direction` is `asc` or `desc`.

Columns have one cell between them. A column with `w` starts at that fixed width. Without `w`, a column starts at the label width plus two cells, at least four. Extra space goes to positive `grow` weights. The default weight is zero for fixed columns and one for other columns. Use `align` with `start`, `center` or `end`. A header stays pinned unless `header={false}` or only one row fits. Empty tables display `emptyText` and skip focus.

## Edit multiline text

`<editor name="notes" grow={1} maxLength={2000} />` has a four-row natural height. Use `h` to set another height. Long lines scroll horizontally. CRLF and CR become LF. The editor accepts printable text and line feeds. Tab moves focus. For single-line passwords use `<input password />`.

| Key | Action |
| --- | --- |
| Enter | Split the line |
| Left / Right | Move one code point, crossing line boundaries |
| Up / Down | Move one line, remembering the desired terminal cell column |
| Home / End | Beginning or end of the current line |
| Page Up / Page Down | Move by the visible editor height with one overlapping row |
| Backspace / Delete | Remove the preceding or following code point, joining lines at a break |
| Ctrl+Z / Ctrl+Y | Undo or redo an edit |

Use `defaultValue` for local state or supply `value` and update it from `onChange`. The event contains the whole text. History holds up to 100 edits. A new edit after undo discards redo. Replacing a controlled value, changing the length limit, resetting the form or unmounting the editor resets history. `maxLength` counts code points, including line feeds. Both input and editor support `readOnly` for navigation without changes.

### Open a file at a source location

The editor starts at the end of its text. To open at the beginning, supply `initialCursor={{line:1,column:1}}`. To show a TypeScript diagnostic, pass its one-based line and UTF-16 column. The focused editor scrolls the insertion point into view.

```jsx
<Editor id={documentId} value={source} onChange={e => setSource(e.value)}
        initialCursor={{line:12, column:7}}
        textProfile={{width:'grapheme', encoding:'utf8'}} />
```

Both coordinates must be safe integers. TAF clamps the line to the document, then the column to that line. A position inside a grapheme moves to its beginning, even when a CP437 terminal displays a single fallback character. Set `textProfile` to keep navigation and deletion on grapheme boundaries too.

TAF applies the initial position when mounting the editor, resetting its form or replacing the controlled text. Returning the current edit from `onChange`, changing only `initialCursor` or resizing preserves the caret. For a new jump within unchanged source, mount the editor with a new `id`. This starts a fresh undo history. A compatible hot reload restores the saved caret.

### Paste and place the caret

In 0.5, `view.dispatch({name:'paste', text})` inserts a block as one undoable edit. The browser preview sends this event for clipboard paste. Tabs become two spaces. Line breaks become spaces in single-line fields and never submit a form. Input is limited to 8,192 UTF-16 units per event and the field's remaining capacity. For an editor, `view.dispatch({name:'place', row, col})` moves the caret to zero-based cell coordinates within its visible area, accounting for horizontal scrolling and wide characters.

## Theme a session or subtree

```js
import { createTheme, themes, createView } from '@lowtolerance/taf'

const palette = createTheme({focus:{bg:5,fg:15}, header:{fg:10}}, themes.ocean)
const view = createView({theme:palette})
```

TAF includes `themes.ocean`, `themes.amber` and `themes.mono`. The unthemed defaults match 0.2. Pass a theme to `run`, `runView` or `createView`. The run loop uses its base style to clear the screen and passes the theme to context confirmation dialogs. An element's `theme` prop merges overrides into its subtree on each draw, so live theme switching preserves focus and edits. For a standalone confirmation pass `{theme}` in the dialog options.

Each role accepts `fg`, `bg` and `at`. Available roles are `base`, `box`, `title`, `field`, `button`, `status`, `progress`, `focus`, `selected`, `header`, `error`, `disabled` and `placeholder`. The field role applies to inputs, editors and tables. Explicit cell props override the ordinary role. State styles apply after those props. Use `focusStyle`, `selectedStyle`, `headerStyle`, `errorStyle` and `titleStyle` for local overrides. `createTheme(overrides, base?)` validates, copies and freezes its result.
