# Responsive terminal layouts

Use a `Container` when a component needs to know its share of the terminal. A caller might have 160 columns, but a divider can leave the editor just 38. Dragging that divider changes the editor's layout without resizing the session.

## Try Liner Notes

From the development checkout run `npm ci` and `npm run workspace:web`. Type in the draft, then switch the preset from 40×14 to 80×25 and 132×43. At 40×14 the toolbar wraps above a single draft. A draft and preview appear side by side when their shared area reaches 68×12. A record list appears when the workspace reaches 116×26. The proof and the live preview each decide how much artwork fits in their own space.

Drag the divider or Tab to it and use Left and Right. Hold Shift for five cells. Press F2 to proof the current record, Esc to return, F3 to switch records and Ctrl+Z to undo an edit. The proof shows the portion that fits. Drafts last for this visit. Esc from the desk exits. Below 40×14 a resize prompt replaces the controls.

Choose **Sound** for an optional percussion cue on the meter's existing W9b timeline. The terminal command is `npm run workspace`. Use `npm run workspace -- --plain` for a keyboard transcript. The sample uses the optional kit for its divider. All the layout APIs below ship in core.

## Adapt one region

```jsx
import { Container, Stack, Text, Editor, runView } from '@lowtolerance/taf'

const sizes = {
  sideBySide: { minCols: 72, minRows: 12 },
  short: { maxRows: 10 },
}

export default function write(ui) {
  return runView(ui, ({exit}) => (
    <Container padding={1} breakpoints={sizes}>
      <Stack grow={1} gap={1} responsive={{sideBySide: {direction: 'row'}}}>
        <Text wrap="word"
          responsive={{sideBySide: {w: 22}, short: {hidden: true}}}>
          Draft a reply. Press Escape to finish.
        </Text>
        <Editor id="reply" grow={1} autoFocus accessibleLabel="Reply" />
      </Stack>
    </Container>
  ), {onKey: ({key}) => { if (key.name === 'escape') exit() }})
}
```

The container fills the root. Its children see the inner rectangle after padding. In a row or column, assign a container a main-axis size or `grow`. Its child tree contributes **zero** intrinsic cells to its parent, so a query cannot resize its own basis. Padding and minimums still count. A centered container needs dimensions on both axes. A container with `grow={1}` can take the remainder of a split pane. A `Panel` retains its absolute positioning rules.

- `useContainerSize()` returns a frozen `{cols, rows, active}` in a synchronous component. Without a container it uses the view's drawing bounds. It reads the allocated rectangle before ancestor clipping or animated transforms. A hidden boundary can have zero size. Handle small allocations before creating frames or a divider with minimum dimensions.
- `useViewportSize()` reads the whole screen with the default names. Both hooks keep the same object while dimensions and active names stay equal. The `runView` context still supplies live `cols` and `rows`.
- `<Container>{({cols, rows}) => <Text>{cols} × {rows}</Text>}</Container>` also works in stateless `draw`. A size callback runs once per layout. Use a named component for hooks. A standalone `normalize` has no screen for size callbacks or queries.
- `<ContainerQuery minCols={32} minRows={6} otherwise="More">Show details</ContainerQuery>` selects a branch at the nearest boundary. Use `matchesSize(size, query)` for the same test in JavaScript. All four limits (`minCols`, `maxCols`, `minRows`, `maxRows`) are inclusive nonnegative integers. All supplied limits must match.

### Breakpoints and overrides

The exported `defaultBreakpoints` define compact through 79 columns, standard from 80 through 119, and wide from 120. Set `breakpoints` to replace these definitions within a container. Nested containers inherit the definitions and reevaluate them at their own size. The container's **own** `responsive` prop reads the outer scope.

Each active rule overrides the base props in **breakpoint definition order**. Later matches win. Use the properties supported by the target element. Overrides cover bounds, growth, shrinking, priorities, visibility, alignment, padding, gaps, direction, wrapping, overflow and numeric style channels. Identity, handlers, children and query definitions stay outside these rules. Unknown names and disallowed override keys raise errors. Use up to 32 static names per set, each starting with an ASCII letter followed by up to 31 letters, digits, underscores or hyphens. The inspector displays these names. Keep caller data out of them.

### Fitting the cells

- `Stack` defaults to column flow. Set `direction="row"` or change direction on an existing row or column without changing its JSX identity. Bounds are whole terminal cells. Use `minW`, `maxW`, `minH` and `maxH` on individual elements.
- Fixed items start at their explicit or intrinsic size. Growing items start at the explicit basis or zero. After clamping to minimums and maximums, remaining space follows `grow` weights. A capped sibling gives its surplus to the others.
- On shortage, only children with a positive `shrink` participate. Lower numeric `priority` groups shrink first. Within a group, weights determine shares until a minimum binds. Both default to zero. For example, a sidebar with `w={24} minW={10} shrink={1}` gives up 14 cells before an editor with `w={50} shrink={1} priority={1}` shrinks. Any remaining shortage clips at the parent. The algorithm never loops per spare cell.
- `<Row wrap gap={1}>` packs whole items in source order before allocating flexible space on each line. The gap applies between lines too. Vertical wrapping requires a finite height and starts a new column. Give growing items a minimum if they should force a line break.
- `<Text wrap="word">` prefers an ASCII space, dropping the separator at a soft break. Long words and `wrap="grapheme"` use whole measured clusters. Hard line breaks remain. A two-cell cluster in a one-cell line becomes `?`. Wrapped text consumes the height needed within a column unless constrained. In a row, provide width or grow/shrink rules. Explicit height clips excess lines. Use the kit's DocumentView for scrollable documents and bookmarks.
- Existing text with no wrapping keeps its clip, ellipsis and marquee modes. Wrapped text uses the grapheme measurement profile and the session encoding exposed as `ctx.encoding`. Standalone views default to UTF-8. Set `encoding="cp437"` for a manual legacy host. Unrepresentable clusters map to a single fallback cell.

## Migrate without losing state

Keep the same stack, parent, component type, sibling key and control ID when changing direction. Replace manual `wide ? Row : Column` branches with a responsive direction. Keep important drafts above mutually exclusive branches. Widget IDs preserve the compatible control's editing state while it remains mounted. Removing a component, changing its key or moving it between parents retains the usual unmount semantics. A query that replaces a subtree can therefore reset its local hooks.

Use `hidden` to omit an item from flow, hit testing, form submission, modal ownership, focus and semantic output while keeping it mounted. Hidden children still run, retain subscriptions and may consume resources. Continue enforcing permissions in the host. Focus returns to a temporarily hidden control when it reappears if the caller has not interacted with the fallback or changed modal scope. Visible list and table windows clamp to keep selection valid. A temporary hide preserves the previous page height. Use logical document anchors for reflow across different widths.

W9b playheads follow their existing timeline ID and revision. Timelines with no visible targets pause according to the motion policy. Place continuous audio or a clock above replaceable branches. Motion preferences, plain output and consent remain in force.

## How layout stays bounded

The session's existing resize path updates the screen and invalidates pointer capture. The view builds a fresh layout on the same input loop. The renderer measures ordinary children, allocates width, calculates wrapped line heights and distributes remaining height. At each explicit boundary it then resolves the deferred JSX once against the assigned inner rectangle. It never measures alternate branches, iterates toward a fixed point or commits speculative effects. At most 32 nested boundaries are allowed. Weight redistribution sorts constrained items by saturation and shrink priority. Work depends on the submitted tree, text length and sibling counts. Keep long feeds paginated.

Paint, motion, keyboard traversal, semantic snapshots and pointer routing share that geometry. The [developer inspector](development.md#inspect-responsive-layouts) reports clipped regions and intrinsic content overflow. These are diagnostics, so a deliberately scrolling list may report overflow. A hidden region has no entry. Use `npm run bench:responsive -- --seconds=180` to repeat the 200-session simulation from the repository.

## Client conditions in live views

Combine local dimensions and effective view features in a Container's breakpoints.

```js
const breakpoints = {
  tight: { maxRows: 14 },
  spaciousTargets: { minRows: 18, client: { pointer: true } },
  simple: { client: { plain: true } },
  still: { client: { reducedMotion: true } },
  economy: { client: { constrained: true } },
}
```

Use responsive={{ spaciousTargets: { gap: 1 }, tight: { gap: 0 } }} on a child stack.
All conditions in a rule must match. Later active rules win. The other boolean
conditions are drag and keyPhases. Enable pointer handling on runView to use
pointer layouts. Keep keyboard commands available. Constrained matches strained,
slow or blocked output. Conditions are sampled on each draw and do not trigger
a redraw themselves. Raw draw without a view has no client facts, so neither
true nor false matches an unknown feature. Use matchesSize for dimensions alone.

## Progressive presentation

Start with a complete ANSI composition. Use 0–15 for foreground ink and
0–7 for backgrounds on classic bold-bright terminals. Keep the focused
row identifiable by its marker, even if a caller changes the palette.

```js
import { createProgressiveTheme, presentationTier } from '@lowtolerance/taf';
import { hex } from '@lowtolerance/taf/term/screen';

const palette = createProgressiveTheme({
  ansi16: {base: {fg:7,bg:0}, title: {fg:14}, selected: {fg:0,bg:7}},
  indexed256: {title: {fg:81}},
  truecolor: {title: {fg:hex('#68eddc')}},
  graphics: {title: {at:1}}
});
const theme = palette(caps);
const illustration = presentationTier(caps);
```

The returned themes are immutable. Indexed colors inherit ANSI roles,
RGB inherits indexed roles and plain readers use the mono theme. A
host may pass a confirmed Kitty, Sixel or local web mode as the second
argument. Its graphics patch applies to the actual cell palette, so a
256-color terminal with Sixel keeps its indexed text. A tier selects
artwork only. It cannot authorize a writer or initiate negotiation.

A container breakpoint may match `client: {color: 16}`, `256` or
`'truecolor'` alongside width and motion constraints. This uses the
session's declared cell color depth. A detached view has no color grant.
For large detail layers, flush readable cells first, then pass a synchronous
frame factory to `adaptiveDisplay(...).presentRegion(() => frame, area)`.
The host checks eligibility before constructing the image and rechecks
the grant before sending. Leave the cells usable on refusal or pressure.
