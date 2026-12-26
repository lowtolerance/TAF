# W12 · Sustained 200-caller qualification

Use an idle dedicated Windows or Linux host, a clean disposable checkout of the reviewed PR commit and Node 24 or 26. Keep production and caller data out of the checkout. Install with `npm ci --ignore-scripts --no-audit --no-fund`. Keep the host awake. Record the power plan, dedicated hardware and system load alongside results.

```sh
node scripts/soak-w12.mjs ../w12-rehearsal --rehearse
node scripts/soak-w12.mjs ../w12-12h
```

Each invocation requires a new directory. Rehearsal lasts 90 seconds. The full command runs one continuous 43,200-second active interval plus setup, the last round and teardown. Do not combine partial runs. The launcher stops a stuck worker after an additional ten minutes. The workload uses temporary package stores and memory transports. It needs no network or running BBS.

The same 200 sessions remain connected. Each round exercises editing, resizes, modal focus, pointer cancellation, blocked output, animations and optional audio. Cycle between insert and backspace after 64 extra characters to bound the editor fixture. Verify each intermediate value. Invalid package changes and live rollback recur every five rounds. Run the ordinary append-only benchmark separately for comparisons with 1.4.

## Read the results

- environment.json records Git revision, root lock digest, platform and hardware details. Keep the checkout unchanged.
- progress.log records cumulative counters and forced-GC memory every 25 rounds, plus start and final samples. Check for stalls and sustained growth after warmup.
- workload.json records latency distributions in ms, held links separately, queue peaks, CPU, heap and sampled RSS. Missing complete.json or nonzero exit means an incomplete or failed run. Inspect progress.log for exceptions.
- complete.json confirms workload assertions and teardown only. Review the memory trend, latency tails, throughput, audio drops and handle cleanup before approval. Investigate p95 or throughput regressions over 10% against matched controls. Require zero lost edits and overflows. Compare like Node, OS, CPU, power and workload settings.
- Separately qualify reconnects, real transports and devices, downstream apps, security and recovery. This workload does not exercise network latency or concurrent Studio compiler processes.

For shorter controls use `node --expose-gc scripts/bench-responsive.mjs --w10 --rounds=127` at both pins and `node scripts/bench-mixed.js --seed=42 --cycles=10` for paced menu, mail, chat, game and watcher activity. Reverse the order and retain all samples.
