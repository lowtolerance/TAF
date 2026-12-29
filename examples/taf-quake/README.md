# TAF-Quake · 1.7 experiment

A trusted host can lend a TAF TerminalSession to an external software-rendered
WinQuake process, then take it back at the lobby exit. The example lives on the
1.7 experimental branch. The framework package version, exports and existing
applications are unchanged. No engine binary or game data is included.

## Try it locally

1. In this branch's root, run `npm ci --ignore-scripts --no-audit --no-fund` and
   `npm run audio:setup`. Use Node 24 or 26. Change to `examples/taf-quake`.
2. Follow [the native build](native/README.md) with the pinned external GPL
   engine checkout. Keep the executable, data and saves outside the repository.
3. Put trusted, compatible PAKs in `DATA/id1/pak0.pak`, `pak1.pak` and so on.
   Use your own files. The reproducible test fixture is the independent
   [LibreQuake Lite 0.09-beta release](https://github.com/lavenderdotpet/LibreQuake/releases/tag/v0.09-beta).
   Its extracted `lite` folder is DATA. The test ZIP SHA-256 was
   `428e736b2f01d953e09a08c60bee975bdc4a0ac2219e97fa095c8af41754da83`.
4. Run either entry point below, substituting absolute paths. The last two
   arguments are optional. Use a free range of three consecutive UDP ports.

```sh
node web.js ENGINE DATA SAVES start 26000
node local.js ENGINE DATA SAVES start 26000
```

Open the printed loopback URL for the web example. Open independent tabs
for different callers. A browser tab holds a random identifier in session
storage for reloads on the same origin. A new port or a lost tab can make
a preview save inaccessible. The local terminal uses one identity, local.
A BBS must supply its own stable authenticated account ID. The example web
server is for a private test machine only.

### Playing

| Key | Lobby |
| --- | --- |
| 1 / 2 | New solo campaign / resume last valid checkpoint |
| 3 / 4 | Deathmatch / co-op |
| 5 / 6 | Teamplay, red / blue |
| S | Offer a silent spectator view for multiplayer, initially off |
| B / Scores | Cycle deathmatch, co-op and team boards with map, round time, shared scores and viewer counts |
| Arrows / W | Select a shared view / watch |
| Left / Right while watching | Switch shared cameras without leaving spectator mode |
| P / F while watching | Arena roster with picture-in-picture / full screen |
| Q or Escape | Return to lobby, then return to the host |

Move with WASD, turn with the arrows, look up or down with Page Up or Page Down.
Hold R to run. Jump with Space, fire with F or left click, change weapons with
1–8 or Enter, and hold Tab for scores. Click the browser canvas to capture the
mouse. Right click jumps. On terminals with mouse reporting, drag to aim and
fire, or Shift-drag to aim. Legacy keyboard reports produce taps. On touch
screens, use the keypad, drag to aim, tap to shoot or hold a second finger to
fire. Use Menu keys to switch to save and load controls. Enable sound from
the page after connecting.

F5 saves and F9 loads in solo. Save before leaving. Death or an intermission
can prevent a save. A new campaign does not replace an old checkpoint until
you save it. Each successful save rotates one validated previous generation.
Resume falls back to it if the current file is missing or fails its checksum.
Checksums detect damage only. Keep the directory private and backed up.
There is no multiplayer campaign save or automatic save on disconnect.

## Host integration

```js
import { createQuake } from './examples/taf-quake/index.js';

const door = await createQuake({
  engine, dataDir, saveDir,
  port: 26000, maxPlayers: 8, maxSpectators: 8,
  // Example choices for LibreQuake Lite
  maps: {solo:'start',dm:'lq_e0m1',team:'lq_e0m1',coop:'start'},
  rotation: {dm:['lq_e0m1','lq_e0m5']},
  roundSeconds: 600, reconnectMs: 30000,
  canWatch: (viewerId, playerId) => policy.allows(viewerId, playerId),
});

// In the host's existing input handoff, one call per connected account.
await door.run(session, {id: String(account.id), name: account.handle});

// At host shutdown, after stopping admission
await door.close();
```

Create one service per host, share it across callers, and stop the parent
reader while it owns a session. The example expects this TAF tree, including
its internal pointer and key-phase ownership hooks. Keep this adapter outside
untrusted application code. `run` returns without closing the terminal.
`play(session,caller,{rule,team,share,resume})`, `list(caller)` and
`watch(session,caller,slot)` support a custom lobby. Each rule gets a separate
on-demand dedicated process. The three ports are deathmatch, co-op and teamplay
in order. Servers stay up between games until shutdown or failure. A fresh
join can restart a failed server. Existing players must rejoin. The global
seat limit includes solo clients. Spectators do not run another engine.

### Q8 multiplayer sessions

Rebuild the native bridge for Q8. The lobby counts live players separately per
rule. B opens the boards. Only players who enable sharing and pass the host's
viewing policy appear by name there. Hold Tab or the in-game Scores button
for the native match scoreboard. The lobby boards rank shared players by
native frag count. Co-op uses the game's own score meanings.

On an unexpected disconnect the native multiplayer client stays in the match
for 30 seconds by default. Input is released, the view is unlisted and
spectators return to the lobby. The match continues and the character can
take damage. Reconnect in the original tab or reload it. The same account
automatically reattaches through `run`. Sound requires a new gesture.
A new tab with a different ID cannot claim the seat. Explicit exits, expired
seats, solo sessions, process loss and server shutdown do not use this path.
Set `reconnectMs` to zero to release immediately, or up to 120000. Host
adapters can call `canResume(caller)` then `play(session,caller,{rejoin:true})`.

Use `standings(caller)` for room summaries and filtered scores. Rotation
is opt-in per rule. Use distinct compatible BSP names from the configured
PAKs and omit the extension. The first entry sets the starting level. A
multi-map room advances while players are live, with a default ten-minute
round. Host code may call `advance('dm')` to request the next map. The
display updates when the dedicated engine reports the new level. Native
level transitions can briefly interrupt delivery. No caller supplies a
console command or map path.

Run `node check-q8.js ENGINE DATA` for the private temporary LibreQuake
integration test, including seat recovery, spectator access, expiry and
manual and scheduled map changes.

Use only reviewed game directories. `game` defaults to `id1`. A mod adds
`DATA/<game>/pak0.pak` and consecutive files up to pak9. Put compatible
QuakeC and BSPs inside the packs. The native engine's original limits apply.
Choose an appropriate map per rule. For example, LibreQuake Lite's
`lq_e0m1` has no co-op starts. The port and content must be consistent across
all clients. Replace data only with the service stopped. Changing pack bytes
selects a different save namespace. Each process copies or reflinks the packs
to a temporary directory. Budget disk space accordingly. Use a low-privilege
account, private temporary storage and a dedicated network namespace or
isolated machine. The legacy engine trusts local peers and content. Port
forwarding and untrusted caller uploads are outside this experiment.

### Presentation and controls

* Default native resolution is 320 × 200 at 30 ticks/s. Set width to an
  8-pixel multiple in 320–640, height to 200–480, and fps to 10–60. This is
  a host setting. Each session adapts presentation to geometry, motion
  settings, grants and writer pressure. Screen readers get a status description,
  without spatial game narration.
* TAF selects Kitty, Sixel or text from the actual session grants. The trusted
  browser example additionally accepts bounded, asynchronously compressed
  indexed frames via `pixelSink`. The example web client and server use the
  [lossless delta protocol](BANDWIDTH.md) together. Other hosts keep the
  original independent frames unless they opt in. On the optimized path
  the server retains up to 16 pending indexed frames (1 MiB of payload maximum) per viewer during bursts.
  The browser invalidates pending decodes on exit.
  PiP keeps a cell fallback under a reserved region. Slow Sixel links have a
  separate presentation cap. Input edges and native simulation continue.
* The engine mixes positional effects to little-endian stereo PCM at 22,050 Hz.
  Supply either an optional TAF Audio `audioService` or a consent-checked
  `audioSink`. The browser uses the effects bus, unlocks on a gesture and
  drops backlogged audio. Ordinary terminals and spectators are silent.
  No soundtrack or CD playback is included.
* Callers can supply `touch` with a subscribe method, `ready`, `notice` and
  `lobby` callbacks. Only the trusted host receives diagnostics such as PID,
  state from `observe` and native stderr from `log`. Never relay stderr to a
  terminal or accept raw engine commands. See [web.js](web.js) for the
  validated per-session transport and [client.js](client.js) for focus loss.

## Validation

Run these inside this example. The native and browser-game checks assume
the specific free test fixture above. They create disposable save roots.
The optional browser checks take a directory with playwright-core installed.
They default to Chrome, or set TAF_CHROMIUM to a Chromium executable.

```sh
node --test *.test.js
node check-native.js ENGINE DATA
node check-web.js PLAYWRIGHT_DIRECTORY
node check-browser-game.js ENGINE DATA PLAYWRIGHT_DIRECTORY
node check-lossless.js ENGINE DATA lq_e0m1
node baseline.js
node bench.js ENGINE DATA lq_e0m1 dm legacy 6 29501
node bench.js ENGINE DATA lq_e0m1 dm indexed 6 29501
```

The last command accepts solo, dm, team or coop and a presentation of
indexed (lossless deltas), legacy (full frames), web (Kitty), sixel or ansi. Choose a compatible map. See
[bandwidth results](BANDWIDTH.md) and the original [measurements and limits](BENCHMARKS.md).

### Browser delivery with eight real clients

From this directory, use a separate DEPS directory containing Playwright Core.
Install Chromium there and point TAF_CHROMIUM at its headless shell, or use
installed Chrome. Supply absolute paths for ENGINE, DATA and DEPS.

```sh
node bench-browser.js ENGINE DATA DEPS 60 29817
node bench-browser.js ENGINE DATA DEPS 60 29817 video-only
```

Each Chromium context joins the same deathmatch with its own identity and
repeatedly turns, moves and fires. The default run enables stereo by touch
and requires audio packets. The second command leaves sound off. Both use
software rendering and 640×520 viewports with the native 320×200 image.
After warmup, all callers share one timed window. The benchmark counts
incoming video packets, main canvas pixel writes and animation callbacks
observing a newly written visible image. A burst of writes between refreshes
counts once. At a window boundary these counters may differ by one or more
frames in flight. The final count is the basis for FPS. It measures browser
delivery up to the visible canvas, excluding physical display scanout.

Intervals are in milliseconds. Compare p95 and p99 to the 33.3 ms frame
period. The over66 counter flags gaps longer than two periods. rafMax
tracks the longest interval between animation callbacks, including those
without a new image. wireMax tracks the longest gap in page-side packet
arrival. Mbps includes video and enabled sound payloads only. The results
depend on the machine running the browser as well as the game server.

### Windows browser output

The bundled Windows loopback host offers a separate streaming HTTP
response for ordered output. WebSocket input, connection lifetime and
keepalives remain in place. Only the bundled client asks for a ticket.
The ticket is single use, bound to its live socket and accepted only in
a same-origin POST header before the terminal hello. No ticket goes into
the URL. The client commits to the response only after receiving headers.
If negotiation takes over 900 ms, the client falls back to the original
socket. A full HTTP connection pool can cause this when many tabs use
one browser profile. A broken active stream ends its session rather than
replaying a partial delta chain on a different channel. Linux keeps the
existing socket path. Set TAF_TEST_STREAM=1 to exercise the Windows path
in a local Linux test.

The HTTP stream uses a four-byte little-endian length with the high bit
set for UTF-8 JSON status messages. The other messages contain the exact
terminal, video or stereo payload. Length and output limits are checked
before allocation. Compression, consent, per-viewer references, input
validation and backpressure limits are unchanged. Native Windows clients
use a process-local high-resolution waitable timer when available. No
system-wide timer settings are changed.

Run the strict session test with a current Playwright Core and Chrome.

```sh
node bench-browser.js ENGINE DATA DEPS 90 29817 stereo --verify
```

The test samples the left and right Web Audio outputs before the destination,
requires both to carry signal and reports server queue drops separately
from rejected socket writes. The optional timing gate checks every client
for 29.95–30.05 visible FPS, a 95th-percentile interval at most 50 ms and
a maximum interval at most 100 ms. The peak check confirms playback on
both channels. The separate lossless replay checks every source sample.

See [Q8 multiplayer verification](Q8.md) for the Windows and Linux results.
