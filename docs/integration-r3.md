# TAF 1.7 integration R3

R3 brings host pacing, indexed graphics and multiplayer updates into the shared runtime. The [R2 text renderer](integration-r2.md) remains the baseline. Existing applications need no new option or dependency.

## Connect one caller

In the host's connection callback, keep the simulation and input reader independent of the display clock. The host chooses whether to request graphics. Leave the request off for text-only callers. Use the existing plain reader path for callers who need spoken descriptions.

```js
import {TerminalSession} from '@lowtolerance/taf/session';
import {detectClient} from '@lowtolerance/taf/term/client';
import {FramePace} from '@lowtolerance/taf/term/frame-pace';
import {indexedDisplay} from '@lowtolerance/taf/term/indexed';

async function openDisplay(transport, graphics = false) {
  if (graphics) await detectClient(transport, {allow:{indexedGraphics:true}});
  const session = new TerminalSession(transport);
  const pace = FramePace.forSession(session);
  const display = indexedDisplay(session, {request:graphics ? 'auto' : 'text'});
  return {
    session,
    paint(frame, description, hud) {
      if (!pace.ready()) return 'skipped';
      const mode = display.present(frame, description, hud);
      if (mode !== 'skipped') pace.sent();
      return mode;
    },
    reset:display.reset,
    close() { display.release(); session.close(); },
  };
}
```

Call `paint` after the application's FPS limit. Keep the latest state available for a later redraw. Drop intermediate presentation work before encoding. Drain, resize and disconnect belong to TerminalSession. Never queue a dependent delta separately from its predecessor.

### Pacing

The session gate reads the local writer backlog and charges accepted frame bytes between `ready()` and `sent()`. It excludes control traffic and honors a configured byte limit. A queue estimate describes the local writer. It cannot establish when a remote monitor refreshed. The SSH adapter disables Nagle before passing the socket to ssh2.

A session gate automatically probes while a granted IDX1 surface is active on SSH or Telnet with the standard decoder. Pass `statusProbes:false` to opt out or `true` to own status reports explicitly outside IDX1 as well. Automatic gates yield to an existing status owner. Plain readers, custom decoders, web and virtual terminals stay passive.

The initial 256,000 bytes/s budget doubles on prompt replies until congestion, then grows by 10% on prompt replies. The ceiling is 3.2 MB/s. Automatic startup samples at most once per 120 ms, then once per 400 ms. Explicit probes retain the 400 ms interval. Only one unnumbered DSR may be outstanding. After 1.5 seconds without a reply the gate returns to passive pacing while reserving the slot until a late reply clears it. Configured limits still apply. Status timing measures terminal response, not monitor presentation.

A strained writer permits a bounded IDX1 recovery frame up to 96 KiB within the existing quarter-second byte budget. Other bitmaps retain the 32 KiB limit. Severe pressure still disables optional images. Recovery after fallback starts with a fresh key.

Run `node --test test/r3-slow-link.test.js` to exercise real encoded frames against a virtual downstream FIFO. Reported age includes simulated serialization only.

### Native indexed images

The host sends an XTVERSION query only through [client negotiation](client-negotiation.md). A complete response containing the separate IDX1 token and explicit host permission can grant native output. Ordinary Kitty, terminal names and color depth cannot grant it. A host with equivalent independently verified evidence may set `transport.caps.indexedGraphics` for that caller. Never store it as a profile preference.

Pass a tightly packed 320×200 `Uint8Array` of indices and a 768-byte `Uint8Array` palette of RGB triples. Apply source-specific conversion before handing the frame to TAF. A DOS producer expands its DAC values. A game with gamma correction supplies its final display palette. Preserve the native plane. A 640×480 VGA frame, padded rows or RGB565 pixels use the normal adaptive path. ANSI 16, CP437, plain output, cells, disabled graphics and byte limits all take precedence.

`present` returns the selected mode. Cell output can draw a last-row HUD. Include essential information in the description and in the native artwork if the pixel view is exclusive. Live graphics revocation orders deletion before the replacement screen. Reset after external reference loss. A new owner, resize, ordinary flush or raw transfer retires the image. The next native frame starts with a key.

The [standalone codec](../packages/taf-indexed/README.md) preserves palette-only deltas and the 30-frame key interval. The optional `motion:true` search adds a bounded set of candidates and a 64 KiB table per active encoder. It can reduce bytes on pans. Results depend on the scene, so measure both modes before enabling it.

## Multiplayer

The [room sender](game-replication.md) reuses immutable entity changes for equivalent views. It evaluates visibility and private metadata on every read. Different acknowledged baselines, delayed spectators and returning players can each require different packets. No change to the packet format or consumer API is required.

## Reproduce

Use Node 22.5 or later with the locked development dependencies. Run `npm ci --ignore-scripts` and `npm run pretest` in a disposable checkout.

- `npm run check:r3` includes the earlier display matrix, exact palette and index decoding, two simultaneous grants, blocked cleanup, idle and delayed clients, private projections, dropped acknowledgements and reconnects.
- `npm run check:game-network` runs a separate four-player loopback with a delayed spectator.
- `npm run bench:r3` sends 20 measured inputs per viewer after two warmups, with one and eight simultaneous viewers. It uses ephemeral SSH keys, Telnet and WebSocket on IPv4 loopback. Each input waits for the matching decoded screen before the next round. ANSI 16 passes through CP437 decoding. The three text tiers check the rendered HUD and raster in headless xterm.js. The graphics tier compares every palette and index byte with an independent IDX1 decoder. The harness uses byte counts to frame the received stream without adding wire markers.
- `runs` reports application bytes, input-to-decode latency and sender presentation time. `motion` compares the same 22 synthetic frames including warmups, a still, a palette change, pans and a cut. RSS is a sampled process total including all clients and garbage collection. Timings are observations. This test cannot establish WAN performance, licensed gameplay, GPU presentation, physical accessibility or visual quality.
