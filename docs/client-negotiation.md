# Terminal discovery for TAF 1.6

A host identifies a client once, before creating its session. A view can read effective display and input settings even if the host never asks the terminal a question.

## Try it

Use `taf studio --detect` or `taf start src/app.js --detect` in a local interactive terminal. Omit the flag for passive operation. Use `--profile ansi`, `--profile modern` or `--plain` separately to force a display path. An explicit `--mouse` setting still controls session input. Browser Studio, capture, replay and cell hosts never need a wire query.

## Network or custom host

Use `await openRemoteSession(transport)` from `@lowtolerance/taf/term/client` as the first step in an admitted SSH or Telnet callback. The helper installs the input reader immediately. Eligible UTF-8 sessions negotiate Kitty and Sixel with a default deadline of 400 ms. A plain, CP437, 16-color or forced bitmap session skips automatic discovery. Set `detect:false` to keep a connection passive or `timeoutMs` to adjust the deadline. The lower-level transport adapters remain available to hosts with their own readers.

Inspect `clientDiagnostics(session).effective` to distinguish the currently available `graphics` capability from `activeGraphics`, the last accepted session-owned image still on screen. A text menu can report `graphics:'kitty'` and `activeGraphics:'text'`. A transport write alone cannot prove that a physical terminal displayed the image.

For custom negotiation, call `detectClient` directly at the start of the SSH or Telnet connection callback, after admission and before any asynchronous work. Import it ahead of time so the listener can receive buffered typeahead synchronously.

```js
import { detectClient, inspectClient } from '@lowtolerance/taf/term/client';
import { TerminalSession } from '@lowtolerance/taf/session';
import { runApp } from '@lowtolerance/taf/runtime';

export function connectApp(app, policy) {
  return async transport => {
    let session;
    try {
      const caps = await detectClient(transport, {
        plain: policy.plain,
        timeoutMs: 400,
        choices: policy.textPreferences,
        allow: {
          mouse: policy.pointer === true,
          keyboard: policy.keyboard === true,
          pixelMouse: policy.pixelMouse === true,
          sixel: policy.sixel === true,
          kittyGraphics: policy.kitty === true,
        },
      });
      const {status, client, features} = inspectClient(transport);
      // Keep this optional diagnostic private to the host.
      policy.onReport?.({status, client, features});
      session = new TerminalSession(transport, {plain: policy.plain});
      await runApp(session, app);
    } finally {
      if (session) session.close();
      else transport.close();
    }
  };
}
```

`detectClient` opts in to read-only inquiries. Its result is the installed transport profile. Use the returned caps with the existing [bitmap host](bitmap.md) and a per-caller request. Explicit grants are necessary to enable newly detected SGR mouse input, Sixel or Kitty graphics. A Kitty grant also permits the APC query, so enable this only on paths where the control string is safe. Existing host assertions remain authoritative. A plain host must pass plain at both stages. When changing font, cell geometry or permissions, retire the surface and revalidate the assertions before reuse.

Call `inspectClient(transport)` alone for passive diagnostics. `identifyClient(term, env)` accepts a caller's hints. Never pass the server environment for a remote caller. A family can be ambiguous, especially `xterm-256color` over SSH. The registry normalizes known names and bounded version tokens. It discards opaque session IDs. Treat these reports as untrusted and never use them for identity or authorization.

`clientCaps(base, choices)` applies saved encoding and color preferences without I/O. It rebuilds the encoder, decoder and encoding-specific quirks. A mouse preference may retain or disable an existing grant. It cannot add one. These defaults follow the two-step design explored in [#36](https://github.com/lowtolerance/TAF/pull/36). This implementation leaves the cursor, rendition and screen contents alone. Encoding follows hints and explicit choices.

## In an application

```js
import { capabilitiesFor } from '@lowtolerance/taf/term/client';

export function instructions(ui) {
  const {pointer, plain, cols} = capabilitiesFor(ui);
  return pointer && !plain && cols >= 50 ? 'Click a row or press Enter' : 'Press Enter';
}
```

Read a fresh frozen snapshot after resize or changes to motion settings. It includes rows, columns, encoding, color (zero for plain), cell delivery, reduced motion, pointer availability and key phases. A child receives its own view. Host identity, raw replies, terminal controls and other applications' services stay outside the snapshot. Ask the scoped audio service about playback. Use the existing keyboard path even if the client reports support for other protocols.

## How discovery works

| Signal | Use | Limits |
| --- | --- | --- |
| TERM, TTYPE, locale, COLORTERM, program and local environment hints | Resolve a known family and text profile. Windows Terminal, Kitty, iTerm2, WezTerm, Ghostty, Alacritty, foot, VTE, Konsole and Contour have truecolor hints. | SyncTERM, NetRunner, Qodem and ANSI-BBS start with CP437. PuTTY and generic xterm retain conservative hints. Screen, tmux, basic, redirected stdio and plain paths skip probes. Web skips detection by default. |
| Primary DA | Identify a CTerm signature or a VT family. Treat option 4 in classes 61–65 as Sixel evidence. | A VT100 option 4 has another meaning. A missing response leaves the text path intact. |
| CTerm attributes | Record protocol revision, fonts, palette, bright backgrounds, Sixel, mouse, physical keys and gamepad. Extended palette can select 256 colors. | CP437 keeps the text renderer. A CTerm revision is independent of the application version. Mouse availability alone does not specify SGR. Native audio negotiation remains separate. |
| XTVERSION, CSI 16 t, DECRQM | Record normalized identity, cell height and width, SGR mouse, bracketed paste and synchronized output. | A missing feature means unknown. A mode report does not enable a mode. Sixel needs positive dimensions at most 512 pixels per cell axis. |
| Kitty keyboard query and optional Kitty graphics query | Record current keyboard flags including zero. Check a unique image ID and an exact OK for graphics. | Keyboard state never implies graphics support. See [advanced input](input-1.6.md#advanced-byte-input) for action ownership. No keys are remapped by probing. |

For an IDX1-only check, use `detectClient(transport,{allow:{indexedGraphics:true}})` before constructing the session. This sends just XTVERSION on eligible byte transports, including web. A complete version string must contain the standalone IDX1 token. Text choices, disabled graphics and incomplete replies cannot grant it. Web never sends the other queries. The host can inspect `effective.indexedGraphics` and `effective.activeGraphics` in `clientDiagnostics`. Ordinary graphics and indexed capability are independent.

For general detection the first round sends DA1. A recognized path can receive a second batch ending in DA1. The second reply acts as an ordering barrier. The total deadline defaults to 400 ms and accepts 1–2000 ms. Timeout leaves the original profile and validated choices in effect. Incomplete observations remain diagnostic only. A stuck writer or flood closes the transport. Budgets are 16 KiB total startup input, 4 KiB typeahead and 256 bytes per potential reply.

Use exactly one reader. Negotiation buffers typing until TerminalSession claims it. After a timeout only, the decoder briefly filters outstanding replies for up to 250 ms with a 100 ms fragment deadline. After that, indistinguishable late traffic reaches the ordinary decoder. Raw and binary transfers bypass the filter. No DSR or cursor-position probe competes with door latency measurement. Never run discovery inside a transfer, embedded app or outbound terminal. Skip probing on paths with unpredictable control-string handling.

## Verification

Run `node --test test/term/client.test.js`, `npm run check:clients`, `npm run check:package` and `npm run verify`. The SSH fixture uses xterm.js. The Telnet fixture simulates CTerm. Other byte transcripts and the 200-caller isolation test are synthetic. Physical clients still need testing with their installed versions, fonts, settings, transports and intermediate multiplexers. See the [ecosystem audit](w10-ecosystem.md) for adoption work.

Protocol references include [xterm controls](https://invisible-island.net/xterm/ctlseqs/ctlseqs.html), [CTerm](https://syncterm.bbsdev.net/cterm.html), [Kitty graphics](https://sw.kovidgoyal.net/kitty/graphics-protocol/) and [Kitty keyboard](https://sw.kovidgoyal.net/kitty/keyboard-protocol/).

## W10.7 adaptive output

Every TerminalSession observes its own writer. No traffic probes, extra timers,
client fingerprint or additional reader are needed. Read a fresh
`capabilitiesFor(ui)` for `linkQuality` and the scheduled presentation ceiling
`maxFPS`. Quality describes local write pressure. A normally draining proxy can
hide a slow remote client. These values cannot measure network RTT or line speed.

| Writer | Scheduled presentation | Optional native bitmap |
| --- | --- | --- |
| normal | existing transport ceiling | existing image limit |
| strained | at most 10 fps | up to 32 KiB |
| slow | at most 3 fps | use block fallback |
| blocked | defer until drain | skip |

An accepted false write enters blocked state immediately. A drain of at least
80 ms costs one level, and 300 ms goes directly to slow. Each recovery step
needs eight or more writable frame or fast drain samples spanning two seconds.
A new slow drain restarts recovery. Healthy classic ANSI retains its five fps
ceiling, cells keep their area limit and plain readers report zero motion fps.
Fixed-step simulation and input continue independently of scheduled painting.
Existing last-screen coalescing, control ordering and five-second stall cutoff
remain in force.

For known byte links use, for example,
`new TerminalSession(transport,{linkBytesPerSecond:12000})`. This positive
integer hint further caps scheduled motion and game rendering based on encoded
frame bytes (first sample then 1/8 weight per frame, minimum one fps).
Native images may consume at most a quarter second of that hint each.
Use adaptiveDisplay for automatic fallback. Cell transports reject byte hints
because serialization belongs to the host. This is a soft rendering target.
Direct flushes, input feedback, text, transfers, audio and cleanup controls
are not rate limited. Hosts requiring a hard wire cap must enforce it at
the transport and supply accurate write and drain signals.

## W10.8 client diagnostics

Run `taf studio --client-report` or `taf start src/app.js --client-report`
for a single JSON snapshot on standard error after terminal teardown.
The flag alone sends no queries. Add `--detect` for negotiated evidence, or
use `--profile ansi` or `--plain` separately for a traditional baseline.

For live host monitoring, sample the same session from an existing monitoring
loop. No extra reader, subscription, background timer or history is installed.

```js
import {clientDiagnostics} from '@lowtolerance/taf/term/client';
import {TerminalSession} from '@lowtolerance/taf/session';

const session = new TerminalSession(transport,{diagnostics:true});
const snapshot = () => clientDiagnostics(session,services.audio);
```

Pass the relevant host audio service if available. Omission reports silent
capabilities. Apps and their children use capabilitiesFor instead. The
diagnostic API rejects app views. Keep snapshots private to the host.
Schema 1 excludes addresses, version banners, environment strings, keystrokes,
screen content, sound identifiers and raw replies. It includes a normalized
client ID, so prefer aggregated counts for fleet monitoring.

- `negotiation` records status, outbound detection bytes and elapsed milliseconds,
  excluding separate audio setup. Passive paths issue zero query bytes.
- `observed` holds normalized evidence, including partial timeout replies.
  Missing means unknown. Observations never authorize features.
- `effective` reports session settings and the preferred currently writable
  automatic graphics protocol. An individual view may request less or fall
  back on size. `reasons` lists applicable conditions, not a unique root cause.
- `counters` is null unless diagnostics were enabled at construction.
  It includes local input-to-flush timings, queue pressure and drain delays.
  A slow drain takes at least 80 ms. Frame bytes count accepted byte frames,
  excluding separate controls, transfers and cell snapshots. Bitmap frames
  count accepted native packets. Reuses and fallbacks count unchanged native
  presentations and rejected component presentations respectively. These
  counters measure host behavior, not remote display latency.

## W10.9 application integration

For local stdio owned by the host, use the shared launcher. Its optional
detection enables confirmed keyboard, pointer and bitmap protocols. It does
not enable audio or clipboard access. Remote transports should use the
policy-controlled connection callback above instead.

```js
import {stdioTransport} from '@lowtolerance/taf/transport/stdio';
import {openLocalSession} from '@lowtolerance/taf/term/client';
import {runApp} from '@lowtolerance/taf/runtime';

const terminal = stdioTransport();
try {
  const session = await openLocalSession(terminal,{detect:process.argv.includes('--detect')});
  await runApp(session,app);
} finally {
  terminal.close();
}
```

Inside a running application, read `ui.capabilities` when rendering or handling
an event. It returns the same effective fields as `capabilitiesFor(ui)`.
Re-read after resize or backpressure. Keep keyboard controls when pointer is
false. Check drag separately for click-only clients. Use `ctx.encoding` for
text measurement and the existing animation scheduler for paced output.
The [adoption inventory](w10-ecosystem.md#w109-adoption-in-taf) lists the
bundled applications and tests.

## W10.11 · Client-rendered cell effects

In Web Studio, open **Effects** to preview a burst or ring and inspect the
exact one-second event. The preview runs the player locally. The server still
owns the underlying scene, input, collisions, damage and saves.

For a web host enable `allowEffects:true` on `attachWebTransport`. A compatible
client sends `effects:1` in its first hello and reports `reducedMotion:true` if
needed. The host must also opt in when creating media. Ordinary output remains
binary. An accepted effect is a single JSON text message on the same ordered
socket with the same backpressure accounting.

```js
const media = await negotiateMedia(session,{granted:true,consent:true,effects:true});
// After the base scene is committed, call once per effect.
const fx = media.effect({kind:'ring',x:12,y:5,radius:4,ms:600});
// During existing server draws, after drawing the base scene, before flush:
for (const cell of fx.sample(elapsedMs)) session.screen.put(cell.x,cell.y,cell.ch);
```

Use actual host grants and caller consent. Schedule draws just for this effect
only when `fx.route === 'server'`. Use the session cadence and restore the base
scene at expiry. The other routes return no sample cells. Plain readers, reduced
motion, congested or very low budget sessions, and missing grants use static
presentation. Unnegotiated web, SSH and Telnet callers can use the server draw
path. Keep all meaningful information in the base scene. Dispose media on exit.

Browser example using the browser-safe module from `@lowtolerance/taf/term/effects`:

```js
const player = effectPlayer({
  size: () => ({cols,rows}),
  reduced: () => matchMedia('(prefers-reduced-motion: reduce)').matches,
  paint: cells => replaceTransparentOverlay(cells),
});
socket.addEventListener('message', ({data}) => {
  if (typeof data === 'string') player.receive(data);
  else renderTerminalBytes(data);
});
socket.addEventListener('close', player.clear);
```

Call clear on app changes too. One transient overlay is active at a time.
Replacement cancels playback. Resizing or requesting reduced motion clears
the overlay. Coordinates are zero-based. Radius is 1–12, duration 100–1500 ms.
No executable code or asset references are accepted. Run
`node scripts/bench-effects.mjs` to compare payload bytes against actual screen
diffs, excluding base scene, connection setup and WebSocket framing.

### Separate SyncTERM experiment

On a loopback connection with SyncTERM 2.0 beta on Linux, a locally loaded
Wren script used Hook.onWire to match a fixed APC probe and Conn.sendText
to acknowledge it. A plain text marker did not trigger the wire matcher.
The script ran only in the test client. W10.11 sends no custom probes to
terminal callers. Stock SyncTERM does not advertise the web effects protocol.
Keep application traffic away from raw transfers and require a separate
explicit client grant before experimenting with any custom extension.

## 1.7 Wave 5 · Passive adaptive transport

SSH, Telnet and WebSocket sessions now observe the local writer backlog
before and after accepted writes. Custom byte transports can supply
`queuedBytes(): number | undefined`. Report the same queue in bytes each
time. Return undefined when unavailable. No new packets, readers or timers
are required. Use `adaptiveTransport:false` for the previous drain-only
behavior. The configured `linkBytesPerSecond` ceiling still applies.

A backlog spanning 120 ms provides a sample of bytes serviced per second.
If the queue makes no progress, pause scheduled output down to one retry
per second until it drains. A stall by itself supplies no rate sample.
A blocked writer can also end the sample on drain. TAF reserves 10% for
recovery, reacts immediately to lower rates and smooths increases. Four
steps of three or more clean writes each spanning at least half a second
remove the adaptive limit. A gap over 1.5 seconds contributes no evidence.
A writer with no sustained backlog never earns a speculative speed limit.
Watch `clientDiagnostics(session).counters.estimatedBytesPerSecond` with
diagnostics enabled. Zero means no estimate. Local buffering, SSH channel
windows, proxies and WebSocket callbacks can hide remote delays.

Scheduled timelines and fixed-step paints share this caller's budget.
Direct text, input, audio, control and simulation keep their existing clocks.
An unchanged screen emits no payload. Except in explicit native cell art mode, incremental diffs can replay
one to three identical same-style ASCII cells if cheaper than cursor motion.
Wide glyphs, style boundaries and colors remain intact.

For a host with its own game loop, construct one gate per caller. Supply
live numeric getters on the link for cumulative encoded bytes, current
queued bytes and writer busy state. Include the operator's bytesPerSecond
when known. An existing host probe and heard counter are optional.

```js
import {FramePace} from '@lowtolerance/taf/term/frame-pace';

const pace = new FramePace(link);
const scenery = pace.region(4);
const score = pace.region(15);
function present(state) {
  if (!pace.ready()) return;
  const background = scenery(lead => drawSky(state.time + lead), state.viewportRevision);
  const hud = score(() => drawScore(state), state.scoreRevision);
  if (sendLatestFrame(background, hud, state)) pace.sent();
}
```

Here sendLatestFrame returns true for an accepted frame, including a write
that signals backpressure. Count actual bytes. Cache immutable samples and
invalidate with a changed revision on resize or input. Draw the active
region from current state. The visual lead hint is capped at 100 ms and
uses half the measured probe turnaround plus projected serialization.
Keep it out of game state and input. No intermediate frames are queued.

## Kitty frame queries

Allow `kittyFrames` together with `kittyGraphics` to add four Kitty feature queries to the existing batch. Every requested key must come back before `caps.kittyFrames` is set. See [incremental Kitty frames](bitmap.md#incremental-kitty-frames).
