# Caller load and fault checks

Run `node --test test/stress/*.test.js` for the deterministic checks included by npm test. On shells without wildcard expansion use `node --test test/stress/callers.test.js test/stress/faults.test.js`. The checks exercise queue pressure, interrupted writes, repeated shutdown, permission revocation, audio backend failure and stale writes. They check input order, progress, coalescing and cleanup, with no clock-speed requirement.

## Repeated benchmark

On a quiet test host, run from the repository root. Use a different output path for each run.

```sh
node --expose-gc scripts/bench-callers.js --callers 200 --rounds 3 > ../baseline.json
node --expose-gc scripts/bench-callers.js --callers 200 --rounds 3 --baseline ../baseline.json > ../candidate.json
```

Run the first command on the comparison revision and the second on the proposed change with the same harness. Keep the machine, resource limits, Node version, GC flag and caller count fixed. Reports record the workload and compare like modes only. A majority of at least three rounds more than 10 percent above the baseline median p95 for either workload returns status 1. A single outlier cannot fail three rounds. Inspect both reports before attributing a change to code.

Each caller uses an independent 80 by 25 cell transport, terminal session, input queue and view. One looping decoration runs in full mode and stays static in off mode. Each round tests both modes, alternating their order. Each caller receives 100 keys one at a time, synchronized across the group, then a simultaneous burst of 128 keys. At 200 callers that burst enqueues 25,600 keys before yielding to the readers. A sample runs from host injection to the first accepted frame reflecting that input. Coalesced inputs share the same end timestamp. Read the sequential and burst distributions separately. Burst latency includes time waiting behind earlier inputs.

Report fields include p50/p95/p99 in milliseconds, sample counts, queue high water, accepted frames, coalesced draws and process heap after two event-loop turns. GC runs outside the measured path when available. Heap is diagnostic. The deterministic checks require zero leftover session readers, queued input, motion players and transport listeners. This in-memory workload cannot establish network latency, client painting time, sustainable real-world capacity or a production service target. Qualification against the 1.2 runtime remains separate.

## PR #20 burst latency comparison

Compared `84e4c9451f` with its burst optimization on the same shared Linux x64
host (Xeon Platinum 8573C, Node v24.24.0, exposed GC), using the commands
above. The workload, dispatch limits and regression check were unchanged.
Each revision accounted for 273,600 inputs across six runs, including
25,600 burst inputs per run. Times are milliseconds from injection to the
first accepted frame. Each summary is the median of three run percentiles,
not a percentile pooled across rounds.

| Motion | Revision | Burst p95 by round | Burst p95 | Burst p99 | Sequential p95 |
| --- | --- | --- | ---: | ---: | ---: |
| Full | Before | 1715.8, 1704.1, 2027.7 | 1715.8 | 1785.5 | 22.6 |
| Full | After | 781.6, 659.6, 552.8 | 659.6 | 690.7 | 21.4 |
| Off | Before | 1762.6, 2481.3, 1808.0 | 1808.0 | 1881.2 | 35.2 |
| Off | After | 715.0, 775.2, 811.6 | 775.2 | 802.4 | 22.2 |

Median burst p95 fell 61.6% with full motion and 57.1% with motion off.
Neither workload triggered the regression check. Shared-host variance is
substantial, especially for sequential input. The synchronized burst still
takes hundreds of milliseconds to drain.

Separate CPU profiles identified per-cell clears and repeated setup for
reads that could settle immediately. Whole-screen blanks now fill the four
back buffers in place. Partial fills and overridden cell writers still use
the cell path. The built-in host dequeues ready input with the app signal,
without creating a second cancellation signal or scheduling a decorative
wakeup per key. Idle reads and custom hosts retain cancellable waits.
Each key still runs through layout, focus, motion and dispatch. Yield and
flush decisions use the same budgets as before.

## Second burst pass on PR #20

The comparison starts at `fcac940b63`, which already includes the first
burst optimization. Both revisions used Node v24.24.0 on the same shared
Linux x64 host with exposed GC. The workload and regression check are
unchanged. No budgets, animation modes or frame delivery rules were tuned.

Run the two commands above with `--rounds 5` on each revision. Each side
accounted for 456,000 inputs. Times below are medians of run percentiles
in milliseconds. Both modes passed the sequential and burst checks.

| Motion | Burst p95 before → after | Reduction | Burst p99 before → after | Sequential p95 before → after |
| --- | ---: | ---: | ---: | ---: |
| Full | 704.4 → 375.6 | 46.7% | 728.3 → 384.5 | 20.7 → 10.2 |
| Off | 588.5 → 267.3 | 54.6% | 615.1 → 276.4 | 15.9 → 7.3 |

Results varied by round. For example, the first motion-off candidate run
reached 1,161.9 ms burst p95, above the slowest baseline round (726.8 ms).
Treat the medians as host-specific estimates. A preliminary version also
tripped the sequential check with motion off. Profiling showed repeated
cancellation setup on the idle path. The final version reuses the combined
signal for the same caller signal within a single app scope. Each read still
owns its own timeout and listener, and child scopes are independent.

### Alternating revisions

To check for drift, a separate local run loaded both copies of
`scripts/caller-load.js` into one process. Warm up each mode and revision
with four callers, ten sequential keys and a 32-key burst. Then run eight
rounds of `exercise({callers:200, sequential:100, burst:128, mode})` per
revision and mode. Alternate the first mode each round. Within each mode,
run the baseline first in rounds 1, 4, 5 and 8 and the candidate first
otherwise. Run two event-loop turns with GC before each exercise.

Each revision accounted for another 729,600 inputs. For each mode, burst p95
improved in seven of eight pairs. Sequential p95 also improved in seven of
eight pairs per mode. The same regression check passed. These smaller improvements are the better
estimate given the variation between runs.

| Motion | Burst p95 before → after | Reduction | Burst p99 before → after | Sequential p95 before → after |
| --- | ---: | ---: | ---: | ---: |
| Full | 623.7 → 463.6 | 25.7% | 650.2 → 479.4 | 19.9 → 14.7 |
| Off | 422.5 → 305.1 | 27.8% | 434.5 → 314.2 | 14.4 → 9.7 |

The renderer clears the dense glyph array with indexed stores, reuses
sanitized text and cell widths from layout, and only creates scrolling
state for overflowing text. Capture and bubbling walk one event path.
The burst test in `test/ui/motion.test.js` checks each animation position
and focused edit, including intermediate frames, plus marker delivery and
flush boundaries. A local comparison also matched 500 steps per mode
(full, reduced and off) for cell buffers, cursors, focus, accessibility
descriptions, event handling and update deadlines.
