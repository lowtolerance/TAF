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
