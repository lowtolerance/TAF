# W9c resize qualification

Run the following from a TAF checkout after installing development dependencies.

```sh
node --test test/ui/resize-burst.test.js
node scripts/bench-responsive.mjs --quick
npm run bench:responsive -- --seconds=180
```

The burst test feeds each caller the same 128 characters in eight waves. Alternating character and resize reports arrive synchronously before dispatch can yield. Each wave also opens a modal dialog, resizes it, accepts it and resizes again. The test compares the final screen cells, styles and cursor across UTF-8, CP437 and cell paths and checks every intermediate edit, focus return and resize callback.

The benchmark keeps 200 independent sessions open. Forty start at each of 40×14, 80×25, 132×43, 160×50 and 240×80. Each round rotates every caller to the next size in groups of 20. The quick run stops after five rounds. The timed run covers at least five rounds and defaults to 120 seconds. Pass `--seconds=N` for up to one hour.

- The byte group has 100 CP437 and 50 UTF-8 callers. Twenty-five CP437 sessions run in plain mode, and a separate 25 hold an accepted frame across resize to exercise backpressure. The test checks that plain output contains no ANSI escapes.
- Fifty cell callers begin a drag, resize during capture, send a stale release, then click and drag at the new location. Half run with reduced motion. The others each drive an independent optional audio mixer. The harness checks 512 stereo PCM frames per observation from a looping test signal, one voice start and one stop. No speaker or wall-clock playback is involved.
- Every session uses nested containers, a stack that changes direction, a wrapped label, an uncontrolled editor and a background state subscription. A subset opens a modal before each resize. Assertions check allocated dimensions, local breakpoints, focus, semantic isolation, edit order and values, subscription identity, motion player identity and cleanup. Half disconnect and half exit normally. Open readers, retained transport listeners, stale drag completions and queue overflows fail the run.

Frame time covers a view iteration through presentation or coalescing. Burst-to-edit measures from submission of a caller's burst to each editor callback. Input-to-flush uses the session's oldest delivered event for a flush and includes resize and pointer events. These distributions have different sample counts. The one-slot writers are reported separately. The npm script enables explicit garbage collection for retained heap samples before the workload, every 25 rounds and at the end with sessions still open. RSS is sampled after each round, so transient peaks can be higher.

## Development run on Linux

On 26 December 2026, the W9c working tree on Node 24.24.0 completed 100 rounds in 180.817 seconds of active load. All 62,500 edits matched in sequence across 20,000 resizes and 3,750 modal cycles. The harness confirmed 5,000 clicks, 5,000 completed drags, 5,000 cancelled drags and 5,025 non-silent PCM blocks. The queue reached five entries with zero overflows. Writers deferred 5,289 flushes. All 200 callers passed teardown. The separate 128-character burst test also passed on all three paths.

| Measurement in ms | Samples | Median | p95 | p99 | Maximum |
|---|---:|---:|---:|---:|---:|
| Frame | 192,442 | 0.395 | 2.703 | 6.152 | 168.428 |
| Burst to edit | 62,500 | 10.281 | 83.689 | 267.256 | 1,344.274 |
| Input to flush, writable | 58,305 | 15.770 | 74.121 | 235.799 | 1,345.323 |
| Input to flush, one-slot | 6,035 | 26.247 | 149.029 | 594.018 | 2,573.206 |

Heap after collection started at 42 MiB and measured 45 MiB at rounds 25, 50, 75 and 100. Sampled process RSS peaked at 438 MiB. This includes the simulator and both ends of each in-memory transport.

A 60.728-second repeat on the same host after the direct wrapping-container fix covered 48 rounds, 9,600 resizes and 30,000 ordered edits. All assertions passed. Writable input-to-flush p95 was 55.149 ms, p99 was 132.907 ms and the maximum was 453.771 ms. The one-slot maximum was 463.733 ms. Heap after collection measured 41, 45 and 45 MiB.

The shared host also ran other checks during the test. Event loop p99 delay reached 309 ms on the longer run and 149 ms on the repeat. The timing outliers warrant a dedicated-host comparison before promotion. The checks establish ordering and cleanup under this load. They do not measure network delay, physical client behavior, uninterrupted real-time audio or production capacity.

## Repeat with the final layout code

A third run on the same Linux host used Node 24.24.0 and the same 180-second command, with no other TAF qualification jobs scheduled by this checkout during measurement. It completed 174 rounds (180.505 seconds of active load), 34,800 resizes, 108,756 ordered edits, 6,522 modal cycles and 8,700 each of clicks, completed drags and cancellations. All 8,725 PCM block checks and all cleanup checks passed. Queue depth peaked at five with zero overflows and 8,676 deferred flushes. Retained heap rose from 41 MiB to 45 MiB by round 50 and stayed at 45 MiB through round 174. Sampled process RSS peaked at 432 MiB.

| Measurement in ms | Samples | Median | p95 | p99 | Maximum |
|---|---:|---:|---:|---:|---:|
| Frame | 290,248 | 0.319 | 1.518 | 2.931 | 145.097 |
| Burst to edit | 108,756 | 8.528 | 53.051 | 97.845 | 401.080 |
| Input to flush, writable | 98,626 | 14.344 | 48.660 | 91.554 | 400.294 |
| Input to flush, one-slot | 10,198 | 22.872 | 80.019 | 154.141 | 422.838 |

The event loop p99 delay was 98.894 ms. Variations in host load and layout revisions prevent attributing the timing difference to any single change. Keep the dedicated-host latency check in W10.
