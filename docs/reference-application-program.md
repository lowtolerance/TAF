# TAF Reference Application Program (RAP)
Status: proposed charter, documentation only. Builds on roadmap-2027.md; existing release plans remain authoritative. No deployment or implementation approval implied.

## Evidence baseline (2026-12-25)
Inspected main trees and selected source/README files; tree IDs below identify inspected trees, not necessarily commit IDs. No tests executed in this audit.
| Project | Tree / branch commit | Evidence |
|---|---|---|
| TAF | 784fff1aff632326fe371cade26f71d204c48385 | src/session/index.js, src/runtime/index.js |
| Nightline | f2b769daa7acad0e6ff424cd20675ae3e969335b | bbs/src/ui/pixels.js, bbs/package.json |
| DCC | f201a37414f70de74043354bc86ff3d5716fe676 | package.json, test/dcc-parity, scripts/soak.mjs |
| Carrier | 9c5d91d5842db27006739d6d46432a2b97fad785 | README, src/engine/net.js, src/engine/page/raster.js |
| TAF-DOOM | 80ab460a1fbab13e8ea27271dfdafd66ffabfe6b | README, src/pixels.js, src/player.js |
| TAF-SCI | 7e3dcd7332d860a61ce8c6319a1b7557253f110b | README, src/taf/cells.js |
| Office | examples/office @ 9c52386b652082d57999dddc20270dc47c5a8907 | README, grid.js, rich.js, files.js |
| TAF 1.3 integration | integration/taf-1.3-alpha.1 @ fe1bf97a4618898ee10a2fe8b8a9a80b69aa7385 | tree, src/services/interop.js |

## Architecture decisions and extraction backlog
- G1 graphics: Nightline PixelCanvas, SCI CellRenderer and DOOM PixelSurface duplicate aspects of cell quantization. Define optional graphics package with indexed/RGBA inputs, palette and glyph capabilities, clipping, dirty regions and native text overlays. Keep SCI EGA policy and Doom HUD in apps. Do not copy GPL Doom code into MIT core; use independently authored or license-verified permissive implementation. Verify Nightline licensing before reuse. Carrier raster.js is a separate Canvas-style drawing candidate, not interchangeable with cell quantization.
- G2 scheduling: TAF TerminalSession already coalesces frames on drain and closes stalled transports; runtime already scopes cancellation and nested views. Extend existing contracts with presentation budgets, independent simulation clock, acknowledged frame bases, full resync, input priority. Never drop reliable commands or raw terminal streams. Preserve existing API.
- G3 input: integration already has pointer and audio services; audit actual release exports before adding anything. Normalize optional key-up, pointer capture and touch, preserve keyboard-only fallback. Doom repeat fallback must remain.
- G4 documents: Office Rich/flow/markdown and Carrier HTML/CSS are distinct models. Extract common selection, command, undo, clipboard and layout primitives first; optional document renderer later. Preserve lossless Markdown roundtrip, native text, and explicit unsupported syntax. Keep spreadsheet formulas and browser DOM in domain packages.
- G5 data: Office Grid, charts and Base plus TAF SQLite Browser are reference targets for virtualized grid, selection, charts and cancellable data providers. Keep formula evaluation and SQLite policy outside core. Office localFiles uses host filesystem; remote hosts must supply scoped storage, never expose local paths or OSC52 clipboard without policy.
- G6 network/sandbox: Carrier createNet has public-address guard, cancellation and size limits. Extract only after threat review covering DNS rebinding, redirects, IPv6, proxy paths, decompression, quotas and cross-user isolation. QuickJS optional; default deny host capabilities. Fast V8 mode not approved for public callers. Browser cookies, DOM and origin semantics stay Carrier-specific.
- G7 interop: integration createHub already exists with default-deny visibility/view predicates. Extend rather than replace with typed intents, authenticated routing, notifications and resource handles. Never bypass DCC spectator delay or authorization. Host chooses PiP/fullscreen.
- G8 runtime: inventory existing live update, manifest, storage, audio and lifecycle services; add only demonstrated gaps in suspension, worker isolation, resource accounting and cleanup. Keep engines, office formats and game logic independent.

## Reference registry and required scenarios
| App | Qualification scenarios | Current evidence / gaps |
|---|---|---|
| Nightline | login, social, doors, nested views, CP437, reconnect, update rollback, mixed load | existing tests; physical clients and current candidate not verified |
| DCC | deterministic replay, save/recovery, remote BBS auth, spectator delay >=120s, fullscreen, load | existing test:game/test:service/test:taf/test:load; candidate results not verified |
| Carrier | saved pages, TodoMVC, keyboard/mouse, sandbox escape attempts, SSRF, live sites, quotas | README reports 20 working TodoMVC builds, 130 pages; live sites/Gemini untested |
| DOOM | Freedoom, save/load, fixed tick, frame pacing, slow links, input fallback | README reports 36 levels and four Telnet callers; original WADs, SSH, SyncTERM, Windows Terminal untested |
| SCI | rooms, parser, menus, save/restore, Sixel/fallback | README reports 93 room scripts; original Sierra games and complete playthrough untested; no sound |
| Office | Write roundtrip, Grid formulas/large sparse sheets, Deck transitions, Base query cancellation, clipboard, recovery, remote storage isolation | examples/office branch; app/model tests exist, not run; UTF-8 primary, CP437 degraded charts |
| SQLite Browser | query, chart, CSV, read-only policy, cancellation, large data | bundled TAF reference; candidate tests not run |

## Program governance
Each reference has a maintainer (unassigned until accepted), pinned app commit and TAF candidate commit/package checksum, supported capability profiles, reproducible setup, licensed fixtures, scenario IDs, test command, baseline report and known limitations. Reference admission requires documented install, automated smoke, bounded resource use, explicit license and supported transport matrix. Status: candidate, qualified for a specific version/profile, or blocked. All seven are candidates today. No qualification by association.
Every TAF candidate runs core CI and affected reference smoke; release candidates run full reference matrix on supported Windows/Linux and Node versions, memory/local/web/SSH/Telnet as applicable, CP437/Unicode/truecolor and optional Sixel. Physical client checks are separate from emulation. Unsupported combinations explicitly marked. Run existing 200-caller mixed workload plus graphics-heavy and browser-heavy capacity sweeps; do not assume 200 simultaneous Doom or Carrier sessions fit the host. Use isolated fixtures and no production data. Record hardware, network, versions, workload mix, duration, p50/p95/p99 input latency, tick drift, frame rate, bytes/sec, CPU, RSS/heap trend, queue peaks, errors, cleanup and recovery. Compare like-for-like against pinned baseline.
Proposed gates: zero crashes, unauthorized access, data corruption, deterministic replay differences or spectator delay violations; bounded queues and resources; no unexplained >10% p95 latency or throughput regression against baseline (investigate noise and obtain explicit exception); no sustained unexplained memory growth after warmup; physical checks never claimed without evidence. Target 12h soak for release candidates where applicable. Report pass/fail/blocked/not-run per scenario, raw artifact links and exception owner/expiry. Do not invent baseline values. Release owner signs off; no automatic production deployment.

## Sequence
1. Inventory active branches/PRs and dependency pins, assign owners, establish reproducible baseline adapters and evidence format. No release changes.
2. G1/G2 contract RFC and independent graphics prototype; qualify Nightline/SCI/Carrier/DOOM against golden images and bandwidth/latency baselines.
3. G3/G7/G8 reconcile 1.3/1.4 services, then implement verified gaps.
4. G4/G5 Office and SQLite extraction; G6 network/sandbox threat model before shared implementation.
5. 2.0 unified compositor and game-loop contracts after compatibility and performance evidence; preserve roadmap release authority.
Each extraction uses separate draft PRs, migration adapters, rollback plan and cross-app evidence. No stable branch or production changes.

## Audit limitations
Selective source inspection, not exhaustive code/security audit. Active app PRs, CI logs, license files beyond README statements, full dependency graph and physical terminal behavior remain to be verified. No runtime benchmarks or tests performed. Office is located on examples/office, not main. The 2027 roadmap already covers many proposed capabilities; this charter adds evidence, extraction order and release qualification rather than replacing it.
