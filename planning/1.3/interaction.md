# Input, layout and accessible controls

**Proposed for review.** The sketches illustrate the contracts in [roadmap §5](../../docs/roadmap.md). They introduce no package exports. Each acceptance case below is a proposed test.

## ADR-01 · One input owner and explicit capabilities (W2)

[TerminalSession](../../src/session/index.d.ts) exposes a synchronous `KeyInput[]` queue. Widening it would break consumers that inspect typeahead. Keep the default constructor, `key()`, `post()`, `createKeyDecoder`, [view dispatch](../../src/ui/view.d.ts) and all legacy behavior, including adjacent resize collapse.

Offer an opt-in session facade at construction. Share the existing scheduler and transport. Give the facade exclusive ownership of one bounded event queue and one pending read. Keep legacy dispatch for key events. Mixed readers must fail immediately, including during transfers. Use the same timeout, abort and disconnect rules as `key()`.

```ts
interface InputProfile {
  pointer: 'none' | 'sgr' | 'x10' | 'cells'
  bracketedPaste: boolean
  links: boolean
  color: 16 | 256 | 'truecolor'
  encoding: 'utf8' | 'cp437'
  width: 'legacy' | 'grapheme'
}
type InputEvent =
  | { kind: 'key', key: KeyInput }
  | { kind: 'paste', text: string }
  | { kind: 'resize', cols: number, rows: number }
  | { kind: 'pointer', action: 'press' | 'release' | 'wheel',
      col: number, row: number, revision: number, button: number,
      deltaRows: number, shift: boolean, alt: boolean, ctrl: boolean }
interface EventReader {
  readEvent(ms?: number, signal?: AbortSignal): Promise<InputEvent | null>
}
```

Derive the profile from transport evidence, host policy and user preference. Preserve existing color profiles. Unknown clients get keyboard input, legacy width and no paste framing or links. Bound any opt-in probe by time and reply length. Never hold login for a reply. Verify each legacy mouse dialect before advertising it.

Decode fragmented reports incrementally. Validate cell messages and byte reports against the same action, modifier, size and integer limits. Treat paste as bounded literal text, never a sequence of shortcuts. Reject oversized payloads before queueing. Preserve discrete event order across modal changes and resizes. Close on queue overflow. Only future adjacent moves on the same revision could coalesce.

Hit-test zero-based cells against the topmost visible, enabled control inside the active modal and ancestor clips. Positive wheel deltas scroll down. Bubble unused scroll to the nearest scrollable ancestor. Stamp byte reports with the layout revision at report start. Check client revisions against the last presented layout. Invalidate hits immediately on resize or modal change and cancel stale gestures. Byte clients cannot prove which frame was visible.

**Nested apps.** Require the parent to finish its read before pushing a child. Suspend its reader and advance the layout revision. For a legacy child the dispatcher exposes only the existing key interface. Forward queued keys in order and map resize to the legacy notification. Cancel old pointer gestures and reject framed paste outside its original target with a bounded notice. Never replay that paste as keys. Disable mouse reporting for the child and consume any late reports as protocol traffic. Restore the parent only after child cleanup, a fresh layout and capability recheck.

Disable negotiated modes and drain controls before handing bytes to raw or binary transfer. Reset parser state on both boundaries, preserve legacy transfer queue rules and restore only still-authorized modes on return. Attempt reset on teardown.

**Reject if** splitting an SGR report at every byte changes the adjacent key sequence, a delayed release activates a replacement dialog, or a blocked writer lets a control sequence enter transfer data.

## ADR-02 · A shared semantic tree and ordered commands (W3)

Build a snapshot from [normalized controls](../../src/ui/node.d.ts) and explicit providers for imperative drawing. Cell frames lose grouping, actions and labels. Reuse the active modal scope, stable IDs and focus order across renderers.

```ts
interface SemanticNode {
  id: string
  role: string
  label: string
  description?: string
  value?: string
  error?: string
  state: Readonly<Record<string, boolean>>
  actions: readonly string[]
  children: readonly SemanticNode[]
}
```

Use ordered children for reading order and a snapshot-level focused ID. Resolve namespaced actions against current scope, permissions and enabled state at invocation. Bind keyboard, pointer and plain commands to the same handler. Omit decorative nodes. Exclude masked values and derived text before snapshot creation, including validation echoes, diagnostics and announcements.

Offer plain mode before login and persist the authenticated preference separately. Emit bounded append-only prompts, focus changes and sanitized errors. Strip control sequences from untrusted text before output. Rate-limit live announcements and suppress cosmetic redraws. Keep transcripts ephemeral unless the host obtains explicit consent for retention. Require a provider for custom surfaces to claim plain support.

**Reject if** a keyboard-only confirmation changes different state from its plain command, a masked character reaches any sink, or idle animation repeats a prompt. Validate with NVDA and a second OS screen reader.

## ADR-03 · One measurement policy per frame (W2)

Keep [legacy widths](../../src/term/width.d.ts) and signatures for `charWidth`, `strWidth` and `truncate`. Add `measure(text, profile)` returning runs with source offsets, display text and cell width. Segment extended graphemes with `Intl.Segmenter`. For CP437, map each unrepresentable cluster to one printable fallback before measuring. Use the same runs for wrapping, painting, clipping, hit testing, cursor movement and deletion. Never paint half a cluster. Represent source spans as half-open UTF-16 offsets into the original JS string. Record a tested width policy for ambiguous glyphs per profile.

Locale selects catalogs and plural rules independently of encoding. Keep message and control IDs stable. Reflow on locale, width or profile changes and restore focus by ID. Document anchors use logical block IDs and source offsets so reflow preserves position.

**Reject if** combining accents, CJK, joined emoji or expanded translations overwrite a neighboring cell, split on deletion or strand a control at 40×20 or 80×25. Keep RTL support unclaimed pending client tests.

## ADR-06 · Components compose public primitives (W5)

Retain `Component<P> = (props: P) => Tree`. Propose a typed `region({id, focusable, describe, onEvent, render})` primitive. The host supplies clipped geometry, the measurement profile and a scoped action dispatcher. Rendering returns existing nodes. Description produces the ADR-02 subtree. Use the existing focus and capture/bubble paths. Grant services through the host's AppView. Core keeps zero runtime dependencies.

This limits custom drawing to the same layout and event rules as built-ins. It avoids private normalization hooks and direct transport access.

**Reject if** an independently packed split pane requires undocumented imports, separate input polling or a pointer to resize. Compile its UI with ES2022-only declarations and compare keyboard, pointer and plain actions after resize and remount.
