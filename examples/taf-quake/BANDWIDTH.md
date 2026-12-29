# Lossless web transport · 1.7 experiment

The new browser transport preserves the indexed image, every palette entry,
the native 30 Hz target and the stereo 22,050 Hz signed 16-bit mix. Rendering
resolution, motion settings, controls and the terminal encoders are unchanged.
Ship the bundled web client and server together. Existing host integrations
keep the independent-frame format by default.

## Matched replay

`node check-lossless.js ENGINE DATA lq_e0m1` runs one native client, captures
its output in memory, and passes the exact same frames and samples through both
encoders. Verification compares each decoded palette and index buffer, expanded
RGBA pixels, and each stereo PCM packet byte for byte. Each OS captured its own
sequence. The two runs had **zero mismatches**.

| OS | Frames | Pixels | Stereo pairs | Original bytes | Optimized bytes | Saved |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Linux | 180 | 11,520,000 | 139,531 | 6,012,380 | 3,714,506 | 38.22% |
| Windows | 180 | 11,520,000 | 132,402 | 5,997,330 | 3,587,167 | 40.19% |

A separate unpaced pass encoded eight staggered copies of the trace with
independent references. Each path delivered all 1,440 frames on each platform.
Optimized batches took 7.70 ms on average and 11.90 ms at p95 on Linux,
5.76 ms on average and 7.75 ms at p95 on Windows. The 30 Hz frame budget
is 33.33 ms. This isolates encoder cost. It excludes native rendering,
network transit, decoding and display. Compression can cost extra CPU.
On Windows the old encoder took 2.75 ms per batch on average.

## Native deathmatch

Code at `7607d45a`, compared with the original web transport from `e7be7524`.
One server, a separate native client per player, 320 × 200, scripted turns,
movement and fire. Same free fixture and [builds](BENCHMARKS.md). Reproduce
with these commands in the example directory.

```sh
node bench.js ENGINE DATA lq_e0m1 dm legacy 6 29501
node bench.js ENGINE DATA lq_e0m1 dm indexed 6 29501
```

The table shows the aggregate video and audio payload rate, in decimal
Mbit/s, over six seconds after a half-second warmup at each load. FPS is
the mean per player accepted by the in-memory writer. Network and protocol
overhead beyond the application packets is excluded. Windows legacy rates include the original run's measured video and raw PCM,
rounded to 0.1 Mbit/s. Linux used the two benchmark modes above consecutively
on the same host, optimized first.
The scenes vary between matches, so use the matched replay for compression
ratios at identical visual output.

| OS | Players | Old Mbps | New Mbps | Old fps | New fps |
| --- | ---: | ---: | ---: | ---: | ---: |
| Windows | 1 | 8.5 | 4.5 | 30.0 | 30.0 |
| Windows | 2 | 16.0 | 8.7 | 30.1 | 30.0 |
| Windows | 4 | 34.5 | 19.9 | 30.1 | 30.0 |
| Windows | 8 | 68.8 | 47.4 | 29.9 | 29.9 |
| Linux | 1 | 7.3 | 4.0 | 25.8 | 27.5 |
| Linux | 2 | 14.5 | 8.7 | 27.0 | 27.6 |
| Linux | 4 | 32.3 | 16.9 | 29.3 | 24.8 |
| Linux | 8 | 64.3 | 44.3 | 27.8 | 28.5 |

Linux timing varied, including the native simulation. At four players the
two source rates were 29.9 and 26.8 fps respectively in the above rerun.
At eight players the sources were 29.3 and 29.0 fps. A single timing run
cannot establish a sustained frame-rate guarantee.

A longer Linux comparison reversed the order and used ten seconds per
load. This includes slower readings. Source fps is the rate at which the
host received complete native frames, before web encoding.

| Players | Old Mbps | New Mbps | Old source fps | New source fps | Old delivered fps | New delivered fps |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 7.9 | 6.0 | 29.6 | 29.9 | 28.2 | 29.9 |
| 2 | 16.1 | 9.9 | 29.5 | 29.9 | 28.6 | 29.5 |
| 4 | 34.6 | 17.8 | 29.9 | 28.1 | 29.5 | 26.3 |
| 8 | 68.3 | 43.8 | 29.4 | 28.2 | 28.8 | 27.5 |

A final six-second optimized Linux repeat delivered 26.5, 27.0, 28.5 and
29.1 fps at 1, 2, 4 and 8 players respectively. At eight players the payload
was 46.5 Mbit/s.

The bandwidth savings in slower runs include fewer frames. For the eight-player
ten-second runs,
dividing video kB/s by delivered fps gives 34.0 kB per frame before and
22.1 kB after. The unchanged 30 Hz target can still be missed. Recheck
on the intended host before increasing the four-seat default. These tests
did not measure capacity on a production server.

## Wire format and recovery

Each WebSocket binary message carries one application packet or ordinary
terminal output. Run the server and browser from the same checkout. For a
custom host, enable `deltaPixels:true` only on an ordered reliable connection
with a compatible decoder and provide `refresh()` returning a counter that
changes on resync requests. Return false from `pixelSink` on backpressure.
Use a separate encoder and decoder per viewer.

* Prefix 1 keeps the original full-frame encoding. A one-byte message clears
  the overlay. Otherwise the header carries little-endian width and height
  and a zlib stream of 768 RGB palette bytes followed by one index per pixel.
* Prefix 2 has a sequence byte and a mode byte. Mode 0 repeats the previous
  frame, 1 uses motion residuals, 2 prepends a changed palette to those
  residuals and 3 replaces just the palette. Modes 1 and 2 use independent
  zlib streams. Each 16 × 16 tile has a signed little-endian byte offset
  into the previous image, with -32768 selecting unpredicted indices.
  The vector table precedes scanline-ordered values. Zero means equal to
  the predicted index. All other indices are transmitted in order with
  zero reserved. An imperfect prediction costs bytes but loses no detail.
* The first frame, each resolution change and every 90th interval get a
  full image. Only accepted packets advance the reference. A missing
  sequence, bad packet or decode backlog invalidates pending work and asks
  for a fresh image. The last valid image stays visible. PiP and exit clear
  the reference. The server buffers up to 16 frames (1 MiB maximum) and the browser queues up to 16 packets plus 12 decoded frames. As before,
  slow writers may skip frames under sustained pressure.
* Prefix 0 is unchanged raw stereo PCM. Prefix 3 carries a stereo sample-pair
  count and independent blocks of up to 32 sample pairs. The codec stores
  signed differences of left and right-minus-left as packed unsigned codes,
  with optional sparse masks. Uncompressible packets use the raw format.
  There is no delay to collect multiple packets, and a bad packet cannot
  affect decoding of the next one.

All 31 focused tests passed on Linux and Windows. Both systems also passed
`check-native.js`, `check-web.js` and `check-browser-game.js`. These cover
a deliberately missing delta in Chromium, indexed pixels, mute and stereo
output, real mouse and touch input, campaign recovery, all three multiplayer
modes, PiP and lobby return. No production traffic was used.

## First pacing retest (superseded)

The native loop previously discarded timing debt after late wakes. Passing
the resulting short intervals to Host_FilterTime could also suppress a
frame. Linux now sleeps to absolute monotonic deadlines. Both builds at that revision step
simulation at the requested interval, catch up within three ticks and
resynchronize after longer stalls. The indexed server queue now accommodates
a frame plus three catch-up ticks. Longer backlogs still shed stale video.

Eight seconds per caller count with the indexed command above gave these
mean FPS at the session writer. These rates exclude browser presentation.

| Host | 1 | 2 | 4 | 8 | 8 callers incl. audio |
| --- | ---: | ---: | ---: | ---: | ---: |
| Windows | 30.1 | 30.0 | 30.1 | 30.0 | 47.7 Mbit/s |
| Linux | 30.1 | 30.1 | 29.7 | 29.6 | 48.0 Mbit/s |

A separate six-second Linux sweep dipped to 27.2 at four callers and
29.3 at eight. Both eight-caller runs received 30.0 FPS from the engines.
Lossless comparisons on 180 frames and 132,300 stereo pairs per host
saved 37.82% on Linux and 40.1% on Windows with exact reconstruction.

A 12-second Linux repeat after video capture finished gave 30.0, 29.7,
29.5 and 28.9 FPS respectively (eight callers at 47.1 Mbit/s, source
30.0 FPS). Increasing the libuv thread pool to eight in a separate
eight-player trial gave 29.1 FPS. Sustained 30 FPS at the writer remains
unverified under contention.

## Eight-caller recovery retest

Run from this directory with the same Lite data and an isolated UDP range.

```sh
node bench.js ENGINE DATA lq_e0m1 dm indexed 60 29501 eight
```

A Linux diagnostic run with seven catch-up ticks and an eight-frame queue
showed a 448 ms event-loop delay, 28.9 FPS at the source, 28.3 FPS at
the session writer and 16–48 frames discarded per caller. Replaying
overdue ticks immediately made recovery compete with compression.

The native scheduler retains at most one second of debt and spaces
recovery ticks by at least half a nominal interval. Fixed simulation
steps preserve game speed after brief stalls. Longer stalls resynchronize
instead of replaying an unbounded queue. A larger zlib output buffer
reduces callbacks without changing compression level or pixel format.
The first paced minute with eight queue slots reached 30.0 source FPS
but three callers overflowed once each. The final indexed queue caps
pending payload at 16 frames or 1 MiB per caller, whichever comes first.
The subsequent browser fix evicts only the oldest pending frame on overflow. Non-indexed paths keep one slot.

Two 60-second Linux runs averaged 30.0 FPS for the slowest caller and
30.0 FPS overall, with zero queue drops on all eight streams. Combined
payload including stereo was 43.8 and 41.1 Mbit/s. The second run recorded
1,802–1,804 frames per caller over the actual timer window. The largest
event-loop delays were 99.5 and 345.5 ms. These are session writer rates.
Recovery cannot guarantee even 33 ms spacing or browser presentation
during a host pause. Audio and video replay verified 132,300 stereo
pairs and 11,520,000 pixels exactly, saving 38.03% versus legacy.

The [standard Windows Server 2022 run](https://github.com/lowtolerance/TAF/actions/runs/52534173539)
measured 30.0 FPS per caller, 1,801 frames each, zero queue drops,
21.7 ms maximum loop delay and 43.4 Mbit/s combined over the same nominal
minute. Its exact replay saved 39.04%. Both platforms passed 31 focused
tests and native campaign, deathmatch, team and co-op checks. Linux also
passed the Chromium gameplay and stereo checks.

## Browser presentation

The server benchmark cannot detect images overwritten between browser
refreshes. The web client now inflates typed arrays directly, reuses the
canvas image, decodes residuals into their final buffer and expands pixels
using packed palette lookups on little-endian hosts. It queues decoded
images separately from the ordered compressed stream. Each animation
callback presents at most one image. The client follows the engine's
announced period and uses spare refreshes to recover a burst. Clearing a
view cancels scheduled presentation as well as invalidating stale decodes.
The browser regression sends six back-to-back palette changes and verifies
each color appears in order on a different refresh.

Eight headless Chromium 140 callers, measured at the visible canvas over
60 seconds with sound off, using the same runner for a 15-second baseline
per OS. Each row covers the range of individual callers. For commands and
metric definitions see [the browser benchmark](README.md#browser-delivery-with-eight-real-clients).

| Platform | FPS | Earlier p95 gap | New p95 gap | Worst gap | Gaps over 66.7 ms total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Ubuntu 24.04 | 29.97–30.00 | 37.9–49.0 ms | 34.8–38.9 ms | 122.1 ms | 2 |
| Windows Server 2022 | 29.98–30.00 | 49.6–50.4 ms | 34.7–35.4 ms | 66.1 ms | 0 |

Each page received 1,800 video packets. Across the eight callers, Linux
showed 14,396 updates and Windows 14,395. Window boundaries, scheduling
and frames still in flight affect these counts. The Linux page with the
122.1 ms gap also saw a 108 ms gap between animation callbacks and 119 ms
between packets. The lossless replay saved 38.45% and 39.90% respectively,
with no changes to indices, palette entries or stereo samples. The video
and replay measurements preceded a separate hosted audio startup timeout.
The shorter baseline is useful for typical spacing, not comparing maxima.

### Final matched stereo runs

The [paired browser run](https://github.com/lowtolerance/TAF/actions/runs/52539197864)
used Chromium Headless Shell 161.0.8219.4 and an updated Playwright Core.
Both builds ran for 60 seconds on the same runner per OS, with sound on in
each of eight independent contexts. The benchmark ran the new client first
and then restored the browser and transport code from 3be5db4f for comparison.
The patched native save formatter was common to both. Save, restore, native
multiplayer and Chromium checks are configured for the updated application. The
matched lossless comparison uses identical frames and samples, whereas
live sessions can show different scenes and therefore use different bandwidth.

On Ubuntu 24.04 both versions showed 1,800 updates per client (30.00 FPS).
The mean of the eight per-client p95 frame intervals fell from 38.52 to
34.93 ms. The largest gap fell from 69.0 to 56.4 ms. One gap exceeded
66.7 ms before and none after. The matched replay saved 40.43%.

These are isolated loopback tests. On a separate shared Linux workspace,
a stereo run measured 29.65–29.80 FPS, and a heavily contended repeat
measured 21.00–22.02 FPS. In the latter, animation callbacks themselves
paused for up to 1.88 seconds and page-side packet arrivals for up to
2.01 seconds. A bounded buffer can absorb ordinary jitter but cannot paint
during a browser scheduling pause. These figures do not establish a WAN
latency guarantee or a minimum hardware specification.

In the corresponding Windows Server 2022 Chromium 161 run with audio,
the new client averaged 13.38 FPS across all eight callers. Two clients
received 30 FPS, while six received only 5.97–10.10 FPS. Incoming audio
also fell on those six. The longest browser animation callback interval
was 41 ms, whereas the longest gap between incoming video packets was
1,224 ms. The old-client run lost seven connections, invalidating that
comparison. These results do not isolate a specific cause. The lossless
replay saved 40.07%, and all 32 focused tests and native checks passed.

A [Windows follow-up](https://github.com/lowtolerance/TAF/actions/runs/52540252340)
used the updated test driver on a single runner with stereo enabled for both
60-second runs. Installed Chrome 159.0.8154.59 averaged 24.04 FPS
(12.75–30.03 per caller). Chromium Headless Shell 140.0.7339.16 averaged
29.99 FPS (29.98–30.00 per caller). The shell received 1,800 packets per
caller and showed 1,799–1,800 updates each, with a maximum gap of 56.4 ms
and no gaps over 66.7 ms. It passed the browser sound, gameplay and burst
checks. The exact replay saved 39.87%. Different browser binaries and
runners cannot establish a universal release cutoff or guarantee. In
particular, newer Windows Chrome with stereo still needs investigation.

## Windows output transport follow-up

A 22-second control run could not reliably reproduce the Windows stall.
During a longer failure, animation callbacks were still running and native
queues reported zero discards, while several WebSocket send queues hit
the existing backpressure limits hundreds of times. Audio as well as
video was rejected. Grouping writes and adding WebSocket ping frames
did not reliably solve this. Neither experiment is enabled.

The Windows loopback host now uses a same-origin HTTP response negotiated
over the caller's WebSocket. The socket continues to carry input. A four-byte
length prefix preserves packet boundaries independently of fetch chunking.
This change removes the dependency on WebSocket send throughput for the
bulk stream. The measurements do not establish the underlying OS or browser
cause. Linux still uses the original WebSocket transport.

Windows uses a one-shot wake timer. At 30 FPS, the streamed client allows
a half-frame startup margin (about 17 ms, quantized to the display refresh)
when only one frame is ready. It holds timing phase across small variations
and catches up if more than three images are queued. This changes pacing
without resizing the image, interpolating frames or changing compression.
The control and audio paths do not wait for the video margin.

The replay's windowsWireSavedPercent includes estimated HTTP/1.1 framing
for one chunk per media packet, relative to the previous single-message
WebSocket header plus legacy payload. Actual chunk boundaries may vary.
Both estimates exclude TCP/IP, one-time negotiation, input and keepalives.

### Final eight-caller stereo verification

[Run 52548898058](https://github.com/lowtolerance/TAF/actions/runs/52548898058)
tested b3e6dec5 with only the temporary runner definition added. The
standard Windows Server 2022 and Ubuntu 24.04 hosts each ran installed
Chrome and Chromium Headless Shell separately for 90 seconds per browser.
Each run used eight isolated contexts, simultaneous deathmatch, stereo
enabled by touch and software rendering. All Windows clients used the new
stream. Linux retained WebSocket output. All four runs passed the same
strict gate described in the README.

| Host and browser | Visible FPS per caller | Highest caller p95 | Maximum gap | Aggregate media payload |
| --- | ---: | ---: | ---: | ---: |
| Windows Chrome 159 | 29.99–30.00 | 35.0 ms | 51.8 ms | 17.00 Mbit/s |
| Windows Chromium 161 | 29.99–30.00 | 35.4 ms | 66.7 ms | 16.46 Mbit/s |
| Linux Chrome 158 | 30.00 | 36.5 ms | 73.5 ms | 16.05 Mbit/s |
| Linux Chromium 161 | 29.99–30.00 | 36.9 ms | 54.9 ms | 18.44 Mbit/s |

Aggregates sum per-page rounded rates for this workload. All pages showed
2,699–2,700 visible updates, and every left and right analyser detected
signal. No server media writes were rejected and no engine frames were
shed by the server queues. Window boundaries can split the receipt, draw
and observation of a frame. These measurements cover loopback and canvas
presentation, not external network delays or physical display scanout.

All 36 tests passed on each OS, as did the native, web and browser gameplay
checks. Each matched replay verified 11,520,000 pixels and 132,300 stereo
pairs exactly. Windows saved 38.15% in media payload (38.09% including
estimated framing), and Linux saved 38.89% in payload.
