# TAF | consolidated release roadmap
**Architecture audit and proposed release plan · 23 December 2026 · Revised for cross-app interaction and 1.2 integration**

## 1.5.0-rc.1

The [release guide](release.md) covers the candidate based on 9c89976 and 7d6d54f. Both include 3cbf466. The [1.4 W10 record](w10.md) is a historical control. Run [one W12 soak](w12-soak.md) on the combined build before any stable decision.

See the [1.5 audit, decisions and release gates](roadmap-1.5.md) and the [developer workflow](sdk.md). The earlier W11 backlog below retains its original numbering.

## 1.4 development · JSX, local packages, SSH keys, audio, animation and responsive layouts

The 1.4 branch combines the Office candidate at `3cbf466` and the complete JSX-first work from #30 at `a5ad607`. JSX is the primary authoring path for this milestone. Each new kit control ships JSX source, compiled JS, types, keyboard input and semantic output. Keep the same core usable without a compiler or a pointer. The default manifest target remains 1.3.0. Use the explicit 1.4.0 target for preview apps.

The eighth development build adds [W9c responsive geometry](responsive.md). Liner Notes, Catalog and Workbench exercise view and pane sizes, stateful layout changes, wrapping and inspector reports. The [resize simulation](responsive-qualification.md) covers 200 in-memory callers. Release qualification remains open.

The seventh development build implements the [W9b animation toolkit](animation.md) on the existing 1.3 view clock. [Night Harbor](../examples/harbor/app.jsx) exercises layered sprite and ANSI playback, keyboard and pointer interaction, interrupted transitions, opt-in audio and static fallbacks. The loopback inspector can scrub a live timeline. Performance checks run against simulated callers. W10 still requires the combined application soak, rollback rehearsal and physical client review.

The sixth development build implements W9a [optional playback](audio.md) in the framework and developer preview. The [engine](../packages/audio/README.md) incorporates the code from #44, #46 and #47 at `0e22be2` and adds native TAF-Tracker project playback. The new JSX controls ship in core and work silently. Browser consent and local PCM capture are automated. Physical speaker checks, authenticated remote delivery beyond the loopback preview, IT modules and downstream adoption remain separate.

The fifth development build covers W9 in TAF. The [catalog, Workbench and Reader](localization.md) use English and Spanish with language-independent terminal encoding. [Translation tooling](translation-tools.md) checks packs and expands test messages. [Semantic output](semantics.md) drives a keyboard-only text stream and a local browser reading pane. Review with real screen readers and physical terminals remains open. Nightline expert-mode coexistence and DCC adoption require separate application work.

The fourth development build adds [opt-in SSH public-key authentication](ssh.md) for W8a. The host authorizes the account and registered key. TAF verifies signed requests through the provider. The [JSX catalog](catalog.md#remember-a-layout) exercises per-caller preferences with a plain layout on both ANSI/CP437 and UTF-8 terminals. This is an initial accessibility example for W9.

The third development build implements the local part of W8. [Operator commands](package-cli.md) review verified archives, check dependency pins and grants, stage changes and restore inactive releases. The [JSX catalog](catalog.md) connects [the package store](packages.md) to host-approved apps and caller-specific services. Remote distribution and automatic code loading are outside this milestone.

The second 1.4 development build adds [component lifetimes and reusable state](components.md), [focus scopes](focus.md), the local [JSX inspector](development.md#inspect-jsx-components) and [Workbench](workbench.md). These features share the interactive view loop and preserve keyboard-only operation.

The first implementation covers [the component kit](../packages/kit/README.md), [drag and capture](views.md#drag-across-a-surface), multi-file JSX development and offline consumer tests. Keep #48 on its frozen 1.3 candidate. Review the independent client profile and transport changes in #36 and #39 and the application qualification work in #45 separately. Downstream accessibility adoption, W10 and physical client qualification remain ahead. This branch is for development only.

## Decision summary

TAF 1.2.0 shipped after Windows qualification and soak review. This document records the original plan. [TAF 1.3.0](release.md) combines the framework drafts and mouse support. Application deployment remains separate. Preserve existing APIs and keep process isolation distinct from a security sandbox.

**Make animation a core 1.3 capability alongside layout, rendering and input.** Both JSX and imperative apps should be able to schedule a timeline, transition between views and animate a clipped panel without running a private frame loop. The new primitives must preserve interaction when motion is disabled. See [First-class animation](#first-class-animation) for the audit, proposed behavior and test profiles.

**Prove 1.3 with two callers and two apps.** When a friend enters DCC, Nightline can show “Finch entered DCC. Press J to join.” The caller can act without waiting for motion or sound. This requires input, accessible panels, animation and [host-mediated delivery](#cross-app-interaction) working together. Identity, grants, scoped settings and a minimal manifest support that path.

Keep the optional audio contract, silent fallback and a working test adapter in 1.3. Target opt-in browser playback in 1.3.1 if independently qualified. Its absence cannot hold up the core release. Schedule local native playback and SSH public-key authentication for 1.4. Keep existing password authentication and host identity providers working.

These are proposed release decisions. The RC1 audit below is historical. The 1.3 prototypes and the new integration gate are tracked separately.

### A1 follow-up · Mouse input in 1.3.0

The 1.3 integration supplied the standalone SGR decoder and widget hit testing. TAF 1.3.0 [connects both to the live session](widgets.md#enable-mouse-input) and adds legacy reports, the preview canvas and a manual reader. Qualify physical clients separately, especially SyncTERM and Windows Terminal. Keep drag gestures in the 1.4 plan.

### 1.3.1 · JSX-first application development

Start new interactive examples with JSX and synchronous function components. Keep state, command authorization and input ownership in the existing application loop. A component can combine ordinary controls with a described `surface` from an imperative renderer. Preserve the plain JavaScript starter for offline use and the same widget tree for both APIs.

| Area | Acceptance |
| --- | --- |
| First app | Lead with the JSX starter. Demonstrate component boundaries, local preview and a precompiled JavaScript entry point that runs without a compiler. |
| Panels and input | Exercise a styled panel, command menu, modal scope and an animated region. Enter and a mouse click must invoke the same action exactly once. Keep controls usable during transitions and after resize. |
| Compatibility | Compile strict TSX against the packed install with both automatic transforms and no DOM declarations. Retain the existing JavaScript, byte, cell, CP437 and keyboard-only paths. |
| Application rehearsal | Exercise text entry, delayed spectator views and an exclusive child session on compact and wide layouts. Preserve the draft and focus on return. Retain plain output and reduced motion. Keep application-specific code in the application repositories. |

The development branch is based on the integrated 1.3.0 candidate, including `surface.onPointer`. Treat this as a scoped patch roadmap.

| Track B on draft #30 | Implementation and checks |
| --- | --- |
| JSX-first onboarding and reusable components | The [starter](development.md#compose-a-jsx-app) compiles Counter to JavaScript and tests keyboard and click input. The Friends example and both strict automatic transforms remain covered. |
| Interactive surfaces | Survey and [Stepdeck](development.md#stepdeck) share a grid for keyboard and local pointer selection. The offline package check runs the compiled sequencer. |
| Embedded applications and diagnostics | Stepdeck calls a pattern picker and uses bounded [diagnostics](development.md#inspect-frame-times-and-app-lifetimes). The headless rehearsal delays a spectator notification during a child visit and checks focus, editing and plain output after resize. |
| Optional browser audio | The [preview adapter](foundations.md#browser-preview-audio) supports four synthesized effects after caller consent. Worker tests check isolation. Browser automation checks rendered samples, mute and restart. Physical listening remains a separate check. Native playback and tracker engines stay in 1.4. |

Preserve the default JavaScript starter and 1.3.0 manifest compatibility target. Keep drag, pointer capture, major widget additions and new layout behavior in 1.4. Keep application-specific work and production changes separate. Do not publish this development build.

## 1. Audit baseline and PR disposition

| Ref | Exact revision | Status / disposition |
|---|---|---|
| TAF main | 1d3bb92c93a3b118dc131beb61c8c4d52d3b84f9 | Stable 1.1 baseline; preserve |
| TAF PR #6, original RC1 audit | 2d869383aaffdffa144e837db498645d1f4ef1f3 | Draft 1.2.0-rc.1; 19 changed files; targets main. Hold promotion pending soak/qualification |
| TAF PR #6, animation review | 61344a5e82651ad50b6f84416926c0b7dad29333 | Same runtime as the original RC1 audit. [Two additional commits](https://github.com/lowtolerance/TAF/compare/2d869383aaffdffa144e837db498645d1f4ef1f3...61344a5e82651ad50b6f84416926c0b7dad29333) touch the verification workflow and client checks. |
| TAF PR #7, examples/taillight | 1fde13a203ef63fb487781c90aaec24cb6113d5b | Open, not draft; targets main. Independent 1.1 example; validate Windows playback and resolve shared gallery/package/docs conflicts before adopting |
| TAF PR #8, examples/lookout | fea8aef3ee53dd5a26bc54baf992b20afdf7dfe4 | Open, not draft; targets #6 branch. Acceptance showcase for live resource/app/process/service APIs; optional merge after 1.2 qualification, or separate clearly identified candidate |
| DCC PR #19 | e03d9a4de897f8102cf7d32f664591879f899015 | Draft; pins RC1 TAF; hold |
| Nightline PR #36 | 1fd4b1dd3ae6849808ca5fea21f6b3d70034f1ff | Draft; pins RC1 TAF and DCC; hold |

The PR #6 diff is primarily runtime, declarations, docs, packaging and tests, not a new UI framework. It already implements bounded live JSON publication, generation leases, application drain/resume, schema-aware checkpoints, review revisions and rollback, process supervision and writer handoff with health and commit hooks. App/state ownership stays in the host. The review history is process-local; a worker inherits host-account privileges. Existing 1.1 responsiveness, theme roles, JSX, layouts, input queues, transport adapters and memory transport carry forward.

The RC1 verification run 51222397143 recorded success on Node 22.5.0, 22.x, 24.x and 26.x. That run used Ubuntu only. The [later draft workflow](https://github.com/lowtolerance/TAF/blob/61344a5e82651ad50b6f84416926c0b7dad29333/.github/workflows/verify.yml) adds the Windows matrix. This review makes no new qualification claim. PR #6 reports 196 unit tests, three client checks and offline TypeScript package installation. Downstream Windows job evidence is valuable but not full upstream Windows coverage. Nightline's RC1 report describes a 120-second DCC local Linux soak (30 switches, 1,095 inputs, p50/p99 3.69/20.25 ms) but explicitly says it is not real caller capacity or a long-term stability test, and holds promotion pending a separate 43,200-second run and review. This audit did not independently rerun tests or verify completion of that extended run.

Examples are not framework contracts. Lookout's shared SSH password does not authenticate individual incident authors. Taillight's Windows audio subprocess is untested per PR #7. Neither should block RC1 unless deliberately included in its candidate artifact. Do not merge either automatically.

## 2. Twelve proposals: evidence, gaps and definition of done

Priority: P0 = foundational/retrofit-sensitive, P1 = useful and bounded, P2 = optional expansion. Status refers to audited RC1 and distinguishes partial building blocks from end-user completeness.

| Work ID / proposal | RC1 evidence and gap | Priority / release | Acceptance |
|---|---|---|---|
| A1 Mouse | src/ui/view.js already routes keys with capture/bubble and focus; src/ui/layout.js has geometry. src/term/input.js + decoder.js parse keys, not real mouse. caps.js explicitly says mouse later. src/dev/web/client.js and worker.js send a database-specific pointer event; wheel translates to up/down. src/sqlite/app.js consumes pointer. No general typed pointer path. | P0 1.3 contract + basic clicks/wheel; advanced drag 1.4 | Real SSH/local clients plus SyncTERM where supported; fragmented SGR and supported legacy mouse protocol; modal hit testing, clipping, nested scroll routing, stale resize, focus and all applicable core widgets; keyboard parity; raw/binary transitions restore modes; no key loss. Client support verified, not assumed. |
| A2 Accessibility | src/ui/node.d.ts has UI labels, stable IDs and focus callbacks; view.js tracks focus; theme.js offers mono; animation clock and marquee already exist. Cell snapshots cannot recover semantics; no alternate plain renderer or screen-reader API. | P0 1.3 semantic tree and plain renderer; 1.4 reference-app adoption | Built-in widget roles/name/state/actions, deterministic reading/focus order, labels/errors, no decorative art/ANSI cursor animation in plain output, masked fields never exposed, live announcements throttled. User can choose before login; persist preference after login. NVDA + Windows Terminal or verified accessible client, another OS screen reader, keyboard-only and CP437 tests. |
| A3 Document reader | Existing editor/list/table scrolling, text overflow and trusted ANSI/SAUCE parser; SQLite schema/inspector scrolling is bespoke. No common structured reader or bookmarks. | P1 1.3 document and viewport interfaces; 1.4 DocumentView package | Plain/structured/formatted/ANSI blocks with art alt text; wrap/reflow, search, keyboard and mouse, logical anchor persists across width change/restart, streaming logs with pause/follow; bounded viewport and search; no execution of caller markup or automatic links, unsafe URI schemes rejected. |
| A4 Per-user settings/data | AppView.services is host-granted and typed, migration schemas describe transient application checkpoints. No durable scoped storage or principal contract. | P0 1.3 | Stable app-scoped and principal-scoped keys; preferences, saved data and session state distinct; transactions/atomicity, versioned schemas, quotas, isolation, adapter test including memory and durable reference adapter; failed or interrupted migration does not corrupt existing data. Existing host databases remain authoritative. |
| A5 Translations | src/term/width.js implements per-code-point width, not full grapheme segmentation; caps uses locale as encoding hint; labels allowed but confirm/fallback strings are hardcoded. No catalog/locale service. | P0 1.3 contracts + built-in strings; 1.4 tooling/language packs | Catalog namespaces, interpolation/plural rules, fallback, locale vs encoding independent, Intl format dates/numbers with time zone; full grapheme-safe measurement/truncation/editor cursor, CP437 degradation explicit, pseudolocale test with expanded strings and CJK/combining/ZWJ fixtures; RTL capability explicitly unsupported until proven. |
| A6 Components kit | Built-in JSX row/column/menu/list/tabs/forms/table/editor exist. Component functions return existing primitives; IntrinsicElements and normalization currently enumerate built-ins. Advanced components need public primitives, not internals. | P0 1.3 extension API; P1 1.4 kit | Independently packed library imports only documented exports, uses same layout/input/focus/semantic APIs, menu bar with configurable shortcut, lazy tree view and keyboard/pointer resizable split pane; works in plain mode; no new core runtime dependencies. |
| A7 SSH keys | src/transport/ssh.js accepts password/keyboard-interactive only, with host auth callback and opaque principal. Existing shell/attempt/timeout limits. | P1 1.4 (W8a) | Optional public-key auth verifies signed proof of possession via provider (unsigned offer is not proof); authorized-key mapping to host principal; invalid signature, unlisted/revoked key, malformed inputs, wrong account, repeated attempts and cancellation tested. Keep password behavior and host auth policy. |
| A8 Manifest | package.json is npm metadata; CLI uses entry configuration; createAppRegistry names apps and generations; no unified app descriptor. | P0 1.3 schema/validator, 1.4 package management | Versioned JSON schema, namespaced stable app IDs, actions/events/panels, compatibility range, lifecycle/schema versions, capability grants, dependencies, locales and accessibility metadata. Unknown required fields/version fail closed; package uses same descriptor, no parallel manifest. Host validates declarations and grants; no claim of sandbox. |
| A9 Windows CI | The original four Ubuntu jobs now have Windows counterparts in draft #6. Downstream Windows jobs pass. PRs #7/#8 explicitly note Windows limitations. | P0 1.2 gate; ongoing | Native Windows npm ci, npm run verify, exact archive offline TypeScript and migration tests, SSH/Telnet/WebSocket loopback, path spaces/non-ASCII, watcher/atomic rename, process signals/child cleanup, SQLite authorizer full on modern Node, clean teardown; manual real terminal tests. Retain the portable SQLite capability check. |
| A10 Audio (added after initial audit) | Taillight PR #7 demonstrates app-owned synthesis/playback, not a shared session-aware audio API. Windows playback is unverified; host-local playback is not remote caller playback. | P0 1.3 capability/service contract; P1 1.3 browser preview if qualified, 1.4 native playback and expanded engines | Existing applications and legacy clients work with no audio adapter; supported clients receive session-scoped music/effects/ambience, negotiated capabilities and preferences; silent degradation, bounded playback and teardown; no audio bytes injected into unsupported terminal streams. |
| A11 First-class animation | The existing clock, marquee deadline, clipped drawing, browser coalescing and session backpressure support motion. Applications still coordinate their own sequences and transitions. See [audit and design](#first-class-animation). | P0 1.3 core timelines, transitions, scheduler, layers, sprites and both APIs. P1 1.4 choreography, assets and tools. | Exercise simultaneous panels, interrupted navigation, deterministic playback and static equivalents under input load and constrained output. See §6. |
| A12 Cross-app interaction | Host grants and lifecycle hooks exist. Manifest declarations alone cannot deliver a notification or invoke a join action. | P0 1.3 W5c | Two apps and two authorized callers exchange scoped events and presence. One accessible prompt routes an explicit action. Private, revoked, expired or duplicate requests cannot open another session. See [W6 tests](#cross-app-interaction). |

## 3. Additional recommendations: keep, extend or defer

| Work | Existing building block | Release and boundaries |
|---|---|---|
| Capability negotiation | term/caps.js static ansi/modern/web and TERM/env heuristics | 1.3 extend profile with pointer/paste/encoding/color/width/links flags and motion policy; conservative defaults and overrides; active probing only with bounded replies and opt-in, never hang login. |
| Responsive layout | ui/layout.js single geometry pass, dimensions, grow, rows/columns; resize and small-terminal tests | 1.3 add measurement/constraints and explicit breakpoints only if needed; do not replace existing layout. Validate 80x25, narrow 40x20, 132x43, max supported dimensions; no inaccessible controls or clipped labels. Browser responsive canvas is not adaptive app layout. |
| Composable panels | Nested layout, clipping, surfaces, disjoint retained regions and child suspension | 1.3 add scoped panel identity, layers, invalidation and input ownership to the public extension contract. Preserve the existing Panel alias and exclusive child behavior. 1.4 reuse these primitives in the kit. |
| Lifecycle and resource ownership | runtime/index.js cancellation and child ownership; migration.js per-generation abort/disposal; process.js supervised deadlines | 1.3 unify a documented scoped cleanup convention atop existing signals, leases and hooks. Add activation/disposal contracts without a second app registry. No arbitrary JS stack migration. |
| Security and isolation | trusted host-provided services, bounded I/O, auth and process supervision | 1.3 threat model and deny-by-default grants for mediated services; 1.4 trust-reviewed packages only. Real untrusted-code sandbox is separate project, after 1.4 unless required before open marketplace. |
| Headless SDK | MemoryTransport, TerminalSession, deterministic clocks and reference fixtures | 1.3 public convenience harness for events, semantic snapshots, frame asserts, time, fault injection and disposal. Reuse existing scripts/check-package.js offline consumer. |
| Commands/keybindings/navigation | view key handlers, item actions, focus, push child | 1.3 action descriptors and namespaced registry with context-aware keymap and priority; 1.4 command palette/deep-link routes (host policy). Do not pull Nightline slash conventions into core. |
| Semantic theming | ui/theme.js role palettes, ocean/amber/mono | 1.3 extend current roles and preference binding; add high contrast and reduced motion; avoid new parallel theme engine. |
| Clipboard/paste | browser client bounded paste; worker posts app-specific paste | 1.3 normalize bounded bracketed paste and web paste; do not turn pasted bytes into commands. Clipboard read/write is optional and host/client dependent; no automatic OSC clipboard access. |
| Logging and diagnostics | session diagnostics, runView onFrame and migration/process events | 1.3 structured opt-in metadata, bounded logs with correlation and version; redact secrets/user text. 1.4 inspect UI optional. |
| Notifications and background work | Host services and live resources | 1.3 foreground, session-scoped notices and actions through W5c. 1.4 optional inbox, offline delivery and bounded background adapters. Distributed scheduling stays deferred. |
| Undo/redo | widget-local edit state | 1.4+ optional component history for reversible edits, not universal transactional undo for arbitrary app actions. |
| Application registry | registry is a runtime lifecycle tool, not package distribution | 1.4 local installation/catalog; remote registry 1.5+ with signing, revocation and threat review. |
| Documentation/product builder | CLI templates, browser preview/gallery, JSX precompile | 1.3 enhance existing scaffold/preview/inspector; 1.4 kit/package docs and compatibility examples; standalone maker 1.5+. |

### Further additions worth prioritizing

- P0: publish an API stability matrix, minimal supported terminal capability profiles and support policy. Existing docs/release.md promises compatible minor versions and a major version for breaking public API changes. Do not present newly introduced APIs as stable until external strict TS fixtures prove them.
- P0: security boundaries for user-supplied text, markup, control sequences, and storage paths; preserve trust distinctions in ANSI/MCI/raw transfers.
- P0: secret-handling and retention model for identity, audit, accessibility transcripts and diagnostic events; no masked field contents in semantic tree, logs or tests.
- P1: a small interoperable test corpus for supported terminal encodings, protocols, clients, and Unicode widths. Separate actual client compatibility from headless xterm tests.
- P1: dependency/license/SBOM and archive provenance, verification and rollback plan for distributable packages; hash identifies bytes but does not authenticate publisher.
- P2: plugin SDK and showcase registry after extension/package contracts mature. Keep audio engines, RPG, IRC/FTP, BBS-specific admin and developer studio outside core; core may define optional audio capability/service contracts without an engine dependency.

## 4. Proposed dependency and milestone order

Windows gate is independent and can be done without altering any public feature.

### 1.2 RC stabilization (W0)
Existing PR #6 only: release verification, Windows upstream CI, complete review of extended soak and fault results, archive provenance, downstream compatibility. Scope creep prohibited. Optional Lookout qualification must not silently change RC1 exact pinned artifact. If anything changes runtime/package content, reissue/pin the candidate and repeat gates. No production deployment or stable promotion under this audit.

### 1.3 Foundation (W1-W6, merge in reviewable increments)

**Integration gate before further runtime changes.** [W2](https://github.com/lowtolerance/TAF/commit/e400881ab85a08e10c2ef7364f1d2b207312b24d) and [animation #10](https://github.com/lowtolerance/TAF/pull/10) share the 1.1 base `1d3bb92` with [1.2 #6](https://github.com/lowtolerance/TAF/pull/6). At `08c9945`, the [animation stack](https://github.com/lowtolerance/TAF/compare/61344a5e82651ad50b6f84416926c0b7dad29333...08c9945c63686249932ec71722f9c1d6ed20d31e) is six commits ahead and eleven behind RC1. W2 changes UI code. The animation commit also changes `src/runtime/index.js`, where 1.2 adds checkpoint eligibility. Green prototype CI does not cover their combination.

Until approval, continue isolated UI and fixture work. Once 1.2 is approved, pin its exact commit and archive, create a fresh 1.3 integration branch there and replay planning, W2, then the animation delta in order. Preserve review history and compare each diff before moving dependent work. Reconcile child suspension, input ownership, transfer and checkpoint rules explicitly. Run W1 with **both** legacy and live fixtures enabled against the combined package, plus migration, rollback, disposal, backpressure and Windows/Unix verification. Stop runtime expansion on failure. Keep fixes on the integration branch.

1. **W1 contract freeze and test harness.** Inventory documented exports, fixture tests for 1.1/1.2 compatibility, cross-platform matrix; define additive event, semantic and capability contract proposals before code. Define time, playback, cancellation and presentation contracts here. Start with a fake clock and deterministic frame fixtures.
2. **W2 input + geometry + Unicode.** Typed incremental decoder/events, capability profile, hit-testing, focus, lossless queue integration, paste and grapheme-safe measurement/constraints. Extend existing view controller, not alternate loop. Depends W1.
3. **W3 semantic rendering + accessibility.** Build semantics from normalized tree, independent no-motion plain renderer, focus and live announcements, imperative provider API, command registry/keybindings and high-contrast theme. Depends W1/W2.
4. **W4 identity, storage and lifecycle.** Host-issued principals, scoped grants, preferences and app data, migrations, cancellation and generation disposal. Build on the approved 1.2 runtime and W1. W5c needs identity and disposal only. It must work with in-memory state and existing host authentication.
5. **W5 manifest and extension primitives.** Stable descriptor/validator and command/event/region registration, component extension surface (geometry, focus, events, semantics, rendering), document model anchors and viewport. Depends W2/W3/W4. A draft manifest schema can be designed alongside W1.

   **W5a optional audio foundation.** Require capability negotiation, scoped preferences, silent fallback and a deterministic test backend. Qualify browser playback independently. Depends on W2 capabilities, W3 semantics, W4 grants and W5 descriptors. Use Taillight as a reference only.

   **W5b first-class animation (1.3).** Build the timeline evaluator and transition player on W1. Integrate scheduling with W2 input and geometry, W3 semantics and motion preferences, W4 lifetime scopes and W5 panel primitives. Expose equivalent JSX and imperative controls, keyframes, easing, sprite playback and clipped composition under session budgets. W5a and W5b can proceed independently.

   **W5c cross-app interaction.** Build event delivery, presence, actionable notices and command routing on W1 contracts, W2 input, W3 semantics, W4 grants and lifetimes, and W5 declarations. Prove the static path first. Add W5b presentation in W6. No audio, SSH keys, persistent inbox or external broker required.

6. **W6 ecosystem readiness.** Improve existing CLI/preview, headless tests/consumer fixtures, minimal external sample built only against packed public APIs, migration guides, validate Nightline and DCC existing 1.2 behavior. Depends W2-W5, the W5a contract, W5b and W5c. 1.3 ships primitives and working examples, not a full package ecosystem.

### 1.4 components and ecosystem (W7-W10)
7. **W7 kit and document view.** Separate optional package; first ship menu bar, tree, split panes and DocumentView. Depends W2/W3/W5. Reuse built-in tables/tabs rather than duplicate.
8. **W8 packages.** Local trusted installation from exact verified archives; manifest validation, compatibility/dependency checks, permissions review/grant, dry-run, staged install and rollback, immutable dependencies. Preserve current GitHub tarball distribution: package.json private:true is intentional. Public npm or remote marketplace requires separate decision. Never run arbitrary installer scripts from unknown packages. Depends W4/W5/W6.

   **W8a optional SSH keys.** Implement A7 against the W4 principal contract, with independent provider tests and unchanged password fallback.

9. **W9 localization/accessibility adoption.** Catalog tooling, translation packs, app integration, Nightline expert-mode coexistence with plain-mode preference; use DCC as harder exemplar, not promise automatic conversion. Depends W3/W4/W5.

   **W9a optional audio expansion (1.4).** Complete browser playback if deferred and qualify an explicitly local native adapter. Optional package for tracker playback (candidate MOD, XM, S3M and IT formats), synthesis/sampled playback, bounded mixing/fades, reusable audio components, synchronized cues and dynamic soundtrack tooling; design an authenticated enhanced-client playback channel with explicit opt-in and graceful fallback. Validate specific codecs/clients and scope the first supported format set before promising all formats. Depends W5a, W7/W8/W9.

   **W9b animation toolkit (1.4).** Extend W5b with nested timelines, reusable transitions, procedural effects, asset playback and an inspector. Use W7 for widgets, W8 for trusted assets and W9 for accessible examples. Only synchronized audio cues depend on W9a.

   **W9c responsive layout and container geometry (1.4).** Resolve nested size queries after allocation, keep a stable component tree on direction changes, inspect clipping and overflow, and exercise keyboard, pointer, modal and audio continuity across terminal sizes.

10. **W10 release quality.** Independent packaged sample, documented migration, OS/transport matrix, component accessibility, storage isolation, adversarial package inputs and rollback. Depends W7-W9, W8a, W9a, W9b and W9c.

### 1.5+ (W11)
Remote registry and untrusted-code execution isolation, standalone Product Builder/Game Maker, advanced editing/history, further multimedia adapters beyond the 1.3/1.4 audio scope, optional navigation/deep linking, distributed work, RTL/bidi only after real-client tests. Keep optional and demand-driven. Do not announce marketplace support until trust, compatibility, publisher verification and revocation are established.

## 5. Compatibility contracts: required ADR decisions before implementation

These are design constraints; API spelling below is illustrative.

1. **Events and transports:** keep existing KeyInput, key(), post(), createKeyDecoder, createView.dispatch(), one pending read, raw/binary semantics and existing bounds/backpressure. Introduce an additive normalized event interface/read API or compatible event opt-in; do not broaden legacy readers silently. Only one dispatcher owns the queue. Event coordinate origin is 0-based cells, pointer event includes action/button/modifiers, scroll delta and layout revision. Validate event shape/size at trust boundary. Preserve exact order for discrete keys/press/release/paste/modal/resize; optional coalescing limited to documented move events. Unknown capability => keyboard fallback. Mouse/paste mode reset after teardown/transfer.
2. **Semantic tree:** stable IDs, role, accessible label/description, value/state, logical order, focus, actions, grouping and live announcements. Use same source of truth for visual and plain commands, not OCR of framebuffer. Imperative drawing must explicitly provide semantic alternative. Decorative art absent, masked content inaccessible. Plain mode provides bounded append-only text/prompts and avoids redraw chatter, not simply a theme.
3. **Text/layout:** document width under a capability profile; use grapheme segmentation and safe fallback on legacy encodings. Keep charWidth/strWidth/truncate source compatibility; introduce measurement APIs and verify rendering behavior changes via fixtures. Encoding not inferred directly from preferred language. IDs (including labels' message IDs) are stable across locale.
4. **Lifecycle:** AppView/services remains an additive host-owned API; createAppRegistry/createUpdateManager remain lifecycle and replacement authorities. Drain default, resume only explicit checkpoints; state schema version independent from app/manifest versions. Per-session/app/generation cleanup idempotent, abort before disposing resources, partial failures not leaked. No mandatory new lifecycle wrapper for legacy applications.
5. **Identity and persistence:** host issues opaque stable principal scoped to host/tenant; don't use display names or caller-supplied IDs for authorization. Per-user apps cannot address other users' data unless explicit authorized grant. Preferences namespace distinct from game world/shared domain data. Version, adapter atomicity/durability, export/delete, quota, secret storage and migration policy documented. Resume checkpoint is not durable storage. Existing databases never automatically moved.
6. **Extension contract:** use existing JSX functions; expose documented custom behavior only through typed public primitives and permission-aware AppView services. Same focus, hit-test, render and semantic contracts for first-party and third-party components. Keep core at zero runtime dependencies unless explicitly approved; no reliance on wildcard internal helpers.
7. **Manifest:** one data-only descriptor, schema-versioned separately from package/app version; strict validation, namespaced IDs, compatible TAF range, trusted entry, commands/actions, events, panels, services/capabilities requested, storage schema, locales, lifecycle and dependencies. Unknown required versions rejected; optional fields tolerated under specified rules. Grant is host decision; declared permission is not authorization. Descriptor cannot encode shell commands or arbitrary executable paths. Keep npm metadata separate; a single canonical TAF descriptor is included verbatim in distributions.
8. **Security/provenance:** existing services and process workers are for trusted executable code; host privileges remain. No third-party arbitrary execution for untrusted packages without separately designed isolation boundary. Validate signatures/digests/publisher policy, preserve private operator controls, no credential or caller text in telemetry, and reject stale results/approvals.
9. **API stability:** compatible new APIs/features in 1.x; old APIs and documented subpaths continue to work, deprecations with guide/fixtures; incompatible API changes require 2.0 or independent opt-in interface. Terminal wire/input compatibility and user data compatibility documented separately. Keep package ESM, MIT, Node >=22.5 unless a separately approved compatibility decision changes it. Preserve legacy CP437 and 80x25 usability.

10. **Audio service and capability contract:** audio service is optional, session scoped, host granted and independent of renderer/transport. A missing or unsupported backend uses a no-op implementation with explicit support status; application logic, game state and input timing must not depend on playback completing. Define capability flags (none, bell, synthesized, sampled, music, mixing, supported formats, limits), opt-in negotiation with conservative fallback, and session preferences (music/effects/ambience volume, mute, optional bell). Define stable asset IDs, play/stop/pause/loop/fade and cleanup handles; validate commands, cap voices, queue, duration, asset sizes and work. Keep asset resolution restricted to application-owned approved resources; never accept arbitrary URLs, local paths, shell commands or unauthenticated playback requests. Audio must not block input/render loops or leak across reconnects, caller generations or raw/binary transfers. No new core runtime audio-engine dependency.

11. **Animation contract.** Specify one session time source and presentation path for declarative and imperative motion. Keep existing clocks, marquee, `draw`, `createRegions`, manual loops and `tickMs` compatible. Document stable track identity, timeline boundaries, transition interruption and scope disposal. Keep the core independent of audio and external animation engines.

### Cross-app interaction

The [1.2 runtime](https://github.com/lowtolerance/TAF/blob/61344a5e82651ad50b6f84416926c0b7dad29333/src/runtime/index.js) grants services to each app and suspends a parent during `push`. Its [registry events](https://github.com/lowtolerance/TAF/blob/61344a5e82651ad50b6f84416926c0b7dad29333/src/runtime/index.d.ts) describe deployments. W5c adds a small, optional in-process service under `AppView.services` shared across sessions on one host. TAF supplies delivery and lifecycle rules. The host owns relationships and policy. DCC owns admission and party state. A remote DCC server needs a trusted host adapter. The local fixture makes no network interoperability claim.

| Proposed operation | 1.3 contract |
| --- | --- |
| Publish and subscribe | W5 declares versioned, namespaced topics, payload schemas and actions. Grant publish, subscribe, presence read/write and invocation separately. Derive tenant, sender, app and generation from the host. Validate payloads and recipient grants before delivery. No global subscriptions by default. |
| Observe presence | Subscribe with a filtered snapshot and revision, then ordered changes. Track expiring leases per session and app. Aggregate across devices so one disconnect cannot mark a still-active caller offline. Clear on exit, expiry or generation disposal. Apply friendship, visibility, blocks and tenant boundaries to snapshots and changes alike. |
| Notify | Route a short text notice and optional action reference to the active view. Announce once through W3. Respect mute and dismissal. Never steal focus, inject keys, write into a transfer or start another input reader. During child ownership, refresh state on return and discard expired prompts. |
| Invoke | Only an explicit command can invoke an allowlisted host action. Bind a short-lived opaque reference to the intended caller, session, destination and generation. Recheck authorization, availability and capacity on use. Deduplicate by request ID through expiry and cap outstanding requests. Return success, denied, expired, busy or unavailable. A notice cannot launch code or supply an executable path. |

**Delivery limits for review.** Start with 4 KiB per event and 64 pending events per subscribing session, with bounded subscriptions and publisher quotas. Deliver asynchronously in order per subscription, best effort with no durable replay. Coalesce superseded presence changes by subject. On overflow flag a resnapshot, reject excess actions explicitly and count drops without logging payloads. Isolate failing listeners. Abort subscriptions and invalidate outstanding references on disconnect, grant revocation or generation replacement. Reconnect from a fresh authorized snapshot. No delayed action executes automatically.

**W6 acceptance scenario**

1. Run two fixture apps against the packed public API with two independent caller sessions. Finch enters DCC. Only a permitted friend sees the presence change and one “Finch entered DCC. Press J to join” notice. A blocked or unrelated observer sees neither. Test a second device and a missed heartbeat.
2. In a command context, J asks the host to join. In an editor J remains text. Provide a discoverable alternative through the command list. Check modal ownership, raw transfer, reduced motion, silent audio, plain text, CP437 and cell output. Verify one admission on repeated activation, then return with focus and input intact.
3. Revoke friendship, leave the game, fill the party or reload the target between announcement and activation. Reject stale requests with safe feedback and no state change. Reject forged sender and cross-tenant payloads. With the service absent, ordinary app navigation still works.
4. Stall a subscriber and send 1,000 presence updates alongside the 128-key fixture. Check queue bounds, final snapshot convergence, input order and unaffected delivery to a second subscriber. After disconnect and replacement, assert zero retired subscriptions, leases, pending callbacks or usable old references.

### Optional audio delivery and compatibility matrix

| Client/connection | 1.3 behavior | 1.4 extension |
|---|---|---|
| TAF web client | Silent by default. Optional preview after user consent and qualification | Complete browser adapter if needed, then mixing and scheduled cues |
| Local interactive terminal | Silent or opted-in supported bell | Explicitly local native adapter on verified platforms |
| Standard SSH or Telnet | Silent by default; optional bell only with caller preference and supported terminal | Remains silent/bell unless explicitly negotiated enhanced client protocol |
| SyncTERM | Standard silent/bell fallback; any richer extension requires verified client/version/configuration support | Evaluate documented compatible extensions; no assumed tracker or sampled playback |
| Enhanced/native client | Silent unless capability explicitly negotiated | Versioned opt-in audio channel; authenticate and bind to same caller/session; bounded events/assets and independent flow control |
| Plain/accessibility mode | No reliance on audio; optional nonessential cues, configurable volume and mute; equivalent text for important information | Validate cue rate and interaction with assistive technologies |

A remote caller must never cause the server's speakers to play automatically. Keep native playback restricted to an explicitly authorized local session. Browser playback uses a side channel or structured events, not raw PCM embedded in ANSI, SSH or Telnet streams. Critical notifications always have a text/semantic equivalent. Unsupported or unavailable audio is never a fatal error. Persist preferences through the scoped settings contract; apply mute and volume immediately. Document caller capability and policy separately from technical backend availability.

Illustrative application-facing usage (not a finalized API): `audio.playMusic("floor-3", {loop: true})`, `audio.playEffect("critical-hit")`, `audio.stopMusic({fadeMs: 2000})`. A host may omit the service or supply a silent adapter; entries are named resources, not filesystem paths. One application action may trigger visual and optional audio cues; neither output controls gameplay. Audio implementation stays in an optional package (candidate name `@lowtolerance/taf-audio`).

### First-class animation

**1.3 goal.** A friends panel can reveal its rows in order and animate a presence change while the caller types in another panel. A slower caller sees fewer frames. A caller with motion disabled sees the updated list immediately. In each mode, the caller can act on the updated data immediately.

#### What TAF already provides

The animation review compared [1.1 on main](https://github.com/lowtolerance/TAF/tree/1d3bb92c93a3b118dc131beb61c8c4d52d3b84f9) with [the 1.2 draft](https://github.com/lowtolerance/TAF/tree/61344a5e82651ad50b6f84416926c0b7dad29333). The view, draw, layout, session, screen and Tinycode player files below have identical blobs on both revisions. The live generation model comes from 1.2. The example in PR #7 is separate.

| Source | Existing behavior | Implication for 1.3 |
|---|---|---|
| [View loop and clocks](https://github.com/lowtolerance/TAF/blob/61344a5e82651ad50b6f84416926c0b7dad29333/src/ui/view.js#L172-L299) · [view types](https://github.com/lowtolerance/TAF/blob/61344a5e82651ad50b6f84416926c0b7dad29333/src/ui/view.d.ts#L62-L119) | `createAnimationClock` measures decorative time with a 500 ms default input pause. `runView` defaults to zero pause, exposes `animationMs`, handles invalidations, and schedules marquee wakes around one pending read. `tickMs` measures input inactivity. | Reuse the clock, reader and wake path. Preserve idle and marquee semantics. The clock alone schedules no playback. |
| [Public exports](https://github.com/lowtolerance/TAF/blob/61344a5e82651ad50b6f84416926c0b7dad29333/src/index.js) · [layout](https://github.com/lowtolerance/TAF/blob/61344a5e82651ad50b6f84416926c0b7dad29333/src/ui/layout.js#L124-L153) · [drawing](https://github.com/lowtolerance/TAF/blob/61344a5e82651ad50b6f84416926c0b7dad29333/src/ui/draw.js#L106-L225) | `Panel` aliases `box`. Layout clips descendants. Siblings paint in order. A `surface` copies printable single-cell glyphs including blanks. `createRegions` retains disjoint rectangles and rejects overlap. | Keep these contracts. Add a panel-local layer operation for overlapping motion, damage tracking and masks. |
| [Screen](https://github.com/lowtolerance/TAF/blob/61344a5e82651ad50b6f84416926c0b7dad29333/src/term/screen.js#L132-L211) · [session](https://github.com/lowtolerance/TAF/blob/61344a5e82651ad50b6f84416926c0b7dad29333/src/session/index.js#L248-L292) · [preview](https://github.com/lowtolerance/TAF/blob/61344a5e82651ad50b6f84416926c0b7dad29333/src/dev/web/responsive.js#L29-L58) | Byte sessions diff cells against the front buffer. Cell sessions send detached full snapshots. Blocked writes defer the latest state until drain. Browser preview coalesces paints and compares rows. | Preserve the single flush path. Browser paint cadence and session animation time serve different purposes. Dirty regions alone cannot limit snapshot bandwidth. |
| [App ownership](https://github.com/lowtolerance/TAF/blob/61344a5e82651ad50b6f84416926c0b7dad29333/src/runtime/index.js#L12-L64) · [generation leases](https://github.com/lowtolerance/TAF/blob/61344a5e82651ad50b6f84416926c0b7dad29333/src/runtime/migration.js#L68-L152) | `ui.push` suspends the parent. Abort scopes and generation leases govern lifetime. A failed restore keeps the caller on the old generation. | Attach tracks to the active owner and extend its cleanup path. A pushed child owns the session exclusively. |
| [Horizon](https://github.com/lowtolerance/TAF/blob/61344a5e82651ad50b6f84416926c0b7dad29333/examples/horizon/app.js#L93-L119) · [Tinycode](https://github.com/lowtolerance/TAF/blob/61344a5e82651ad50b6f84416926c0b7dad29333/examples/tinycode/player.js) · [Taillight PR #7](https://github.com/lowtolerance/TAF/blob/1fde13a203ef63fb487781c90aaec24cb6113d5b/examples/taillight/taillight.js#L392-L438) | Horizon advances after a 160 ms idle timeout. Tinycode skips late ticks and samples an eight-second loop at 20 or 5 fps. Taillight separates scenery deadlines from playback position and input. | Use these timing patterns as reference cases. Keep the examples optional, including the unmerged Taillight PR. |
| [ANSI art](https://github.com/lowtolerance/TAF/blob/61344a5e82651ad50b6f84416926c0b7dad29333/src/term/ansi.js#L76-L95) | SAUCE metadata, CP437 decoding and `renderArtText` can render an art prefix to a canvas. | Reuse decoded cells. Timed playback needs an explicit time source, bounded assets and a supported control subset. |

The reviewed public API lacks a common track model, timeline player, transition lifecycle and per-session motion budget. The following design is proposed for review.

#### 1.3 scheduling and presentation

1. **One scheduler per active session.** Share one injectable monotonic clock and at most one armed animation wake across panels, marquees, sprites and effects. Choose the earliest eligible deadline. Keep the pending key read and its idle timeout intact. With no runnable motion, disarm the animation wake. Manual hosts can use the proposed `nextUpdateIn()` and `sample(now)` on the same player inside their existing loop. Sampling paints to an owned target and leaves the flush to the host.
2. **Input wins ties.** Dispatch ready events in order, reconcile the live tree and focus after each event, then sample due tracks at one timestamp. Preserve `createDispatchBudget` and explicit frame coalescing. Respect input quiet periods for decorative tracks. Keep real data refresh, expiry and game simulation on their own deadlines.
3. **Sample elapsed time.** Compute progress from an anchored start, duration, rate and accumulated pauses. Skip missed visual samples and render the current phase once. Slower output must preserve the duration and final state. Avoid per-widget intervals, synthetic keys and catch-up redraws.
4. **Present once.** Resolve layout and clipping, composite damaged cells, set one cursor, then request at most one flush for that presentation. Let the host arbitrate budgets before advancing the front buffer. `flush()` returns void today. Keep pressure and byte accounting inside the host, with optional read-only scheduling hints for custom hosts. Preserve control ordering, blocked-write timeout and latest-state delivery on drain.

#### 1.3 timelines and transitions

A **timeline** places tracks and markers on a shared time axis. A **transition** presents a change of state, such as replacing a panel or entering a scene. It can run on its own or occupy a track alongside sprite, text and style changes. Both use the same player.

| Contract | Proposed behavior |
|---|---|
| Tracks | Support timestamped keyframes, delay, duration, easing, offsets, bounded repeats and explicit decorative loops. Interpolate numeric values and RGB, then quantize positions to whole cells and colors to the active palette. Step glyphs, attributes and sprite indices. Support a trusted procedural sampler receiving time, bounds and a deterministic seed. |
| Composition in time | Allow sequential, parallel and overlapping tracks, absolute offsets and named markers in 1.3. A sequence starts the next track at the previous end. A parallel group ends at the longest child. Reject ambiguous simultaneous writes to the same target property, invalid times and unbounded loops inside a finite sequence. A zero-duration track resolves immediately. |
| Playback | The handle supports `pause()`, `resume()`, `seek(ms)`, `reverse()`, `setRate(rate)`, `finish()` and `cancel()` after `play()`. Preserve position across rate changes. Seeking samples the requested position without replaying cues. Reverse playback changes visual direction only. Settle a handle once as finished or cancelled. Finishing snaps to the directional endpoint. Cancellation releases effects and reveals current application state. |
| Markers | Dispatch forward crossings in time order, then declaration order, once per marker per iteration. Use the interval `(previous, current]` and a separate start event. Do not replay skipped cues after a seek, reversal, early finish or motion preference change. Bound late cue work and report skipped cues. No required action, transaction, gameplay deadline or navigation may depend on seeing a frame or receiving a marker. |
| Transitions | Start with cut, slide and wipe for entry, exit, replacement and scene navigation. Commit the destination state, focus and semantic tree once when navigation succeeds. Retain at most one inert outgoing image per transitioning panel. Keep the focused control visible, snapping the transition to its endpoint when needed. Transform pointer coordinates to match the incoming view’s visible cells. Block hits on outgoing or covered controls. The live destination receives keyboard input immediately. |
| Interruption | A new destination supersedes the old transition. Sample the current composite as a single outgoing image if within budget, cancel the old handle and release its resources. An explicit skip finishes the effect. Back navigation is a fresh application action. Reversing a visual track never undoes application state. On incompatible resize, discard stale images and paint the current destination. |

**One model for JSX and imperative code.** Both entry points accept the same typed timeline description, stable panel-local ID and target IDs. The names below illustrate the proposed public contract. Expose a scoped controller through the view context and an equivalent binding for manual hosts. Make registration additive for existing hosts. A render describes intent without starting timers. Reconcile by owner, ID and revision so an unrelated redraw preserves phase. A revision change restarts playback. Removing the owner cancels its tracks. An imperative host can register an equivalent clipped drawing target without JSX.

```jsx
// Illustrative 1.3 API. Use either entry point for this timeline.
const arrival = {
  id: "friends-arrival",
  tracks: [
    { target: "friends", transition: "wipe", atMs: 0, durationMs: 240 },
    { target: "online", property: "x", from: -4, to: 0,
      easing: "easeOut", atMs: 120, durationMs: 160 }
  ],
  markers: [{ name: "revealed", atMs: 280 }]
}

const panel = (
  <Timeline spec={arrival} revision={opening}>
    <Panel id="friends"><text id="online">Online</text></Panel>
  </Timeline>
)

// Equivalent imperative call from an event handler with registered targets.
const playback = motion.play(arrival, { revision: opening })
```

In this example the label begins halfway through the wipe. At 240 ms the wipe has ended and the label has 40 ms left. A caller who misses the entire interval sees the final panel on the next writable presentation. An ordinary list refresh preserves the current phase.

`runView` awaits event handlers. Have `motion.play()` return a playback handle synchronously and deliver completion after dispatch. Awaiting a completion that needs the same loop to advance would deadlock. Queue completion-driven changes for the next safe turn, discard callbacks for disposed owners and isolate failed samplers to their own track. Keep the existing synchronous JSX component model and stateless `draw()` available.

#### Composition, ownership and fallback

- **Panel composition.** Layout reserves a stable slot. Sample visual offsets relative to it and intersect each layer with every ancestor clip. Paint back to front in stable layer and declaration order. Treat blanks as opaque by default, with explicit masks for transparency. Invalidate the union of old and new bounds and redraw exposed content. Preserve the single-cell surface contract. Apply W2 grapheme rules to text and repair wide-cell edges without leaking into neighboring panels.
- **Suspension.** Pause decorative time and remove wakes for hidden, fully clipped or suspended owners. Rebase on return. Refresh live data before painting. A pushed child or raw/binary transfer keeps exclusive ownership throughout. Suspend the parent before handoff, release its reader as required, then remeasure and invalidate on return. Simultaneously visible panels share the active view's reader.
- **Disposal.** Bind handles, deadlines, listeners, buffers and callbacks to session, app generation and panel. Abort idempotently on unmount, exit, failure, disconnection or successful replacement. Preserve the existing owner during drain or failed migration. Stage new tracks until restore succeeds. Checkpoint only validated, bounded logical values such as a timeline ID and position. Rebuild from current state after rollback. Never serialize timers, closures or screen contents.
- **Capability policy.** Combine host limits, supported client behavior and the caller's motion preference. Apply the most restrictive result immediately. Preserve CP437, 16-color mapping and last-cell avoidance on classic terminals. Permit richer color and cadence where verified. A terminal name alone says little about available bandwidth. Use a conservative profile when unknown.
- **Access.** Reduced motion defaults to cuts and stills. Plain or motion-off output emits no decorative frames, automatic scrolling or flashing. Provide a readable alternative for overflowing text and a semantic equivalent for important cues. Announce state changes once. Never retain sensitive outgoing content across a permission change, login boundary or reconnect. Cut immediately when retaining an image is unsafe.

#### Performance budgets and acceptance tests

Use the following **provisional test profiles** to measure the design before settling defaults. They apply to optional animation work per session. Required input feedback, application changes and recovery redraws retain priority and are measured separately.

| Resource | Proposed 1.3 qualification target |
|---|---|
| Cadence and bandwidth | Cap a constrained byte link at 5 fps and 8 KiB/s, a capable byte link at 20 fps and 64 KiB/s, and a virtual client at 20 fps and 40,000 snapshot cells/s. Enforce both limits per profile. Charge full snapshots by area. Count actual encoded bytes for byte output. Allow one second of burst credit. A host may lower these limits. |
| CPU and fairness | Retain the 16-event or 8 ms cooperative dispatch defaults. Start with a 2 ms soft budget for optional sampling and composition per active session turn at 80×25. Check between tracks, rotate deferred work and yield to other sessions. Report individual overruns. Trusted synchronous callbacks cannot be preempted. |
| State and queues | Start with 64 active tracks and a total of `2 × cols × rows` extra compositor cells per session, and at most 16 cue deliveries per turn. Reject excess registrations before allocation, cut transitions when snapshots cannot fit and count dropped cues. Retain only the latest dirty state under backpressure. No frame queue or deferred cue backlog. |
| Overload and recovery | Slow decorative updates first, then simplify effects and finally show the stable view. Budget before committing a diff, using a safe estimate or staged encoding. Never truncate ANSI or discard a diff after advancing the front buffer. Suspend optional sampling on blocked output. Resample current state on drain and recover gradually when headroom returns. |

**1.3 acceptance fixtures for W6**

- **Timing.** With an injected clock, compare JSX and imperative cells at 0, 120, 240 and 280 ms in the example. Test a direct jump to 350 ms, zero duration, pause/resume, reverse, repeated seek, loop boundaries and cancellation. Verify endpoints, marker order, bounded late work and exactly one settlement. Repeat the [Tinycode eight-second loop](https://github.com/lowtolerance/TAF/blob/61344a5e82651ad50b6f84416926c0b7dad29333/test/tinycode-player.test.js#L58-L184) at both rates.
- **Navigation.** Interrupt A → B → C with Escape, queued typing and a resize. Verify no handler waits on the frame loop, no stale callbacks, a single focus owner and cursor, correct pointer targeting and unchanged idle timeout. Exercise nested siblings, a moving sprite over text, exposed cells, wide glyphs, CP437 and a modal. Repeat in plain and reduced-motion modes.
- **Isolation.** Extend [responsiveness](https://github.com/lowtolerance/TAF/blob/61344a5e82651ad50b6f84416926c0b7dad29333/test/ui/responsive.test.js), [session](https://github.com/lowtolerance/TAF/blob/61344a5e82651ad50b6f84416926c0b7dad29333/test/host/session.test.js) and [preview](https://github.com/lowtolerance/TAF/blob/61344a5e82651ad50b6f84416926c0b7dad29333/test/dev/responsive.test.js) fixtures. Block one caller while another types, then drain or disconnect. Test transfer, child return, failed and successful migration, rollback and 1,000 mount/cancel cycles. Require zero lost, duplicated or reordered keys during ordinary dispatch, zero transfer contamination, no stale writes and no residual handles, timers or listeners after disposal.
- **Measurement.** Compare the pinned 1.2 candidate and 1.3 with motion off and on. Match hardware, dimensions and caller counts. Run [the preview latency workload](https://github.com/lowtolerance/TAF/blob/61344a5e82651ad50b6f84416926c0b7dad29333/scripts/latency.py) with 100 sequential and 128 burst inputs. Record host input-to-writable-flush separately from browser-observed latency. Collect extra raw samples for p99, CPU, memory, bytes or cells per second, dropped frames and drain time. Investigate repeated p95 regressions over 10% per §6. Reject input errors, unbounded growth or isolation failures regardless of averages. Include a packed strict TypeScript consumer and real clients from the 1.3 matrix.

#### 1.4 choreography and tools

- Compose reusable nested timelines with relative offsets, stagger, labels and synchronized groups. Add transitions such as a seeded dissolve, reusable animated controls, particles and procedural effects. Provide inspector controls for play, pause, scrub and step, with track costs and skipped-frame counts. Keep the 1.3 player and simple API compatible.
- Accept versioned, data-only sprite sheets, frame durations and a documented timed ANSI subset through W8. Bound source bytes, decoded cells, frame count, nesting depth, duration, plots and particles. Validate before allocation, reject unsupported controls and cycles, and render through the cell compositor. Never stream raw art controls or execute source from an asset. Allow host-approved procedural code separately.
- Let W9a audio adapters consume optional, timestamped cues on the shared timeline. Cancel stale cues on interruption or seek. Muting, missing audio, delayed playback and backend loss leave the visual timeline and game clock independent. Record observed drift per supported adapter.
- **W10 proof.** Run a Nightline-style friends panel beside a live editor and a DCC-style scene with layered sprites, an interrupted transition and optional sound. Compare deterministic snapshots at matching logical times and semantic output across rates. Soak with repeated resize, cue loss, stalled output and package rollback. Verify bounded resources under the same budgets, reject malformed assets without partial activation and show that removing the toolkit leaves the 1.3 fixtures usable.

## 6. Release gates

These are proposed go/no-go criteria, not measurements claimed by this audit.

### 1.2
- [ ] All four current Ubuntu CI jobs and required Windows jobs pass; modern Node activates all SQLite checks. Propose Ubuntu and Windows on 22.5, 22.x, 24.x, 26.x; macOS 24.x/26.x supplementary until proven.
- [ ] Review actual 12-hour run output and sample log; bounded memory, no unexplained failures, no wrong/missing input acknowledgement, no duplicate transactions, no fenced ownership silently bypassed. Investigate trends and rerun faults if necessary.
- [ ] Verify three pinned artifacts and SHA256SUMS; immutable versions and clean offline installation; correct CLI/version, cross-consumer constraints and no stable release changes.
- [ ] Exercise one connected caller through live migration/rollback, slow drain, nested modal, raw/binary transfer, disconnection, durable storage recovery, and interrupted COMMIT; document exact tested capacity and limitations. Do not extrapolate loopback to real concurrency.
- [ ] Explicit operator approval for promotion after independent staging; no production use of test credentials.

### 1.3
- [ ] Verify W1 integration against the approved 1.2 revision. Exercise animation during child entry, migration, rollback and disconnect. No stale frames, leaked subscriptions or second reader.
- [ ] Every 1.1/1.2 stable documented consumer fixture builds and runs unmodified against new candidate. Add deliberate tests for legacy adapters, no pointer on old client, no semantic provider on imperative app, existing password and settings absent.
- [ ] Real OpenSSH, SyncTERM (record version/configuration and actual capability result), a local terminal and web/cell preview, on Windows and Unix where applicable. Test mixed/fragmented pointer/paste/key input, resize and 128-key burst; no loss/duplication/ordering regressions or stuck terminal modes.
- [ ] Screen reader review: navigation, menu, form validation, dialogs, reader text and one app scenario; focus announces once, no visual-only action, no secrets, reduced motion works. Plain mode with manual application fallback clearly labeled; do not claim universal accessibility.
- [ ] International text fixture corpus; no partial grapheme display/edit/delete, no overflow into adjacent cell, deterministic CP437 fallback.
- [ ] Host-scoped principal, grants and storage adapter adversarial fixture; cross-user/namespace isolation, rollback preserves writes, untrusted strings and markup cannot trigger terminal control, old grants and pending reviews revoked on generation change.
- [ ] Headless and strict TypeScript external application example consumes published public APIs only; same fixture runs in byte and cell sessions.
- [ ] Compare latency, allocation, and resource cleanup on identical hardware with 1.2 pinned baseline. Proposed investigation threshold >10% repeated p95 regression in matched workload; reject input loss or monotonic resource leaks regardless of latency. Record raw samples, p50/p95/p99, dimensions, simultaneous callers and terminal renderer vs host timing. No absolute SLA without measured baseline.
- [ ] **Cross-app interaction.** Pass all four [W6 scenarios](#cross-app-interaction) with and without animated presentation. Record delivery, overflow, duplicate rejection and cleanup results.
- [ ] **Audio contract.** Verify an install without audio, unchanged legacy clients, capability negotiation, preferences, silent fallback, isolation, bounded playback and cleanup with a test adapter. Before enabling a browser preview, verify consent, autoplay denial, backend loss, input latency and reconnect behavior. Defer the adapter if these checks fail.
- [ ] **Animation.** Pass the [W6 timing, navigation, isolation and performance fixtures](#performance-budgets-and-acceptance-tests) through both public APIs. Include real terminals, browser preview and headless snapshots. Verify useful static output and uninterrupted input during a transition.
- [ ] Document all public contracts, feature flags, compatibility matrix (including audio and animation), manifest schema, host responsibilities and trust model.

### 1.4

See the [W10 evidence and open gates](w10.md). A checked item has automated evidence for the stated framework behavior. Physical and downstream checks remain open.

- [ ] Pass A7 proof, revocation and password compatibility tests. Verify browser consent and local native audio on supported Windows and Unix platforms. Ensure remote callers cannot activate host speakers.
- [x] Install kit and external application from offline archive via local trusted staging; uninstall/reinstall/upgrade/rollback preserve app/user settings.
- [x] Menu bar, tree, split pane and document viewer pass keyboard, pointer, no-mouse, CP437 and semantic scenarios. Reader handles a proposed 100k-line fixture with viewport-bounded rendering; record memory/time, search and logical bookmark restoration. Unsafe links/markup refused.
- [x] App manifest invalid versions, missing capabilities, dependency conflicts, stale grants, tampered archive/path traversal and partial install rejected safely; no claim of hostile-code containment.
- [x] Locale pack and expanded pseudolocale pass built-in controls; date/time formatting and fallback verified.
- [ ] Nightline: read help/message/bulletin, settings, reconnect, legacy expert mode and host permissions remain intact. DCC: independently verify accessible gameplay scenario with the user, including map traversal, encounters, inventory, notifications and timed-action fairness; reject unsupported interactions from accessibility claim. Lookout and Taillight remain examples, not required runtime dependencies.
- [ ] Audio expansion: optional engine/archive installs cleanly and can be removed with apps reverting to silent mode; validate supported tracker formats and license/provenance of assets, capped mixing and decoding, independent flow control, enhanced protocol authentication and negotiation, stale/duplicate playback events, disconnect and deployment rollback. Test dynamic music/sound effects alongside gameplay and verify equivalent text without audio; unsupported clients receive no new control/audio bytes.
- [x] **Animation toolkit.** Pass the [W10 choreography scenarios](#14-choreography-and-tools) with optional audio enabled and absent. Verify deterministic seeking, interruption, asset limits and unchanged 1.3 behavior after removing the toolkit.
- [ ] **Responsive geometry.** Repeat the [W9c workload](responsive-qualification.md) on dedicated hardware. Report writable and blocked latency tails, queue depth, memory trend and teardown. Compare a resize burst with and without motion and sound. Require no lost or reordered edits, stale hits, leaked subscriptions or duplicated voices.
- [ ] **Responsive clients.** At 40×14, 80×25, 132×43, 160×50 and 240×80 verify deterministic frames, pane-only resizing, keyboard focus, caret, logical selection and anchor, hit testing, modal isolation and semantic equivalence. Include Windows and Linux, real SSH and Telnet clients, physical keyboard and touch, CP437, UTF-8, plain, reduced motion and web. Record unsupported sizes on actual hardware.
- [ ] Independent external app created from documentation without importing internals; verified archive provenance, public API and package guide, support boundaries recorded.

## 7. DCC accessibility feasibility

DCC is not a pure JSX app. Its render.js draws the map via individual custom screen cells, then combines TAF layout for instruments and sidebars; drawGame receives world/player state and a motion option. A framework-level screen reader mode alone won't explain surrounding terrain, exits, enemies, combat effects or boss timing. This is why an imperative semantic provider is required.

DCC should publish a compact world snapshot: location, health and conditions, reachable directions/targets/distances, obstacles, inventory/available actions, encounter objectives and remaining time, then incremental announcements rather than repeatedly dumping the world. The same game action path must serve accessible prompts and normal keys; optional soundtrack and sound effects can reflect encounters but never substitute for the semantic text or affect game timing; timing and fairness must be validated with real users. Avoid disclosing information not visible to sighted players. Nightline already has expert-mode preferences; map it separately from accessibility, which has stronger interaction/semantic requirements.

## 8. Audit evidence and limitations

Source links are pinned to reviewed revisions where possible:
- [TAF main 1.1 baseline](https://github.com/lowtolerance/TAF/tree/1d3bb92c93a3b118dc131beb61c8c4d52d3b84f9)
- [TAF RC1 PR #6](https://github.com/lowtolerance/TAF/pull/6), [verification](https://github.com/lowtolerance/TAF/actions/runs/51222397143), [tree](https://github.com/lowtolerance/TAF/tree/2d869383aaffdffa144e837db498645d1f4ef1f3)
- [TAF #7 Taillight](https://github.com/lowtolerance/TAF/pull/7), [TAF #8 Lookout](https://github.com/lowtolerance/TAF/pull/8), [Lookout docs](https://github.com/lowtolerance/TAF/blob/fea8aef3ee53dd5a26bc54baf992b20afdf7dfe4/docs/lookout.md)
- [Stable API/release policy](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/docs/release.md), [live runtime](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/docs/live.md), [development](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/docs/development.md), [widgets](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/docs/widgets.md)
- [Input API](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/src/ui/view.d.ts), [input parser](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/src/term/input.js), [caps](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/src/term/caps.js), [width](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/src/term/width.js)
- [UI types](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/src/ui/node.d.ts), [layout](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/src/ui/layout.js), [theme](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/src/ui/theme.js), [view routing](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/src/ui/view.js)
- [Preview client](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/src/dev/web/client.js), [SQLite app](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/src/sqlite/app.js), [SSH adapter](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/src/transport/ssh.js)
- [Runtime declarations](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/src/runtime/index.d.ts), [session declarations](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/src/session/index.d.ts), [MemoryTransport](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/src/transport/memory.js), [CI workflow](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/.github/workflows/verify.yml), [package](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/package.json), [responsiveness fixture](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/test/ui/responsive.test.js)
- [DCC PR #19](https://github.com/lowtolerance/Dungeon-Caller-Crawl/pull/19), [DCC rendering](https://github.com/lowtolerance/Dungeon-Caller-Crawl/blob/e03d9a4de897f8102cf7d32f664591879f899015/src/games/dcc/render.js)
- [Nightline PR #36](https://github.com/lowtolerance/Nightline/pull/36), [RC1 audit/measurements](https://github.com/lowtolerance/Nightline/blob/1fd4b1dd3ae6849808ca5fea21f6b3d70034f1ff/docs/taf/rc1.md), [Nightline roadmap](https://github.com/lowtolerance/Nightline/blob/1fd4b1dd3ae6849808ca5fea21f6b3d70034f1ff/ROADMAP.md)

Original audit method: GitHub read-only PR metadata, complete RC1 tree inventory, targeted source/declaration/docs/test reading, PR changed-file inventories, workflow job results, downstream PR metadata and selected files. Prior roadmap context recovered through prior discussion. The [animation follow-up](#first-class-animation) compared repository trees and reviewed sources, declarations, examples and tests. Only the roadmap and draft PR description were revised. No runtime changes, release actions, deployment, benchmarks or fresh test runs were part of this review. This is an architectural planning audit, not a comprehensive security or release certification. Actual client mouse support, screen-reader suitability, public-key provider integration and new API compatibility require implementation and test evidence.
