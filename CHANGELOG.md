# TAF changelog

## 1.7 experimental (unreleased)

- [RBI sessions](docs/rbi.md) let a client such as Relay draw a whole application from instructions. Hosts opt in with `rbi:true`. TAF Office uses it under `--detect`, and line charts draw as real lines.

- [R5 integration](docs/integration-r5.md) adds offline terminal starters, standalone builds and four runtime profiles. Combine the supplied app presets in one package and check its exact contents before use. Run `npm run check:r5` for the packed app matrix, rollback rehearsal and bundle limits.

- [R4 integration](docs/integration-r4.md) adds synchronized tier comparisons to Scene Workshop, Star Ferry and Night Watch. Optional voxel rendering and Craft bring terrain reuse, live overlays and checked inventory saves. Run `npm run check:r4` and `npm run bench:r4`.

- [R3 integration](docs/integration-r3.md) adds per-session frame pacing, optional IDX1 negotiation and native palette frames, early SSH TCP_NODELAY and safe reuse of public multiplayer changes. Run `npm run check:r3` and `npm run bench:r3`.

- [R2 integration](docs/integration-r2.md) adds native ANSI and indexed artwork to earlier demos, shared bitmap sampling, classic interface palettes and a 28-example display matrix. A blocked resize now waits for the new grid before displaying another frame.

- [R1 integration](docs/integration-r1.md) restores live graphics fallback, native ANSI 16 sampling, rendering and scheduling optimizations, plain Horizon navigation and offline web startup. Adds `presentationTiers`, `assertProgressiveApp` and `npm run check:r1`.

- Wave 9 adds an optional [2D renderer](docs/2d.md), [platformer controller](docs/platformer.md), [level solver](docs/levels.md) and the Lantern Run sample in Studio. TAF Audio can [compile XM arrangements](packages/audio/README.md) from note text.

- Wave 8 adds opt-in `playbackSession`, a sliding eight-way `touchPad`, keyboard legends, metadata and local styles to [standalone exports](docs/web.md#mobile-games-and-page-styling).
- Scale web Bitmaps to measured pixels on resize and orientation changes. Preserve terminal half blocks and overlaid text.
- Import [2D or 3D physics](docs/physics.md) independently. Single-solver projects can also use the mixed entry in an exported page.

- Show [`Bitmap`](docs/bitmap.md#in-an-exported-page) images as real pixels in exported web pages, at any size and under later text. Apps need no change. Read the cell size from `ui.capabilities.cellPixels`.

## 1.6.0-dev.1 (unreleased)

- Integrate Office and nested links with creative input, scheduled audio, Stepdeck and Studio supervision. Carry forward 1.5 manifest support. Pair Kit guide 0.2.3 with this core.

- Draw RGB565 images in any view with [`Bitmap`](docs/bitmap.md). Every caller gets half blocks. A host can pass `bitmap: bitmapSurface(caps, 'auto')` to a session so a full-screen image reaches that caller as Kitty or Sixel pixels. Overlays and dialogs return to text. Try `npm run bitmap`.
- Give Sixel a palette chosen for each image, up to 256 colors, and scale small images to fill the same cells as Kitty. Set `sixelColors` for a terminal with fewer registers.
- Export an app as one self-contained web page with [`taf build --web`](docs/web.md). The page runs the app without a server and includes keys, touch, pointer, reading text, saved settings and optional sound. Use `mount` from `@lowtolerance/taf/web` to place an app in a page of your own.
- Retry phone audio unlock on finger release. Respect Silent mode by default. Preserve relative cue timing with a fixed main-thread render lead.
- Set the columns an exported page keeps on a phone with `taf build --web --min-cols 56`.

## 1.5.0-rc.1 (unreleased)

- Combine the 1.3 and 1.4 candidates with 1.5. Keep the stable branch and previous application targets unchanged. See [migration and rollback](docs/release.md).
- Carry forward localized Kit hints, both JSX transforms, portable client checks and interrupted package rollback. Pair core and Kit 1.5.0-rc.1 with guide 0.2.2 and optional Audio 0.3.0-rc.1.
- Validate, qualify and review packages with explicit `--target 1.5.0`. Recognize 1.5-only projects in Studio while retaining existing targets.
- Include signed application review, per-caller admission, routes, read-only document handoffs, composited layers, opt-in bitmaps and TAF Studio. Preserve the blank-cell blend and translated line-break corrections.

- Try [Set List and the developer SDK](docs/sdk.md) with JSX/TSX scaffolding, strict builds, terminal profiles, structured errors, replayable input, frame capture and verified local bundles.
- Discover explicitly typed public APIs with `taf api --json`. Use the opt-in `/dev` and `/testing` exports from Node. Keep earlier runtime and package target defaults.
- See the [audit and release plan](docs/roadmap-1.5.md) for the 1.4 snapshot and remaining qualification.

## 1.4.0-dev.8 (unreleased)

- Add [responsive JSX](docs/responsive.md) with container measurements, configurable size queries, adaptive stacks, flow wrapping, constrained allocation and grapheme-aware text.
- Inspect active breakpoints, allocated regions and overflow at sizes up to 240×80 in the developer preview. Try `npm run workspace:web -- --size 40x14`.
- Resize Liner Notes, Catalog and Workbench. Exercise keyboard, drag, semantic output, W9b playback and session cleanup with the [responsive qualification workload](docs/responsive-qualification.md).

## 1.4.0-dev.7 (unreleased)

- Compose JSX animations with nested groups, offsets, stagger, easing per keyframe, seeded dissolves, particles and timed sprites. [The animation guide](docs/animation.md) covers data validation, lifecycle, reduced motion and optional audio cues.
- Inspect anonymous timeline slots in the local JSX preview. Pause, step, scrub and check channel sampling costs, skipped frames and cue lag.
- Explore [Night Harbor](examples/harbor/app.jsx) with a keyboard or pointer. The sample runs in the browser, on classic terminals and as a plain transcript.

## 1.4.0-dev.6 (unreleased)

- Add [JSX audio components and hooks](docs/audio.md). Commit cues with a view, keep them through keyed reorders and stop them on replacement or disposal. Keep visual and keyboard controls usable without a player.
- Integrate the separate TAF audio engine from #44, #46 and #47. Play TAF-Tracker projects, MOD, S3M and XM with tracker position, bounded bank loading and offline WAV rendering.
- Run `npm run soundcheck:web` for opt-in browser playback or `npm run soundcheck` for a silent terminal. Only an explicit local request can start the CLI's speaker adapter. SSH and Telnet gain no audio protocol.

## 1.4.0-dev.5 (unreleased)

- Switch between English and Spanish in the catalog with **L**. The built-in Workbench and Reader follow the caller's language. [Localized JSX](docs/localization.md) exposes `LocaleProvider`, `useLocale` and `LocalizedText`.
- Check JSON packs with `taf locale check` and rehearse longer translations with [`taf locale pseudo`](docs/translation-tools.md). The generated Reader project includes both packs.
- Read [semantic snapshots](docs/semantics.md) with `onSemantics` and `createReader`. Use `taf dev --reader` for a local text pane and live announcements or `taf start --plain` for keyboard-only terminal text. The standard terminal renderer remains the default.

## 1.4.0-dev.4 (unreleased)

- Add opt-in [SSH public-key authentication](docs/ssh.md). Check an account's trusted public key on every request, verify signed proof with ssh2 and pass the authenticated principal only to the host. Existing password and keyboard-interactive callbacks remain available.
- Press P in the [JSX catalog](docs/catalog.md) for a plain layout. Hosts can remember that choice per account with a scoped settings handle.
- Run `npm run check:openssh` on Linux to exercise both terminal profiles with temporary keys and a pinned host.

## 1.4.0-dev.3 (unreleased)

- Review and stage [local packages](docs/packages.md) with SHA-256 checks, exact dependency pins, explicit grants, dry runs and rollback. The [operator CLI](docs/package-cli.md) keeps installation separate from host code loading.
- Browse and launch host-approved apps with the [JSX catalog](docs/catalog.md). Return to the selected app with Escape. The catalog rechecks caller access and installed releases at launch.
- Include descriptors for the JSX starter and kit guide. Use `taf check --target 1.4.0` for the preview. The default remains 1.3.0. Manifest validation now rejects duplicate JSON keys.

## 1.4.0-dev.2 (unreleased)

- Add [per-view JSX state, reducers, effects, refs, memoization and context](docs/components.md). Stable keys preserve component state during reorder. Manual controllers gain `dispose()`, `inspect()` and an invalidation callback.
- Add [focus scopes](docs/focus.md) with remembered child focus, optional arrow navigation and `autoFocus`.
- Inspect source locations, component nesting, hooks and focus with [the local inspector](docs/development.md#inspect-jsx-components). Try the updated counter starter and [Workbench](docs/workbench.md) on a terminal or in the browser.

## 1.4.0-dev.1 (unreleased)

- Bring the JSX starter, diagnostics, examples and opt-in preview audio from Track B into 1.4 alongside Office. The starter typechecks its components in separate files.
- Build with the separate TAF Kit package and try its field guide. Compose menus, lazy trees, split panes and document readers in JSX.
- Add `Text` and `Surface` aliases and [captured primary drag events](docs/views.md#drag-across-a-surface). Keyboard, click and wheel paths remain available.
- Let Office reuse unchanged JSX trees on coalesced intermediate frames during large pastes.

## Unreleased

- Try [TAF Office](examples/office/README.md) with `npm run office`. It edits Markdown, CSV, workbook, slide and SQLite files using only the public API.
- Report Shift with the arrow keys, Home and End from terminals, virtual hosts and the browser preview. Controls that ignore it behave as before.
- The browser preview draws eighth blocks (`▃`, `▍`) as solid shapes, so bar charts have no seams.
- Pass `stdioTransport({interrupt:false})` to receive Ctrl+C as a key in a local app. The default still closes the session.

## 1.3.1-dev.2 (unreleased)

- Build the JSX starter with `npm run build` and exercise the compiled counter with `npm test`. Keep the plain JavaScript default and existing manifest target.
- Explore a map in Survey or sequence a 16-step beat in Stepdeck. Both examples use the same [grid component](examples/components/cell-grid.jsx).
- Inspect bounded frame timings and app lifetimes with [view diagnostics](docs/development.md#inspect-frame-times-and-app-lifetimes).
- Opt into four local Web Audio effects in the development preview. Terminal hosts retain their existing audio policies.

## 1.3.0

- Enable mouse input per view while keeping keyboard controls available. See the [mouse setup guide](docs/widgets.md#enable-mouse-input).
- Use [surface onPointer](docs/views.md#pick-a-surface-cell) to read local and screen coordinates for a click or wheel step.
- Compose panels, animate transitions and grant applications access to presence, notifications, spectator views and an optional audio API. Playback requires a host backend.
- The browser preview draws quadrant (`▚`) and sextant (`🬗`) blocks as solid shapes, like half blocks, so fine cell graphics have no gaps.
- See [TAF-SCI](https://github.com/lowtolerance/TAF-SCI), an SCI0 adventure game interpreter, for a full application built on TAF. It is not part of this package.
- Preserve the 1.2 live runtime and the RC2 cursor fix. See the [upgrade and rollback guide](docs/release.md#upgrade-from-12).

## 1.3.0-rc.2

- Restore the cursor when closing a writable byte session that hid it. RC1 could leave a caller with an invisible cursor after leaving an SSH or Telnet app.
- Keep terminal controls out of active raw and binary transfers. Close a failed writer without retrying it. Verify cursor state after WebSocket, SSH and Telnet sessions.

## 1.3.0-rc.1

- Connect `runView(ui, render, {pointer:true})` widgets to the session input queue. Manual applications can use `ui.openPointer()`. Existing key readers keep their original return types.
- Add SGR and legacy terminal reporting, cell frame revisions and browser preview clicks and scrolling. Keep stale reports out of resized screens and nested dialogs.
- Suspend reporting around doors and binary transfers. Release tracking on exit and local Ctrl+C. Wait for SSH channel closure so OpenSSH receives the final reset and exit status.
- Try the Checklist, reader or counter starter. The manifest checker targets 1.3.0. Mouse input is included in the 1.3.0 release line.
- Limit each presence watcher to one callback at a time. A slow watcher catches up to the latest revision without delaying other callers.
- Accept a boolean mouse preference in TypeScript views, validate panel IDs before drawing and omit edit actions for read-only fields.
- Verify unchanged 1.1 and 1.2 consumers, byte and cell sessions, and concurrent editor input with the offline package.

## 1.3.0-alpha.1 (integration preview)

- Combine optional audio, composable panels, scoped presence, spectator views and interruptible motion with the 1.2 live runtime.
- Add grapheme editing, a reader starter, command menus and repeatable mixed caller checks.
- Preserve the 1.2 checkpoint contract and process exports. Use this private build for isolated testing.

## 1.2.0

- Hosts can stage validated JSON changes and publish them at a safe boundary. Existing sessions can finish on their current application generation or resume from an explicit checkpoint.
- Update Manager adds revision checks, review, discard and one-step rollback. Refresh the review after a failed action.
- The Node process API supervises trusted workers while the host retains the caller connection. Stateful services support verified checkpoints, single-writer handoff, health checks and recovery.
- Live updates remain disabled until a host integrates them. See the [upgrade guide](docs/release.md#upgrade-from-11) and [recovery requirements](docs/live.md).
- The runtime matches RC1. Verification now covers Windows and Linux on Node 22.5.0, 22.x, 24.x and 26.x.

## 1.2.0-rc.1

- Review text is copied once before validation. A failed application review now consumes its revision just like a failed service review. Refresh the review before retrying.

## 1.2.0-alpha.6 (development preview)

- Added read-only writer probes, automatic recovery after a failed probe, a durable commit hook and service health in Update Manager reviews. See [live update qualification](docs/live.md#release-qualification).

## 1.2.0-alpha.5 (development preview)

- Added stateful service review and single-writer handover with verified checkpoints, recovery and forward-preserving rollback. See [live updates](docs/live.md).

## 1.2.0-alpha.4 (development preview)

- Added supervised Node application processes with readiness checks, bounded IPC, graceful draining, recovery and rollback. See [live updates](docs/live.md).

## 1.2.0-alpha.3 (development preview)

- Added bounded JSON review, independent application activation and one-step rollback to the opt-in live runtime. See [live updates](docs/live.md).

## 1.1.0

- Bounded runView input bursts, added optional frame coalescing, retained screen regions, session diagnostics and a loopback browser benchmark.
- Added createAnimationClock and optional runView quietMs for decorative motion. Merged idle invalidation with marquee deadlines and batched preview input.
- Added bounded horizontal marquee scrolling for interactive text and selected list/table values, with clip and ellipsis overrides and timed redraw support for custom view loops.
- The browser preview repaints only changed rows and accounts for style, cursor, blink and size changes.

- Live views can request a redraw with `invalidate()` or set an idle interval with `tickMs`. See the [chat example](docs/widgets.md#redraw-when-data-changes).
- SyncTERM's ANSI sequences for Page Up, Page Down, End and Insert now produce the same events as their xterm equivalents.
- `makeCaps()` still defaults to `ansi`. Passing an unknown profile name now throws a `RangeError`. Use `capsForTerm()` to detect a profile from a terminal name.
- Fixed `charWidth('')` returning two. An empty continuation has zero width. Stray continuation cells are drawn as blanks so stale text disappears.

## 1.0.0

TAF's first stable release includes the [public 1.x API](docs/release.md#public-1x-api), TypeScript declarations, project templates, the live preview and [SQLite Browser](docs/sqlite.md). Applications can install the [GitHub release package](https://github.com/lowtolerance/TAF/releases/tag/v1.0.0) offline. There are no runtime dependencies.

Changes since the release candidate include the following.

- Fixed offscreen editing and copying of wide characters, including clipped edges and negative source rows.
- Added terminal F11 and F12 decoding to match the browser.
- Corrected strict TypeScript inference for WebSocket upgrade callbacks and memory transport modes.
- Added loopback client tests with SSH, WebSocket, Telnet and xterm.js. Package checks compile against the actual provider declarations.

## 1.0.0-rc.1

This candidate built on 0.5.0 and retained its application imports, widget names and CLI commands.

- Added TypeScript declarations for the session, application runtime, terminal utilities and all five transports. A standalone consumer compiles against the installed archive and runs an app using the typed host API.
- Fixed screen snapshots changing after a restore. Replacing either half of a wide character now clears the other half. A clipped half becomes a blank and zero-width text fields stay empty.
- Added regression tests for decoder boundaries, session lifetime, nested apps, transfer modes, backpressure and host adapters.
- Added `npm run verify` to run the test suite, check generated JSX, exercise the development server and validate a packed installation.

## 0.5.0

Added the [read-only SQLite Browser](docs/sqlite.md) with a sample music catalog, linked records, schema inspection, a SQL editor, query plans, charts and CSV export.

## 0.4.0

Added the `taf` CLI, project templates, a live browser preview, automatic reload and the Horizon example.

## 0.3.0

Added forms and validation, sortable tables, multiline editing, themes and Signal Logbook.

## 0.2.0

Added layout, keyboard focus, event dispatch and core widgets. Checklist demonstrates navigation and confirmation dialogs.

## 0.1 development series

Introduced the terminal renderer, incremental input, sessions, transports, nested applications, JSX views, Signal Atlas and TinyCode.
