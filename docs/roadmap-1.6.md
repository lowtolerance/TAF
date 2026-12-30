# TAF 1.6 — real-time applications and integrated development

For 1.6.0 downloads, the revised endurance window and outstanding checks, see the [release guide](release.md). The planning record below preserves the original milestones.

**Decision record: 26 December 2026. Development only.** No promotion, package publication, downstream pin changes, production access or deployment is authorized. 1.6 builds on 1.5's developer and graphics foundations, not a replacement runtime.

## R1 development snapshot, 27 December 2026

This separate integration branch is for downstream testing. Keep the source branches, release tags and live installations unchanged. The earlier decision record describes the starting point.

| Source | Head | Intake |
| --- | --- | --- |
| #76 | `19802a0a3deeddb1f80399703e3bc551a97a68a5` | Consolidated runtime, Studio, shared sessions, C1–C6, W10 and full Kitty keyboard support |
| #79 | `22bfa3a6a8e347352fd1ca49df556fcbf699d905` | Windows Studio supervision, plus #77 and #78 mobile export, audio scheduling, touch, controllers, MIDI and editing |
| #81 | `1a4d8a90b82ab3210de04281604da60d86fdd949` | #80 Office editors and host-checked document destinations |
| #82 | `4c3d0c973caf085df339184cc404c911f5197dc9` | Nested links and history. Browser workers keep both destination and input services |
| 1.5 RC | `f954b8e9905c636fff39c18d7634ae928a84a572` | Review from `9c89976` forward. Retain explicit 1.5 target checks, Studio descriptor fallback and soak tooling |

The #76 base already adapts #73 APC and the Kit actions from #54. Replaying either draft would duplicate that work. Keep the earlier prototypes and historical qualification branches separate.

Pin dependents to the full R1 Git commit. Core and Kit use private package version `1.6.0-dev.1`. The Kit guide advances to `0.2.3` to distinguish its digest from the 1.5 guide. Audio keeps its independent `0.3.0-dev.1` version and accepts the new peer. Manifest targets remain separate from package versions. Roll back the complete set of pins together.

Check a clean checkout with `npm ci --ignore-scripts` and `npm run verify`. Confirm plain and CP437 input with `node --test test/term/advanced-input.test.js`, including when advanced hints conflict with the terminal profile. Physical clients, dedicated endurance tests and independent review remain release checks.

## Audited source and branch policy

Read-only GitHub audit: 61 branch names in the branch collection, 30 most recent open PRs, source tree, 1.5 roadmap, security/intents/Studio documentation, package exports, fixed-step prototype/tests, and the two 1.6 compare deltas. Evidence refers to exact pins, not to future release readiness.

| Line | Audited commit | Decision |
|---|---|---|
| main | `784fff1aff632326fe371cade26f71d204c48385` | untouched |
| #51 / integration/taf-1.5-dev | `9c899769368399a6adc4c5f0699ac29a335578b4` | frozen major features; hold promotion; fixes/qualification on its own line only |
| #50 / feature/taf-1.4-w7 | `7d6d54f601d4d526b7ff8477520d5d38d5a67b5e` | existing 1.4 RC gate, not a substitute 1.6 base |
| feature/taf-1.6-fixed-step | `7c7cfe3f62d63d54cafe12fd7b05e5407f2fbc01` | one commit ahead of #51, zero behind; three added files |
| #55 / feature/taf-1.6-studio | `b59fa868410327d243b90f00a9c6f87d74f13b72` | one commit ahead of fixed-step, zero behind; 30 changed files; review independently |
| base/taf-1.6-w12 | `9c899769368399a6adc4c5f0699ac29a335578b4` | immutable comparison snapshot; never merge into it |
| integration/taf-1.6-dev | initially `b59fa868410327d243b90f00a9c6f87d74f13b72` | provisional stacked development snapshot plus this roadmap; not approval of either experimental slice |

Compare [1.5 → fixed step](https://github.com/lowtolerance/TAF/compare/9c899769368399a6adc4c5f0699ac29a335578b4...7c7cfe3f62d63d54cafe12fd7b05e5407f2fbc01) and [fixed step → Studio](https://github.com/lowtolerance/TAF/compare/7c7cfe3f62d63d54cafe12fd7b05e5407f2fbc01...b59fa868410327d243b90f00a9c6f87d74f13b72). The new integration line preserves commit ancestry; do not replay those same patches or close/merge/retarget #55 as part of this audit. Review in place; revert or amend on the 1.6 integration line as needed. Future feature branches start from the reviewed 1.6 integration tip and PR back only into 1.6. Preserve 1.5 fix-only gate and exact legacy consumers. When 1.5 advances or stabilizes, record previous/new pins, inspect delta and conflicts, integrate forward selectively or through reviewed merge, rerun regressions; never feed 1.6 feature changes back into the freeze. Keep dev version policy pending review.

### Dependency and duplicate-intake audit

- #51 W12 records eight CI jobs at fd18aa4, extended shared-host runs with a 511.443 ms writable spike and variable throughput, and a pending dedicated 12-hour run. These are historical evidence, not evidence at every later pin. Do not claim 1.5 RC approval or 1.6 readiness.
- #52 routing/Link at 38ef048 and #53 Sixel/Kitty at e9e646f are already adapted in 1.5 docs and source. Do not merge their entire branches again. Use existing fullscreen bitmap cleanup and fallback; mixed overlays/probing remain out of scope without explicit evidence.
- #44/#46/#47 optional audio at 0e22be2 already incorporated into #50/1.5. Keep tracker, sample/synth/FM, browser consent, audio buses, optional package and silent clients. No second audio engine.
- #54 at f234694 is a post-freeze kit draft with ActionStrip/RailPane and Post compatibility; evaluate delta against latest 1.6, not wholesale intake. #36 client profiling and #39 transport security stay independent pending review. Old examples #32 animation Studio and developer Studio are separate.
- #43 reference program, #45 qualification harness (3bafbab), #49 frozen rehearsal and #38 long-range architecture are input, not implicitly merged dependencies. Port only needed harness contracts against exact candidate pins; do not rewrite reference apps to hide runtime gaps.
- 1.5's signed catalog, package store, typed intents, local dev SDK, hot reload, compositor and Studio already exist. Use their public APIs. `docs/security.md` explicitly limits execution to trusted app code; workers/child processes are not a security boundary.
- Fixed-step controller uses integer-scaled microseconds, 60 Hz default, 30 FPS, 8 catch-up steps, reports dropped steps and alpha, and has 4 focused tests. It does not own wakeups, input or drawing; no package export. W1 must integrate with the host/view lifecycle and tick input before API stabilization.
- #55's `src/dev/playback-clock.js` controls framework time, not native timers/network deadlines. Its controller is independent of the fixed-step experiment. The existing live debugging UI handles direct keys, fine steps, Esc, docked stats and gestures. Browser projects are CLI-selected, trusted and loopback only; no source save/build/test/package there. Reported 8 CI jobs at b59fa86, Linux 1,024 main tests, 22 Soundings tests, ANSI & UTF-8 pseudo-terminals, Chromium and emulated touch; 200-session simulator maxima 452–565 ms in paired runs and 635 ms unpaired. No physical device, compiler-worker concurrency or dedicated qualification yet. Reuse this evidence as baseline only.

## Milestone gates and dependency order

| Milestone | Work | Exit |
|---|---|---|
| M1 Runtime foundation | W9 threat model & resource budgets first; W1/W2 in parallel contract design; W6 review existing slice, then integrate tick replay | Packed public runtime, keyboard fallback, Soundings/Pulse Lab debug parity, lifecycle/backpressure and deterministic tests |
| M2 Media and interoperability | W3 & W4 after W1/W2 contracts; W5 after security/intent review | Retro/DOOM capability and audio tests, Office document/navigation and protected embedded host handoff |
| M3 Trusted self-hosting | W7 after W5/W6 + W9 policy; W8 stretch after W1/W2/W5/W9 | Disposable Nightline-style developer workflow through reviewed submission, explicit operator trust, no arbitrary hosted execution. Optional room prototype has separate gate |
| M4 Release candidate | W10 continuous; W9 workload and security gate across all work; freeze scope before RC | Exact-pin native Windows/Linux, accessibility/client and downstream evidence, repeatable 200-caller workloads, 12-hour dedicated soak, explicit stable approval |

No dates promised; phase gates control progress. W1/W2/W6/W9 and W10 are essential; W3/W4/W5 targeted upgrades; W7 trusted-only workflow is required, arbitrary caller execution conditional; W8 is experimental/stretch, not a release blocker unless a stable interface ships. Full physics/scene engine, generalized distributed execution, arbitrary transforms/programmable effects, complete collaborative editor, native TAF terminal, 3D remain 2.0+ proposals. Real-time gameplay is first-class but does not require a full game engine.

## M1 qualification

[PR #66](https://github.com/lowtolerance/TAF/pull/66) develops the runtime on the isolated 1.6 line. The [M1 reference matrix](https://github.com/lowtolerance/TAF/actions/runs/52043186289) passed on implementation `2235747fe2335c7a24cde5d10e2e8c8a132cef02` against the immutable base `9c899769368399a6adc4c5f0699ac29a335578b4`. The [full verification matrix](https://github.com/lowtolerance/TAF/actions/runs/52043186282) covers Node 22.5.0, 22.x, 24.x and 26.x on Linux and Windows. See the PR for the current head and final disposition.

- **W9 initial contract (#65).** Simulation callbacks must be synchronous and run only in trusted apps. Each view owns its clock subscription, queue and cleanup. [Budgets and lifecycle](fixed-step.md) bound catch-up, input, paint requests and teardown. A slow callback can still monopolize a process. Untrusted app execution remains out of scope. OS quotas, adversarial isolation and dedicated fairness checks remain M4 gates.
- **W1 (#57).** The existing accumulator drives opt-in `runView` updates. It retains fractional time, reports discarded whole steps and leaves `tickMs` views alone. Packed JS and strict TypeScript checks cover Pulse Lab, seeded tick-state hashes and exact replay through the public SDK.
- **W2 (#59).** [Action maps](input-1.6.md) preserve discrete ANSI/CP437, UTF-8, plain and keyboard-only control. Cell hosts can opt into real key phases and simultaneous holds. Tests cover blur, aliases, stale reports, resize, cancellation, child ownership and Escape. Gamepads remain demand-driven.
- **W6 (#56).** [Studio](studio.md) connects framework time, stepping, trace ticks and bounded counters. Two-tab reload checks retain compatible UI drafts and reject stale input. Native timers and network deadlines keep running. A Windows Node 24 timeout on the previous revision exposed a queued release lost on redraw. A forced dispatch yield now exercises release, cancellation and replacement surfaces. Only the captured embedded drag can finish across that redraw.

### Reference and replay results

Every reference job passed 50 focused tests and 200 concurrent synthetic Pulse Lab sessions with 100 exits and 100 disconnects. Soundings passed 22 original and 22 adapted tests including loopback Telnet, nine state comparisons and a live Studio worker exercise covering keyboard, drag, pause, step, trace, paste redaction, resume, Escape and ANSI host stop. The Retro adapter matched a direct CHIP-8 core pixel sample at every tick in nine 240-frame runs. Both adapters are test-only. No downstream dependency changed.

The 200-caller Studio benchmark traced delays to concurrent replays of the same bundled scene. Identical simultaneous Light Table and Night Harbor demonstrations can now share one capture. Studio copies the reports, shares only frozen prepared images and yields between groups of eight viewers. Workbench, private text, gestures, local projects and Live sessions remain independent.

These paired x64 runs compare `3d09f0ffe2abd425fd40b9142cf26212cf44b504` → `2235747fe2335c7a24cde5d10e2e8c8a132cef02` on the same hosted runner. Each cell shows milliseconds. The p95 uses each caller's worst input-to-flush time. The table gives medians of three runs for p95, peak event-loop stall and elapsed time. Worst input is the maximum across all three runs.

| OS and Node | Caller p95 | Worst input | Peak stall | Elapsed |
|---|---:|---:|---:|---:|
| [Linux 24.24.0](https://github.com/lowtolerance/TAF/actions/runs/52043186289/job/160916503585) | 454.3 → 257.5 | 494.1 → 307.7 | 557.3 → 118.6 | 2673.0 → 1744.0 |
| [Linux 26.15.0](https://github.com/lowtolerance/TAF/actions/runs/52043186289/job/160916503618) | 428.9 → 268.3 | 444.6 → 301.8 | 532.4 → 123.2 | 2608.0 → 1760.0 |
| [Windows 24.24.0](https://github.com/lowtolerance/TAF/actions/runs/52043186289/job/160916503341) | 353.0 → 202.9 | 368.5 → 239.3 | 439.6 → 91.2 | 2122.0 → 1404.0 |
| [Windows 26.15.1](https://github.com/lowtolerance/TAF/actions/runs/52043186289/job/160916503623) | 234.0 → 138.8 | 260.6 → 160.1 | 284.4 → 69.3 | 1437.0 → 924.0 |

Every run reached 200 active callers, returned to zero and recorded 1,700 input samples and 1,900 flushes with zero queue overflows, blocked writes or deferred flushes. This measures synchronized simulated previews with repeated controls in one process. It excludes independent live workers, compile jobs and real network latency. The comparisons do not establish a production latency guarantee.

### Reproduction and remaining gates

Run `npm ci --ignore-scripts` and `npm run audio:setup` in a disposable checkout. Run `npm run verify` for the full suite including `npm run check:package` and `npm run check:sdk`. The [reference workflow](../.github/workflows/m1-reference.yml) pins all test inputs, lists the focused test files and runs the following commands.

```sh
node scripts/check-m1-pulse.mjs
node scripts/check-m1-soundings.mjs .reference-soundings
node scripts/check-m1-retro.mjs .reference-retro
node scripts/compare-m1-studio.mjs .reference-baseline
```

Use Soundings `7880585f19b65f1186fab2500a36e345702a4148`, TAF-Retro `694e328e3d938c157be699e21c1ceaafaabe2cc1` and the comparison revision above with its own dependencies installed. Standalone diagnostics use `node --expose-gc scripts/bench-studio.mjs --diagnose`.

Physical terminals and touch devices, full downstream migrations, dedicated mixed-host qualification and the 12-hour soak remain unrun here. No release, promotion or deployment is implied.

## M2 implementation evidence

The [reference matrix](https://github.com/lowtolerance/TAF/actions/runs/52093439229) and [verification matrix](https://github.com/lowtolerance/TAF/actions/runs/52093439234) passed on `7b631dd3814134a596499f5f88ad80b92198575e` in #66. All four Windows/Linux Node 24/26 reference jobs passed 43 focused checks. The eight verification jobs included Node 22.5.0 and 22.x. The unrelated 1.3 release archive job did not apply.

- W3 #58 added [tilemaps and sprites](sprites.md). The 48 synthetic frames in `scripts/check-m2-media.mjs` produced 20,241 bytes on ANSI and 34,361 on modern text for both pinned adapters. Retro produced 85,334 Sixel bytes and 102,980 Kitty bytes. All four jobs agreed on sizes and verified blocked writer cleanup. See the job logs for CPU times. These are adapter tests with synthetic data.
- W4 #61 added [optional tick cues](tick-audio.md). Tests cover silent clients, timing, interruption, voice limits and adapter failure. Physical graphics terminals and audio devices remain unverified.
- W5 #60 added [scoped exchanges](exchanges.md) and the opt-in kit controls from #54. A separate Linux x64 Node 24.24.0 check used the reviewed Deck format module at Nightline `ca8781554c24445bb1cda3e036e92f698cc79d36` with `TAF_NIGHTLINE_DECK` and `node --test test/intents/exchanges.test.js`. All five checks passed, including CP437 and cell preview with private notes removed. No downstream install or service was involved.

## M3 trusted development

W7 #64 uses the [disposable Studio host](studio.md#trusted-studio-host-for-16) with operator-approved developers, the existing TSX starter and one scoped text asset. Run `npm run verify` including `npm run check:studio-host`. The rehearsal uses two synthetic callers, a separate reviewer, an independently reproduced archive and a matching trusted function. Approval and launch are separate actions. Queue and cancellation tests also cover nested test runner cleanup. See the feature PR for exact head evidence and limitations.

The host is a test fixture. W9 #65 still blocks arbitrary caller execution. No network-facing Studio editor, durable hosted storage, live signing service or production Nightline integration is enabled. W8 #62 remains an optional, separate experiment. M4 still requires mixed workloads, physical clients, dedicated soak and release review.

## W1–W10 workstream ledger

### W1 — Real-time application runtime (#57)
**Milestone:** M1 · Runtime foundation

**Baseline:** In progress. Reuse `src/game/fixed-step.js` at 7c7cfe3 (internal, four tests; no public package export), `src/ui/view.js`, existing scheduler/input reader and `src/testing`.

**Work:** Integrate owner-bound wakeups, monotonic injected time and tick-ordered input; separate update/render cadence, bounded catch-up and interpolation; expose typed public API and deterministic replay only after lifecycle proof.

**Exit:** No blocked writer stalls simulation; pause/resume and disconnect release timers; deterministic seeded tick/state hashes across schedules; dropped-step policy explicit; packed JS/TS consumer; Soundings and Retro migration fixture.

### W2 — Capability-aware advanced input (#59)
**Milestone:** M1 · Runtime foundation

**Baseline:** Extend `src/term/events.js`, `src/session/mouse.js`, `src/ui/pointer.js`, web client and single-reader dispatcher; #55 already forwards key and gesture playback.

**Work:** Add normalized action map, press/release and simultaneous input only for capable transports, focus loss cleanup, bounded pointer capture, touch controls; gamepads opt-in after real reference demand.

**Exit:** No invented key-up on byte terminals; discrete actions/timeouts and keyboard equivalents, Escape/host escape ownership, resize/cancel/stale gesture tests; ANSI/CP437 and web parity at action level.

### W3 — Graphics and compositing expansion (#58)
**Milestone:** M2 · Media and interoperability

**Baseline:** Reuse 1.5 W10 `src/ui/composite.js`, `brushes.js`, `term/screen.js`, `term/bitmap.js`, Light Table and #53 intake already present. Blank-cell compositor fix is inherited from exact 1.5 pin.

**Work:** Measure before extending; reusable bounded sprites/tilemaps, camera/viewport and dirty regions on the existing screen; capability-aware bitmap presentation, no second renderer.

**Exit:** Goldens for opaque/transparent blanks, wide cells, z-order/hits, masks, clip, fallback; compare encoder CPU/bytes and slow-reader cleanup; Retro/DOOM original or authorized test data; physical Sixel/Kitty evidence.

### W4 — Simulation-synchronized optional audio (#61)
**Milestone:** M2 · Media and interoperability

**Baseline:** Reuse `packages/audio`, `src/services/audio.js`, `src/ui/audio.js`, motion markers, #44/#46/#47 already folded into #50. Existing buses, fades, tracker/PCM/FM and consent are not new work.

**Work:** Bridge tick timestamps to existing audio cues and adapter latency; pause/replay/seek semantics, bounded voice budget and per-app controls; spatial pan only where justified.

**Exit:** Silent and plain clients unaffected; no stale cues or cross-caller voices; adapter loss, mute/revoke, reconnect, audio backpressure and timing tests. Soundcheck/Retro fixture; physical playback separately.

### W5 — Application interoperability (#60)
**Milestone:** M2 · Media and interoperability

**Baseline:** Reuse `src/intents`, signed security host, route registry/Link (#52 already adapted in 1.5), revisioned exchange tickets, existing interop hub and `ui.push`.

**Work:** Versioned clipboard/document exchanges, deeper authorized navigation and embedded surfaces, bounded background work, optional host URL mapping. Intake #54 action rail separately if compat passes.

**Exit:** Denied/stale/revoked ticket, ACL change, focus return, scope and cross-tenant isolation; no arbitrary file paths, URLs carrying private data or second input reader; Office/Nightline integration in disposable fixture.

### W6 — Studio real-time debugging (#56)
**Milestone:** M1 · Runtime foundation

**Baseline:** In progress. #55 at b59fa86 adds live controls, direct keys, fine stepping, docked stats/tree/trace, gestures and CLI-selected trusted browser projects; reported 8 CI jobs and Soundings reference run.

**Work:** Review and intake #55 without duplicating or merging it into 1.5. Connect Studio playback clock to W1 tick scheduling, unify trace/capture, bounded opt-in state inspection and profiling, state-preserving preview via 1.5 hot reload.

**Exit:** Pulse Lab and Soundings demonstrate step, pause/resume, inspect during live play, Esc forwarding, drag and keyboard-only controls; no native-timer or network-deadline freeze claims; capture redaction, packed SDK parity, 200-session mixed workload.

### W7 — Self-hosted application development (#64)
**Milestone:** M3 · Trusted self-hosting

**Baseline:** Reuse Studio/editor, dev scaffold/build/test/qualify, package store, signed registry, `src/dev/embedded.js`, `src/security` and `src/runtime/process.js`. Local CLI workflow already exists; browser preview is read-only for source/build/test/package.

**Work:** First deliver explicit operator-trusted, caller-scoped projects in isolated test host: scaffold, edit, assets, build/test/preview, deterministic bundle, submit for review. Broker protected signing and operator approval; cached/pinned dependencies only. No arbitrary caller execution until W9 hostile-code boundary independently verified on both OSes.

**Exit:** Demonstrate end-to-end two test callers, zero cross-account data, bounded build queue, cancellation, save conflict/recovery, exact tested archive digest, independent review/rollback. No auto-publish or activation; production untouched.

### W8 — Multiplayer and shared sessions (stretch) (#62)
**Milestone:** M3 · Trusted self-hosting

**Baseline:** Reuse `src/services/interop.js`, live views, scoped events and DCC authoritative model / 120-second spectator policy; do not reimplement application combat.

**Work:** Bounded authoritative room/session contracts, ordered inputs and snapshots, reconnect with authenticated resume; opt-in shared-session reference only. Collaboration and latency compensation stretch; no broad replicated state API until evidence.

**Exit:** Deterministic two-client simulation, duplicate/stale input and disconnect handling, private/public separation and DCC delay unchanged, revocation, slow spectator cleanup; not a 1.6 release blocker unless exposed as stable.

#### W8 reference and qualification (draft #75)

The opt-in [room reference](../scripts/w8/room.mjs) uses an alternating shared counter to exercise the contract without introducing a game or an SDK export. The host creates one room per session. Keep the room and all identity decisions inside a trusted process. Use canonical authenticated user and tenant IDs, an invocation AbortSignal and a monotonic millisecond clock. Tick `room.sweep()` once a second even when nobody sends input. Abort on disconnect and call `room.close()` on teardown. Enforce host-wide admission limits separately.

```js
const room = createRoom({tenant, owner, guest, spectators});
const player = room.connect({tenant, user, signal}, resumeToken);
if (player) {
  // Keep player.token private. Replace it on every successful connection.
  const {next, revision} = player.read();
  player.input(next, revision, '+'); // or '-' from the normal input reader
}
```

The first connection omits the token. A reconnect requires the same identity and current token within 30 seconds. A disconnected seat pauses play. Expiry, player revocation or owner termination ends the room. Render from a fresh read after rejection. Only accepted moves advance the player's sequence. Snapshots are detached and carry a global revision, turn, readiness, total and the reader's own move count.

Use `room.spectate({tenant,user,signal})` for allowlisted viewers (64 names, 16 concurrent). The scoped view offer arrives asynchronously. Read after delivery and before 30 seconds elapse, preferably on each host tick. A public sample contains only the total. Up to 120 one-second samples wait for the 120-second delay. Slow readers see the latest eligible frame or expire. Call `room.revoke(user)` when access changes. Do not send player endpoints, raw inputs, tokens or private frames over the spectator channel.

Evidence for `abdf6e7658dfda20c21032920e3d8d4eeaa77a51` on Debian 13 x64 Node 24.24.0:

- `node --test test/shared-session.test.mjs` passed 4/4. The main suite inside `npm run verify` passed 1,090/1,090. An additional in-memory Node probe ran 50 rooms with two players and two viewers each, 180 one-second ticks, alternating inputs and opposite signs in adjacent rooms. All 9,000 moves and 18,000 delayed reads matched. All rooms released their ports, viewers and frames.
- A read-only Node probe of DCC `f201a37414f70de74043354bc86ff3d5716fe676` called `World.prototype.delayed` with DEFAULTS and a synthetic tape. A frame aged 119,999 ms returned a 1 ms wait and was visible at 120,000 ms.
- [First CI run](https://github.com/lowtolerance/TAF/actions/runs/52130944349) used Ubuntu and Windows on Node 22.5.0, 22.x, 24.x and 26.x with `npm run verify`. Linux 22.x passed W8 but failed a pre-existing held-key assertion. A temporary 12 ms pause in the action handler reproduced the split batch locally. Pinning the test dispatch clock preserved the assertions and passed the same probe. `node --test test/action-map.test.js test/shared-session.test.mjs` then passed 9/9. See [#75 checks](https://github.com/lowtolerance/TAF/pull/75/checks) for the final matrix.
- No physical terminal, DCC server, live BBS, network load, long soak or hostile-code isolation test. The simulation exercises trusted endpoints in one process. Persistent rooms, latency compensation and distributed state remain outside this experiment.

### W9 — Isolation, scheduling and performance (#65)
**Milestone:** M1–M4 · Cross-cutting release gate

**Baseline:** Reuse signed publisher policy, scoped grants, admission limits, host broker, process supervisor, existing mixed workload/rollback tooling. Workers and subprocesses alone are not hostile-code isolation.

**Work:** Begin threat model and resource budgeting before W1/W7; fair per-caller scheduling, hard OS-enforced quotas, private workspaces, restricted network/filesystem/process privileges, secret broker and fail-closed teardown. Trusted-only feature can ship; untrusted execution stays disabled until verified.

**Exit:** Adversarial cross-tenant, symlink/path, fork/CPU/memory/output, stale revocation, cancelled builds and crash tests, native Windows/Linux; matched 200-caller diagnostics, no lost input or unbounded growth.

**W9 trusted host progress.** [PR #69](https://github.com/lowtolerance/TAF/pull/69) releases up to four waiting viewers per replay group each turn (two during parallel compilation, one under the isolated launcher during parallel compilation), gives jobs and previews separate queues, checks queued and running grants, and filters hosted worker environments. The follow-up tests also check cursor isolation, combined log limits, an occupied worker, abrupt exit and reuse of both queues. [Studio budgets and reproduction](studio.md#trusted-host-budgets) document the limits and matched W7 baseline. Test with `npm run verify` and `node scripts/compare-w9-studio.mjs ../studio-w7 --matrix`. See [#65](https://github.com/lowtolerance/TAF/issues/65) for exact runs. Keep arbitrary caller execution disabled. The [isolated Studio launcher](studio.md#os-limits-for-a-disposable-studio-session) applies process-tree quotas per trusted session. Run `node scripts/studio-isolated.mjs check` on both platforms. Windows account access, residual Linux read and socket access, independent hostile-code validation and dedicated sustained-load evidence remain open.

[Single-module confinement](studio.md#single-module-confinement-check) runs separately from trusted editing. Use `node scripts/isolation/check-cell.mjs` on Windows and Linux with Node 24 and 26. The supervisor denies direct access to the other synthetic project and the host listener. Keep the hosted trust gate closed pending independent validation. Track native run IDs and remaining limits on [#65](https://github.com/lowtolerance/TAF/issues/65).

**Dynamic handoff.** [Third-party intake](studio.md#third-party-project-intake) freezes a bounded source and archive proposal, runs a clean rebuild and a separate isolated qualification, and requires explicit reviewer endorsement before signing. Installation uses a separate review ID. No launch binding is created. Run `node scripts/isolation/check-handoff.mjs` on both platforms. See [#65](https://github.com/lowtolerance/TAF/issues/65) for revision-specific evidence.

**Hosted validation.** The [separate author and operator tests](studio.md#hosted-workflow-qualification) exercise the editor, TSX compiler, nested tests, previews, package digest, signed registry, approval and withdrawal. Compare the two pinned rebuilds on Windows and Linux. This gate covers a fixed reviewed project only. Live third-party submissions remain disabled. See [#65](https://github.com/lowtolerance/TAF/issues/65) for native results.

**W9 qualification record.** [Sandbox and resource tests](https://github.com/lowtolerance/TAF/actions/runs/52116782609), [verification](https://github.com/lowtolerance/TAF/actions/runs/52116782632) and [paired comparisons](https://github.com/lowtolerance/TAF/actions/runs/52116783151) passed at `9197fce0be4cee63f26465619c7ff50fc3d0fea0`. Windows Server 2025 used Hyper-V with Server Core and Node 24.24.0 / 26.15.1. Ubuntu 26.04 used systemd, seccomp and Node 24.24.0 / 26.15.0. Run `node scripts/isolation/check-cell.mjs` and pipe the bundled sample module to the same command with `--stdin`. Both platforms denied the host file, checkout mutation, loopback connection and child launch. Capture, deliberate exit, deadline and recovery passed. The separate trusted `node scripts/studio-isolated.mjs check` recorded 13,600 inputs with a 455 ms worst case and no delays above 500 ms. The follow-up adds link, memory pressure and output checks. No destructive OS memory exhaustion, physical-client run, dedicated soak or independent assessment of hostile code in the hosted editor was performed.

[Paired comparison](https://github.com/lowtolerance/TAF/actions/runs/52107835397) of `be32bb475766d1be8395f1ad1815ea18cc1544b5` and `2f27071d0ee383ad2e46327f1d010afcc1580983` used 100 ANSI and 100 web callers alongside one live developer and one qualifying a project. Each result is the median of three alternating pairs on a shared x64 runner. P95 uses each caller's slowest measured input. A separate four-setting Linux experiment held the rest of W9 fixed and attributed most of the latency reduction to the smaller redraw batches.

| Runner | P95 before → after (ms) | Total gallery time before → after (ms) |
|---|---:|---:|
| Linux, Node 24.24.0 | 205 → 149 | 1,408 → 1,491 |
| Linux, Node 26.15.0 | 248 → 150 | 1,582 → 1,676 |
| Windows, Node 24.24.0 | 228 → 161 | 1,556 → 1,553 |
| Windows, Node 26.15.1 | 322 → 217 | 2,154 → 2,318 |

Each run recorded 1,700 inputs and 1,900 flushes without overflows. The longest input on the candidate across all four modes was 280 ms. Use `node --expose-gc scripts/bench-w9-studio.mjs both --rounds=6` to check reuse. An additional 24 rounds on Linux Node 24.24.0 left zero worker ports, with retained JS heap at 14.31 MiB after the first round and 14.30 MiB after the last.

A separate Windows Chrome run on that revision exposed an overdue tick applied to the first step after pausing. The follow-up settles due ticks at the pause boundary and adds `node --expose-gc scripts/bench-w9-studio.mjs queue --rounds=3` for three simultaneous qualification requests. On `b4b71e07038c7af2236cd5c3ed3952b5355140ab`, the [first Windows Node 24.24.0 queue run](https://github.com/lowtolerance/TAF/actions/runs/52108823795) had six inputs above 500 ms, peaking at 595 ms. A controlled Linux Node 24.24.0 replay with two logical CPUs reproduced the contention. The next scheduling change halves redraw batches during concurrent jobs and requests below-normal priority only for disposable build processes. CI replays the same three-project workload against that pinned revision. See [#65](https://github.com/lowtolerance/TAF/issues/65) for the subsequent head and multi-compiler results.

### W10 — Ecosystem and release qualification (#63)

**Client compatibility, in progress.** [W10.1 source inventory](w10-ecosystem.md) and [W10.2–3 registry and negotiation](client-negotiation.md) start from M2 `7b631dd`. PR #71 adds [W10.4 rendering](bitmap.md), [W10.5 input](input-1.6.md) and [W10.6 media negotiation](audio.md#negotiated-media-in-16). See [W10.7 adaptive output](client-negotiation.md#w107-adaptive-output). [W10.8 Bitmap](bitmap.md) integrates #72. [W10.8 diagnostics](client-negotiation.md#w108-client-diagnostics) covers both negotiated sessions and Bitmap. [W10.9 adoption](w10-ecosystem.md#w109-adoption-in-taf) covers bundled applications. Keep standalone repository upgrades and physical qualification open. Coordinate with #70 for audio and #69 for isolated hosts. The existing release checks below still apply.

**Milestone:** M4 · Release candidate

**Baseline:** Reuse npm run verify, installed SDK checks, W12 soak scripts, #43/#45 reference program (different pins), existing 1.4/1.5 clients and rollback workloads.

**Work:** Qualification from day one, final freeze after accepted scope. Reconcile final approved 1.5 changes by reviewed forward intake; no backports of 1.6 features. Windows/Linux Node 24/26 plus existing supported 22 variants, offline archive, downstream exact pins, physical clients, security/license/SBOM.

**Exit:** Three matched 200-caller extended runs per OS with mixed apps, slow writes, reconnect, blocked workers, upgrade/rollback; p95/p99/max and >500ms diagnostics, throughput, memory/handle slope; investigate >10% regression; dedicated 12-hour RC soak, explicit approval before promotion.


## Reference applications and qualification

Pin each app SHA and SDK/archive digest. Soundings (PR #55 tested `94c94787b3a162a901d844a93764a4b0efcc6480`) and Pulse Lab for W1/W2/W6; TAF-Retro and TAF-DOOM for W2/W3/W4; Soundcheck for optional audio; Light Table for shared compositor; Office for W5; Nightline test instance for W7, TAF-DOS for resource containment, DCC for W8 and spectator delay. Use synthetic or authorized fixtures only; no proprietary game assets in core. A downstream integration PR requires separate review; do not edit downstream apps here. Use existing legacy SDK consumers, strict JS/TS/JSX, public declarations, generated API check, offline package checks, same renderer and single reader. Test 40x14/80x25/wide, ANSI16/CP437 byte stream, UTF-8, web cells, plain semantic/reduced motion, mouse/touch when supported. Key release/gamepad are capability-negotiated; no claim of physical client verification from simulators.

W10: retain npm run verify, check:sdk, check:w10, qualify:w10 and dedicated soak tooling (verify exact command against checkout); three comparable extended 200-caller runs on native Windows and Linux Node 24/26, supported 22 CI variants, matched 1.5 baseline; sample wall vs scheduled latency, p95/p99/max, spikes >500 ms, throughput, CPU, RSS/heap slope, queues and handle cleanup. Separate held links from writable samples. Investigate sustained >10% regressions and spikes; zero input loss, leaks, privilege crossing and unbounded backlog; no universal wall-clock thresholds from shared runners. Test app exit, abrupt hangup, slow readers, compile failure, cancellation, rollback, network/provider faults. Dedicated 12-hour RC soak, physical terminals/speakers/touch/assistive tech, downstream migrations and license/SBOM/security review are required before promotion. Record passed/failed/blocked/unrun at exact SHAs. This audit did not run any new tests or change runtime code.

## Flagship acceptance

On a disposable test Nightline host, a developer with an explicitly scoped trusted project launches Studio, scaffolds a new original TAF app, edits code and permitted assets, builds/tests in a bounded job, steps and inspects live app state, captures reproducible ANSI and web results, packages the same verified bytes, obtains a protected signature and submits the package for independent sysop review. A second test caller installs/launches only under a separately approved trusted host binding. No automatic publication, activation or access to live keys. A shared session demonstration is optional W8. Traditional terminals support the same meaningful keyboard workflow; enhanced graphics/audio remain optional. If no verified hostile-code isolation exists, do not run arbitrary developer projects on shared hosts: use operator-reviewed projects in a segregated test/development environment instead.

## Tracking and change control

The W1–W10 issues above are the workstream trackers. Milestone grouping M1–M4 is maintained here and in [GitHub umbrella issue #67](https://github.com/lowtolerance/TAF/issues/67). Native GitHub milestone objects require a signed-in milestone-management surface; track work in issues until available. Do not mark a workstream complete based only on prior PR descriptions. Each PR must cite issue, dependencies, exact base/head pins, compatible public API and client fallback, regression evidence and risk; documentation and tests are part of the same change. No release, version bump, tag, production access, main merge or 1.5 modification from this roadmap.


## W10.6 draft review

The 27 December pass covered 41 open draft titles and reviewed the relevant
media lines. PR #71 takes the native backend and Studio bridge from #70
at `961ccce8698f4e1e24aea24aebde2336e611b460`. The existing 1.6 base
already contains the core audio contract and optional engine work from
#15, #44, #46 and #47, and the fixed-tick cue integration in #66.
Reuse those paths for host adapters. Keep live PCM streaming local to
capable backends. The native endpoint negotiates a narrower bank.

The #36 discovery ideas and #53 bitmap encoders already inform W10.
Review #72 at `4943bf75` separately for a JSX Bitmap and unchanged-frame
suppression. Its session ownership and encoder edits overlap W10.4.
The offline page build (#68) has its own browser activation boundary.
Keep the isolated Studio host (#69) independent and qualify worker
descriptors against its limits before enabling that workflow there.

## C1 and C2 declarative components

[Audit, contracts and Studio sample](declarative.md) cover ScrollView, RichText, CommandBar and Dialog on the separate 1.6 feature branch.

## C3 declarative workspaces

[TreeView, SplitPane, DataGrid and AppShell](declarative.md#c3-workspaces) share Kit navigation and core Table behavior. Studio includes Harbor Office for ANSI and web preview.

## C4 declarative visualization

[Chart, Sparkline, Meter and Waveform](declarative.md#c4-charts-and-meters) share the Office renderer, Progress and subcell drawing. Test both ANSI wire output and web captures in Studio.

## C5 messages and presence

[MessageFeed, PresenceList, NotificationCenter and SpectatorView](declarative.md#c5-messages-and-presence) reuse scroll, menu and interop APIs. The host owns grants, revocation and broadcast timing.

## C6 games and cutscenes

[GameViewport, GameHUD, DialogueBox and Cutscene](declarative.md#c6-games-and-cutscenes) reuse tilemaps, Meter, RichText and timeline playback. Studio includes a keyboard-playable docking example.


## Creative input and editing

Stepdeck exercises [scheduled cues](audio.md), [bounded undo, public
snapshots and gamepad bindings](editing.md), [app touch controls](touch.md)
and [opt-in MIDI](midi.md). The game and cutscene example also maps a
standard controller and touch keys. Physical device checks remain separate
from synthetic browser and audio-clock tests.
