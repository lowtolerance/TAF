# W2 · Input and text experiments

These modules run outside the package and use public TAF imports. Run from the planning checkout with Node 22.5 or newer.

```sh
node --test planning/1.3/w2/events.check.mjs planning/1.3/w2/measure.check.mjs
```

The [offline harness](../README.md#run-the-w1-consumer) also compiles the [typed example](consumer.ts) and runs these checks against each installed archive.

## Event framing

[createEventDecoder](events.js) takes an event sink, a current layout callback and [options](events.d.ts). With no features enabled it delegates directly to `createKeyDecoder`. The host explicitly enables SGR or bracketed paste after checking client support. The decoder sends no probes or terminal mode commands.

- SGR reports yield zero-based cells, modifiers, press/release or vertical wheel steps. The host increments the layout revision when geometry, modal scope or the paste target changes. A fragmented report retains the revision from the initial Escape. Reject stale events again when dequeuing.
- Framed paste yields one literal string. The default budget is 16 KiB of decoded UTF-8, capped at 64 KiB. After overflow or a five-second deadline the decoder discards the body through its closing marker or an explicit reset. Hosts should close a stalled source on timeout. Never execute the payload as commands or write it directly as ANSI.
- The default Escape deadline is 50 ms. A late recognized SGR tail is discarded. A partial prefix timing out before recognition remains ambiguous on a byte stream. A byte client also cannot attest which frame was visible.

The [session tests](events.check.mjs) inject the decoder using the existing factory hook. A test-only wrapper carries events through the real bounded queue. They check exclusive reads, a 128-key burst, stale queued input, overflow disconnect and raw/binary ownership. The wrapper inherits legacy adjacent resize coalescing. Keep it out of the public API.

## Single-line text

[measure](measure.js) returns [runs](measure.d.ts) with original UTF-16 offsets, display text and width. `clip` only emits whole runs that fit. The UTF-8 policy uses TAF base widths with double-width emoji. CP437 composes each cluster before mapping to one printable byte. Tests cover decomposed accents, CJK, joined emoji, flags, malformed text and clipping.

## Before integration

1. Resolve the [ADR-01](../interaction.md) session contract for focus changes, mixed legacy children, event-mode resize order, mode restoration and per-session byte budgets. A queue length alone does not bound aggregate paste memory independently of paste size.
2. Use the existing layout pass for modal hit testing and nested scrolling. Exercise cell and byte clients plus real SSH and SyncTERM configurations before advertising support. X10, drag and horizontal wheel reports are outside this prototype.
3. Feed the same measured runs into drawing, wrapping and editor movement. Verify actual client widths and cursor placement. Current rendering still uses the original code-point helpers.
