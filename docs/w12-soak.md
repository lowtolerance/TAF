# One overnight run for TAF 1.5.0-rc.1

Use the exact combined candidate. The 1.3 and 1.4 heads provide historical comparisons. Keep the 1.6 development tree and production outside this exercise.

## Run an offline kit

Extract the full ZIP into a new, local, writable folder. Verify its SHA-256 and source commit against the trusted build record before launching. The kit has no npm install step and needs only Node 24 or 26 on PATH. Use a plugged-in, idle machine. Keep it awake, record the power mode and avoid concurrent benchmarks. No changes to system power settings are made by the launcher.

On Windows double-click **Run-12h.cmd** once. For an optional 90-second practice interval use **Run-rehearse.cmd**. On Linux, from the extracted folder:

~~~sh
node source/scripts/soak-w12.mjs --kit "$(node -p "require('./kit.json').sha")"
~~~

The kit checks its complete source inventory at startup, before the long interval and after teardown. A local inventory detects changes but does not authenticate the sender. Keep results outside source. Each invocation writes a new Soak-12h-* or Rehearsal-* folder. On Windows use a short extraction path. No caller files or server credentials are needed.

## Build the kit or run from a checkout

In a clean, reviewed Git checkout with Git and tar available, use one of the following. The builder creates a fresh directory. ZIP the contents together if moving the kit. Running from Git uses the same driver and checks for a clean working tree and unchanged HEAD.

~~~sh
node scripts/build-soak-kit.mjs ../taf-kit
node scripts/soak-w12.mjs ../taf-results
~~~

Add `--rehearse` at the end of the driver command for a practice run. Use an external results directory that does not exist. The qualification machine must be free of other soaks and active compilers.

## What runs

1. Short controls run sequentially. A synthetic security host tests 200 callers with grant revocation. A signed exchange checks 200 Writer/Reader pairs, stale reads and parent restoration. The compositor checks ANSI and modern rendering in full and reduced motion. Studio exercises 200 in-memory previews. A paced menu/mail/chat/game/watcher mix uses seed 42 and ten cycles (one in rehearsal).
2. One worker retains the same 200 sessions for 43,200 continuous active seconds plus setup, the final round and teardown. Every caller visits an authorized 1.5 route and is denied a different caller's route each round. A rolling eight-entry history expires on disconnect. Input edits switch direction after 64 extra characters. The harness checks every value through modal focus, resizes, stale pointer cancellation, blocked output, redraws, motion and optional audio. Invalid updates and live rollback recur every five rounds.
3. The worker checks cleanup on both disconnect and orderly exit. The parent checks duration, session count, edits, resizes, visits, denials, overflows, rollbacks and pressure before writing complete.json. The watchdog allows ten extra minutes. Never splice partial runs or use a rehearsal as qualification.

## Read the results

- environment.json records the source commit, package version, lock digest, OS, Node, hardware and mode. Keep your power and background activity notes with it.
- security.json, intents.json, graphics.json, studio.json and mixed.json are separate controls. Each has its own error log. Review the first failed step if the main interval did not start.
- progress.log updates at startup, every 25 rounds and at the last round. On Windows use PowerShell in the results folder and run `Get-Content .\\progress.log -Tail 2 -Wait`. The console stays quiet while the worker runs.
- workload.json records writable and held latency distributions, queue peaks, CPU, forced-GC heap samples, sampled RSS, audio, routes and rollback. Missing complete.json, incomplete.json or a nonzero exit means no pass. Require rehearsal=false and seconds=43200 in complete.json for a full run.
- A completion record still requires review. Check input order, queue overflow, memory after warmup, cleanup, timing tails, throughput and audio drops. Compare identical Node, hardware and workload settings. Investigate p95 increases or throughput losses above 10% against matched controls. Keep isolated stalls for diagnosis. Never approve on completion alone.

For shorter release comparisons, use the same append-only control on the previous head and candidate with `node --expose-gc scripts/bench-responsive.mjs --w10 --rounds=127`. Reverse order and retain all samples. The long workload adds bounded edits and authorization checks and has different timing.

The soak runs synthetic memory transports and temporary package stores. It does not contact a BBS, a live game, a public registry or a production database. Check actual downstream binaries, recovery, network reconnects, concurrent compilers, accessibility, audio devices and physical terminals separately. See [release gates](roadmap-1.5.md) and [migration and rollback](release.md).
