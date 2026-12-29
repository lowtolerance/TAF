# TAF-Quake measurements · December 29, 2026

For the current lossless web path see [bandwidth results](BANDWIDTH.md).
These are the original independent-frame measurements.

The example defaults to four players across all modes. Eight is a tested
short concurrency point. Measure again on the intended host before raising
the limit. At eight moving players the measured indexed video and stereo
PCM together needed about 67–69 Mbit/s outbound before network overhead.

## Early measurements

Before completing the service, `node baseline.js` used one 320 × 200 moving
synthetic pattern per TAF session and 80 × 25 output. It generated four warmup
batches and measured 30 batches with no throttling. Here is the mean for a
batch of eight callers on one Node thread.

| Presentation | Linux ms | Windows ms | Bytes per caller per frame |
| --- | ---: | ---: | ---: |
| Web Kitty | 8.30 | 10.04 | 21,565 |
| Sixel | 24.40 | 28.18 | 91,703 |
| ANSI | 9.27 | 11.11 | 16,014 |

The pattern compressed much better than a real moving scene. The first Linux
deathmatch measurement with eight clients on the Kitty path averaged 23.3 fps
at 1,425 kB/s per player and 39.5 ms p95 event loop delay. The initial indexed
run averaged 30.0 fps at 977 kB/s and 6.6 ms. Those were separate four-second
samples of the developing code. Frame contents varied. The improvement came
after replacing the RGBA process pipe and synchronous web RGB encoding with
a palette, byte indexes and asynchronous compression. The terminal paths
still use TAF. Sixel presentation is rate limited separately.

## Native deathmatch

Code revision `8859b988`. Native software rendering and a single dedicated
server with independent client processes. LibreQuake Lite 0.09-beta, map
`lq_e0m1`, 320 × 200 at 30 Hz. One half-second warmup and six seconds per
caller count. Inputs alternate turning with periodic fire and movement.
`node bench.js ENGINE DATA lq_e0m1 dm legacy 6 29501`

* Debian 13 x86-64, Node 24.24.0 and GCC 14 in an isolated workspace.
* Windows 11 x64, Node 26.15.1 and Zig 0.13 in a temporary checkout.

The video writer and audio sink counted bytes in memory. FPS counts frames
accepted by that writer. Each kB/s column is per caller in decimal units.
Node CPU includes the encoder pool, excludes native clients and server, and
uses 100% for one logical CPU. The p95 column is Node event loop delay sampled
at 5 ms resolution. OS timer granularity affects this value.

| Host | Players | Mean fps | Lowest caller fps | Video kB/s | PCM kB/s | Node CPU | Node RSS MiB | p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Linux | 1 | 27.2 | 27.2 | 1070.8 | 85.6 | 31.6% | 89.6 | 6.4 |
| Linux | 2 | 27.2 | 27.2 | 870.2 | 86.2 | 40.0% | 93.9 | 6.3 |
| Linux | 4 | 27.9 | 27.8 | 924.6 | 87.6 | 63.2% | 96.4 | 6.8 |
| Linux | 8 | 29.9 | 29.8 | 981.8 | 88.2 | 77.7% | 97.1 | 6.4 |
| Windows | 1 | 30.0 | 30.0 | 948.7 | 88.2 | 7.8% | 77.2 | 16.2 |
| Windows | 2 | 30.1 | 30.1 | 917.7 | 88.4 | 15.3% | 61.3 | 16.2 |
| Windows | 4 | 30.0 | 30.0 | 993.3 | 88.1 | 23.4% | 97.1 | 16.4 |
| Windows | 8 | 30.1 | 30.1 | 958.4 | 88.6 | 27.6% | 108.6 | 17.7 |

The first Linux run overlapped the end of the framework checks. A separate
repeat averaged 28.1, 29.7, 30.0 and 30.1 fps respectively. At eight players
the repeat used 976.4 kB/s video, 88.2 kB/s PCM per player, 65.4% Node CPU,
90.7 MiB Node RSS and 6.0 ms p95 loop delay. Each Linux native client used
about 14.2 MiB RSS at that sample. Server RSS and total machine CPU were
not measured. Short samples and asynchronous frame boundaries can produce
small deviations above 30 fps. These runs do not establish public internet
latency, sustained capacity, or production VPS headroom.

## Functional checks

Both systems passed the following checks with the example code at the
revision above.

* `node --test *.test.js` passed 23 tests covering input, blocked output,
  palette conversion, audio policy, connection ownership, parser bounds,
  file isolation and failed launches.
* `check-native.js` verified movement, aiming, ammo and nonzero stereo PCM,
  checkpoint save and reload, damaged-file recovery and account isolation.
  Each multiplayer rule ran with four callers and a read-only spectator.
  The tests observed actual TAF Kitty, Sixel and ANSI output in memory and
  checked seat limits, roster visibility, exit and reader cleanup.
* `check-browser-game.js` used Chromium 140 on Linux and Chrome 159 on
  Windows. It exercised native solo touch firing and reload, two simultaneous
  deathmatch players, pointer-lock aiming and firing, a third browser view,
  PiP, fullscreen restoration and lobby return.
* `check-web.js` independently exercised synthetic known pixels, keyboard,
  touch and cleanup. A left-only diagnostic signal measured about 0.365
  peak on the left and zero on the right before Web Audio output. Mute
  and consent were exercised. Physical speakers and terminals were untested.

The Linux framework `npm run verify` ran during development and passed,
including the offline package rehearsal. Its main discovery pass reported
1,420 passing and one Windows-only skip. The last four focused cases and
final PiP and mouse refinements were subsequently checked with the focused
suites on both systems. Windows ran the example checks only. Tests used
the free fixture, without the commercial campaign, production network,
real accounts, existing save files, GitHub Actions or endurance jobs.
