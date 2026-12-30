# Build and test a TAF app

Use this guide to inspect an app, fix a problem and check that it still works on a traditional terminal. The examples use Set List from the [first app walkthrough](../README.md#build-your-first-app).

[Inspect Set List](#run-set-list) · [Keep state while editing](#state-preserving-preview) · [Trace input](#debug-a-session) · [Replay a test](#record-and-replay) · [Package for a host](#package-an-app-for-a-host)

## Run Set List

If you already created Set List, open a terminal in **`set-list`**. The examples work with either Chorus or Solo as the third cue. Keep Verse as the second cue because the starter tests check its name.

<details>
<summary>Create Set List from a fresh TAF checkout</summary>

Run these commands from the TAF repository. Choose an unused folder name. The first installation may need npm access for TypeScript.

```sh
npm ci --ignore-scripts
npm run create -- ../set-list --template tsx
cd ../set-list
```

Keep the framework archive in `vendor/` and the lockfile with your source. With a populated npm cache you can reinstall with `npm ci --offline --ignore-scripts`. See [other starter projects](development.md#start-a-project) for plain JavaScript and JSX options.

</details>

From **`set-list`**, start a local preview with the component inspector and reading view enabled.

```sh
npm run dev -- --size 40x14 --inspect --reader
```

Open the printed address and press **Enter**. Find `SetList` in the JSX inspector beside or below the preview. The inspector shows the component’s position and the current focus. Use **Shift+Esc** to reach the reading view and **Esc** to return.

![The browser shows Verse beside the JSX inspector, which lists SetList and the current layout.](readme/inspector.webp)

Choose a larger size. Verse should remain selected. Now save a change to `src/cues.ts`. An ordinary preview restarts at Intro. Stop the server with **Ctrl+C** before starting another preview.

### Compare a keyboard press with a click

Run both captures in **`set-list`**. The first simulates Enter on a classic terminal. The second clicks the same button in a browser session and resizes the screen.

```sh
npm run --silent capture -- --profile ansi --size 40x14 --key enter
npm run --silent capture -- --profile web --size 40x14 --click 18,8 --resize 80x25
```

Both should show **2 / 4 Verse**. At 40×14, cell (18,8) lands inside Next cue. Coordinates count from zero. The [starter tests](../src/dev/templates/tsx/check.mjs) find the button by its text so they can follow it when the layout changes. Run `npm test` to check both profiles and compare keyboard, click and tap results.

The ANSI capture works in a UTF-8 shell. Use `npm start -- --profile ansi` interactively only with a CP437-capable terminal. Otherwise, use `npm start` for the local default.

## State-preserving preview

In a generated TSX or JSX project, stop the ordinary preview and run

```sh
npm run dev:hot -- --size 40x14 --inspect --reader
```

Open two tabs. In the first, press Enter and then Tab. Leave the other at Intro. Change Verse to Bridge in `src/cues.ts` and save. The first tab should show **2 / 4  Bridge** with Quit focused. The second stays at Intro with Next cue focused. Try a number in the string array. The diagnostic below the canvas includes the file, line, column and TypeScript code. Ctrl+Shift+. toggles details. Advance the second tab while the error is visible, then fix the file. Both tabs should now show Bridge with their own focus. Restore Verse before running the starter tests.

The direct command is `taf dev --hot`. For a programmatic host, pass `{hot:true}` to `previewProject`. The server watches one default `src/app` entry on loopback with the generated NodeNext project layout, including relative modules under `src/`. Run `npm start` alongside it to check the same source in a terminal. Restart that terminal manually after edits. Use ordinary `npm run dev` for full restarts, custom layouts and galleries. Restart the server after changing dependencies, assets or the entry filename.

### Choose which state survives

The starters opt in at the outermost `runView` call. An existing app can pass the following option alongside its theme and input settings.

```ts
return runView(ui, render, {
  pointer: true,
  previewState: { id: 'set-list', version: 1 }
})
```

- Give each root view a stable id. Increment the positive integer version when the meaning or shape of saved data changes. A different id or version, omitted option or manual Restart starts fresh. The option has no effect outside hot preview.
- Keep compatible `useState` and `useReducer` slots in the same order. Matching follows the JSX path, component name and keys. Use stable keys in lists. A renamed component or changed path can start fresh. An incompatible hook signature on a matched component rejects the update. A matching signature cannot detect a change in meaning.
- Give controls stable ids or name fields within an identified form. Matching controls can restore focus, input and editor drafts, cursor and scrolling, checkbox state, selections and table sorting. New controlled props win. Undo history, refs, memo caches, effects, in-flight operations, animation time, granted audio and module globals start fresh. A preserved status means at least one item matched.
- Transfer uses a private, per-tab JSON snapshot in memory, capped at 64 KiB, 4,096 nodes and depth 32 including framework metadata. Keep data small and plain. Functions, undefined, cycles and class instances reject the transfer. A mounted password field disables saving that view for its lifetime. Avoid sensitive data in every view. Frames, the reader and application errors can still display app text.

### What happens on a save

The watcher coalesces edits. A project-local TypeScript worker checks the project and emits changed or affected modules in memory. The module count reports emit work. Each tab prepares a new worker using a complete generation of local modules, including deferred relative imports. Installed packages still resolve through Node. Preview builds never write to `dist/` or replace the build used by packaging.

The active app handles input during compilation. The server waits for a completed frame and an input read in the replacement, then checks the old state again before switching. Newer edits supersede older work. Input or resize during preparation cancels that attempt and retries. Nested view interactions, held pointer gestures and transitions can delay the switch. The server stops trying after 30 seconds per edit. Finish the interaction and save again.

A compile, import, first-render or restore failure leaves a running tab in place. A new tab can fall back to the most recent working build. With no working build, fix the error and save to retry. A crash after the switch is an ordinary runtime failure. Restart clears one caller's draft. After a successful switch the server rejects stale input, closes the old session and gives its worker up to 750 ms to exit before termination.

**Use trusted code and synthetic data.** The old and candidate workers can overlap briefly. Initialization and effects can run more than once, even for a discarded change. Use disposable services and idempotent setup with cleanup. The preview cannot undo external writes. Keep it away from production services and secrets. This workflow does not install an application update or provide process isolation.

### Measure repeated edits

In the framework checkout, run `npm run --silent bench:preview` for 100 saves or append `-- --edits 10` for a short run. It creates a disposable installed TSX project. Two loopback callers keep different sizes, cue selections and keyboard focus as the title changes. Each edit must emit just the affected module and update both callers once. The final check verifies that no worker message ports remain after closing the server.

Each JSON line reports elapsed milliseconds from the source write through both updated frame streams, before browser painting. A sample 120 ms later records whole-process resident memory, main-thread heap after collection and active message ports. The final line includes the median, p95, maximum and highest sampled RSS. The RSS includes TypeScript and the workers. Allocators can retain memory after shutdown. Use a matched Node version and workload, inspect the trend over time and check host resources separately before drawing conclusions about leaks.

## Debug a session

Use synthetic data in a trusted project. In Set List, run the following command.

```sh
npm run dev:hot -- --debug --reader --size 40x14
```

Press Enter. The cue changes to Verse. Press Ctrl+Shift+, to focus **Freeze**. Press Enter there to hold the diagnostics while the application and JSX inspector continue to run. Choose **Input routing** and follow the **SetList** link beside `activate button`. The outline shows the current visible bounds. The component reports `roomy = true` and `state[0] = 1`. Press Esc to return to the terminal. Resume to catch up. To see the compact layout and `roomy = false`, run `npm run --silent capture -- --size 20x8 --debug` in a second shell. Download JSON for the reviewed frame, even while frozen. A promoted worker starts fresh with its own generation and history.

For a terminal, run `npm start -- --debug` and quit normally. The terminal is restored before the final report goes to standard error. For automation, use a new trace file and capture the same inputs on demand.

```sh
npm run --silent capture -- --profile ansi --size 40x14 --key enter --key enter --record rehearsal.trace.json
npm run --silent capture -- --replay rehearsal.trace.json --debug --json
```

Replace Verse with Wrong in `src/cues.ts` and replay. The final screen would still say Chorus, but replay stops at Verse. Inspect `error.step`, `error.diff`, and `error.debug.events` for step 1. Find the button activation and the next frame. The state slot advanced to 1, which points to the cue data. Restore Verse and rerun. A successful report has `capture.debug.step === 2` and state slot 0 equals 2. Timing and heap samples never enter the trace or golden snapshot. Save the trace separately if someone needs to reproduce the interaction.

### Read a report

`--debug` includes the existing inspector. Pass `debug:true` to `previewProject`, `captureApp`, `recordApp` or `replayApp` from the same SDK. The [schema 1 declarations](../src/dev/debug.d.ts) describe the independent debug report. A capture failure after attachment carries `TAF_CAPTURE` and a failed replay carries `TAF_REPLAY`. Inspect the error's `debug` field when present. Startup validation, compilation, process termination and failures before attachment can have no report.

| Field | Interpretation |
| --- | --- |
| `generation`, `events` | Per caller, oldest first in JSON. The panel reverses this for review. Each event records sequence, relative milliseconds, current step and flush count. By default the latest 64 remain and `dropped` counts evictions. Steps in tests are settled input boundaries, starting at 0. The browser counts accepted input messages, which can contain several keys. Terminal runs use sequence numbers within step 0. |
| `components`, `focus`, `effects` | Last view, up to 32 entries in inspector order. Bounds enclose visible clipped widgets and their descendants. Hidden or text-only components may lack a rectangle. Focus uses a zero-based tab index or −1. Effects count hooks at the last draw. See setup and cleanup in events. Component slots and names help find the current owner and do not identify a keyed instance across renders. |
| `frame` | Elapsed view time through draw, excluding transport encoding and display. Uses a configurable 16.67 ms reference budget. This is independent of the negotiated frame rate. A raw screen flush has no view timing. Coalescing and yields are cumulative. The first frame and a resize count the full area. Later changes include glyphs and styles. |
| `transport` | Bytes or full snapshot cells submitted to the transport, average rates since attachment, queue depth and peak, blocked writes, deferred flushes and overflows. Browser acknowledgements normally apply backpressure on every frame. The blocked count reflects completed write calls, so the current browser write appears in the following report. Counts exclude HTTP overhead. A flush may produce no bytes. |
| `motion`, `subscriptions`, `depth` | Last draw's timeline activity and voice counts, observed subscription balance and nested app depth. Service events follow granted TAF interop and audio handles within the observed scope. Simultaneous grants to another recorder or to an ordinary app scope suppress ambiguous events. Use dedicated handles so unrelated activity outside the runtime cannot enter a report. External adapters may provide fewer events. These are observations, so check actual cleanup with `assertCleanCapture` and host probes. |
| `heapBytes` | V8 heap in this isolate. Concurrent captures in one isolate share this measurement. Compare repeated controlled runs, including `npm run bench:testing` and `npm run bench:testing -- --debug` in a checkout. |

### Select synthetic values

Without explicit selection, props and state are absent. A trusted app can add this option to `runView` for a specific fixture.

```js
debugValues: {SetList: {props: ['roomy'], state: [0]}}
```

Selection applies to all instances with that function name. Slot numbers include every hook in declaration order. Use only non-sensitive booleans and finite numbers. At most eight own data props and eight state or reducer slots per component are eligible. Strings, getters, objects and functions are excluded. Mounting a password field suppresses these selections for that view from then on. This cannot make a numeric secret safe, remove earlier captures or sanitize other application output.

The recorder keeps one previous cell grid for comparisons. It exports no screen contents, text input, event payloads, topics, paths or asset IDs. The ordinary preview, error messages, capture object and recorded interactions can contain private data. Review them separately. Keep diagnostics off in production. Workers run trusted code with developer privileges. Browser debugging binds only to loopback.

### Attach a host recorder

For a custom development host, attach once to a fresh `TerminalSession` before `runApp`. The host owns the session. Closing the recorder detaches instrumentation and preserves a final report. It does not close the session. Log static uppercase codes and optional finite measurements only. Use `step(n)` and `settle()` around input in a custom driver.

```js
import {debugSession, formatDebug} from '@lowtolerance/taf/dev'
import {runApp} from '@lowtolerance/taf/runtime'

const debug = debugSession(session, {generation: 1, capacity: 64, budgetMs: 20})
try {
  debug.log('info', 'PREVIEW_READY')
  await runApp(session, app, {audio, interop})
} finally {
  session.close()
  debug.close()
  console.error(formatDebug(debug.snapshot()))
}
```

## Inspect, break and repair

Run `npm run --silent api -- --json`. Search api.modules for the package specifier and read its package-relative declaration for signatures. The index lists explicit typed exports, intrinsic JSX aliases with prop type names, profiles and examples. Use `npm run --silent api -- --component Button --json` to inspect resolved properties. See [focused lookups and qualification](agents.md) for signatures, schemas, repair hints and a complete rehearsal. CI checks the generated catalogs against the declarations.

In Set List, temporarily change the first string in the typed array in `src/cues.ts` to the number 5. Run `npm run --silent build -- --json`. Expect exit code 1, `error.code` equal to `TAF_COMPILE` and a TS2322 diagnostic in the file. Restore the string and rerun the same command. The CLI leaves prior output alone on compiler failure. Packaging always recompiles so a broken build cannot silently reuse those files.

| Project-local command | Behavior |
| --- | --- |
| `taf run [entry]` or `taf start [entry]` | Run an exported application on stdio. Use `--profile ansi` for CP437/16 colors, `modern` for UTF-8/truecolor or omit for local defaults. Try `--plain` for described views. |
| `taf dev [entry]` | One active browser worker per caller. Add `--hot` for [checked replacement](#state-preserving-preview). Existing size, watcher, inspection, reader, audio and locale options apply. Use the project's installed CLI so the app and host share a framework instance. |
| `taf capture [entry]` | Source or compiled entry. Choose web cells (default), modern or ansi. Replay ordered, repeatable `--key`, `--text`, `--click COL,ROW`, web `--tap COL,ROW`, `--resize COLSxROWS` and `--advance MS` or `--advance frame`. Use `--plain` with byte profiles. Add `--inspect` for the same bounded JSX report as the browser. |
| `taf build` | One emitting NodeNext ESM project. Export a default app function from src/app, set rootDir to src and outDir to dist. Keep one source extension per stem. Exclude declarations, maps, incremental output and project references. |
| `taf test` | Build first, then run src/check.mjs and files ending in .test.js, .test.mjs or .test.cjs under test with Node. Bounded to 60 seconds and 1 MiB per output stream. |
| `taf validate [file]` or `taf check [file]` | Data-only schema 1 validation. Default target 1.3.0. The generated JSX/TSX npm scripts select `--target 1.4.0` for their runtime needs. A compatible range cannot prove API usage or grants. |
| `taf package --target 1.4.0` | Validate and compile in memory. Optionally repeat `--asset assets/name`. Return filename, digest, file count and byte size. Local creation only. |
| `taf api` | List this installation's typed public entry points without executing project code. Select one module, component, schema, diagnostic or example. |
| `taf qualify --target 1.4.0` | Validate, build, test, check ANSI and web, optionally replay a recording and package matching bytes. Add [`--progressive`](agents.md#qualify-progressive-enhancement) for plain, four tiers, grant changes and narrow layouts. JSX and TSX starters include it. |

The last seven rows support `--json`. Each report has schema 1, command, ok and a payload named capture, build, tests, manifest, bundle, api, spec or qualification. Failures return error.code, message, diagnostics and a hint for recognized codes. A failed `taf test` suite also returns tests.passed false with captured runner output. Check the process exit code. Compiler diagnostics have one-based source positions when available. Treat source, test output, application errors and captures as private development data.

## Programmatic use

Import the Node-only SDK in a script in the app folder. This example exercises source in the preview and compiled code in the harness. The SDK itself has no runtime dependency on TypeScript. Compilation looks up the project's compiler.

```js
import { buildProject, previewProject, validateProject } from '@lowtolerance/taf/dev'
import { captureApp } from '@lowtolerance/taf/testing'

validateProject({target:'1.4.0'})
buildProject()
const {default: app} = await import('./dist/app.js')
const server = await previewProject({size:'40x14', inspect:true, reader:true})
try {
  console.log(server.url)
  for (const profile of ['ansi','web']) {
    const report = await captureApp(app, {
      profile, inspect:true, steps:[{key:'enter'}, {resize:[40,14]}, {key:'tab'}],
    })
    console.log(report.text, report.inspector?.layout, report.semantics.find(item => item.focused))
  }
} finally {
  await server.close()
}
```

The [developer declarations](../src/dev/index.d.ts) also expose scaffold, apiIndex, apiSpec, testProject, packageProject and qualifyProject. Paths default to the current project. previewProject binds loopback and accepts port 0 for an available port. When the project owns another SDK installation its preview uses that local copy. The server is for trusted code only. Build, test and packaging are synchronous developer operations. Keep them off a caller's render and input paths.

The [testing declarations](../src/testing/index.d.ts) describe detached snapshots, application results, services and createTestClock. Each step waits for the next input read or exit. The default cooperative deadline is five seconds. The CLI worker also has a 15-second outer limit. Each run accepts up to 1,024 steps and 4 MiB of byte output. The caller-local clock advances pending reads, decoder timers and scheduled runView paints in whole milliseconds. New timers wait for the next tick. An explicit view `now` overrides the default time source. Use `--seed 42` or `seed:42` to grant a fresh deterministic `ui.services.random` function. Explicit random services and seeds are mutually exclusive. The runner leaves global timers, Math.random and external I/O unchanged.

Use `{key:'space'}`, `{key:'shift-left'}`, `{key:'ctrl-g'}` or `{advance:'frame'}` in a capture script. Frame stepping uses the built-in test clock and advances to its next deadline within one second, or by 16 ms when idle. A gesture such as `{drag:[[2,3],[5,4],[8,4]]}` runs a press, a move and a release, with a single replay checkpoint. Use 2–64 in-bounds points and enable dragging on the target surface. Use `{wheel:[2,3,-1]}` to scroll up or delta 1 to scroll down. These operations also work in [Studio](studio.md#simulator-and-live-preview).

**Compare the right output.** The text and frame describe logical cells before encoding. Plain text comes from decoded announcements. wireBase64 holds the actual bytes through the capture boundary for byte transports. Decode with the matching encoding and play through a terminal parser. A resize sequence also needs its geometry history. The [CP437 regression test](https://github.com/lowtolerance/TAF/blob/integration/taf-1.5-dev/test/testing/capture.test.js) demonstrates fixed-size replay with xterm.js. Compare frames and wire bytes separately from variable timing diagnostics. Only the programmatic API returns the app's result.

## Record and replay

Try this in a generated Set List project. Work with trusted code and synthetic data. Choose a new local file for each recording.

```sh
npm run --silent capture -- --size 40x14 --tap 18,8 --key enter --reduced-motion --record cues.trace.json
npm run --silent capture -- --replay cues.trace.json --inspect --json
```

Expect **3 / 4  Chorus** and three verified checkpoints. Change Verse to Wrong in `src/cues.ts` and rerun the second command. Even though the last cue would match, the command exits with code 1 and reports `error.code` equal to `TAF_REPLAY`, `error.step` equal to 1 and the changed cells and semantic indices in `error.diff`. Restore Verse and rerun. Step 0 denotes startup. If an action itself throws, replay reports that step and keeps the cause in the SDK.

Use `--profile ansi --key enter --record classic.trace.json` for traditional byte output. The trace stores initial settings, input, each settled logical frame, semantics, exit status and the final byte transcript for byte profiles. A checkpoint represents an input wait or normal exit. Use `--advance` for specific animation samples. Unobserved intermediate paints are outside this comparison. A web tap injects the primary press and release used by the browser after gesture recognition. Device hit testing, gestures and browser audio still need browser checks.

Replay uses the trace's settings and input. You can choose an entry, `--export`, `--inspect`, `--debug` and `--json`. A trace cannot choose executable code or service grants. Only replay known synthetic traces since input can trigger actions. Schema 1 files are limited to 12 MiB. Recording uses exclusive file creation. Source, inspector data, service objects, timing diagnostics and application return values are excluded. **Input, including typed passwords, displayed text and encoded output may be sensitive.** Never record a real caller. Generated projects ignore `*.trace.json` in Git. Review a fixture before deliberately adding it to a test suite.

### Test from code

After `npm run build`, save this as a local .mjs script in the generated project and run it with Node.

```js
import app from './dist/app.js'
import {
  recordApp, replayApp, assertAccessible, assertCleanCapture, assertCaptureBudget,
  snapshotCapture, assertSnapshot
} from '@lowtolerance/taf/testing'

const {capture, trace} = await recordApp(app, {
  profile:'ansi', cols:40, rows:14, reducedMotion:true, inspect:true,
  steps:[{key:'enter'}, {resize:[20,8]}, {key:'tab'}]
})
assertAccessible(capture, {focus:'Quit', actions:['Next cue','Quit'], motion:'reduced'})
const replay = await replayApp(app, JSON.parse(JSON.stringify(trace)))
for (const report of [capture,replay]) assertCleanCapture(report)
assertSnapshot(snapshotCapture(capture), snapshotCapture(replay))
console.log(assertCaptureBudget([capture,replay], {overflows:0, blockedWrites:0, flushes:10}))
```

For response-driven input, supply a synchronous `next(snapshot, index)` in place of `steps`. Return a single step or undefined to finish. The callback sees a detached snapshot and runs only while the app is active. Replay dispatches the selected inputs without the callback. The ordinary `captureApp` path retains only the last logical frame.

| Check | Scope |
| --- | --- |
| `snapshotCapture(report)`, `diffSnapshots(expected, actual, {limit:8})` | JSON-safe runs of glyphs, foreground, background and attributes, cursor, geometry and semantic items. Counts cover every change. Examples use zero-based columns and rows. Add `{wire:true}` to both snapshots to check exact bytes, including plain announcements. |
| `assertSnapshot(expected, actual)` | Throws `TAF_SNAPSHOT` with a bounded diff. Approve a new reference only after reviewing the changes. The [meter fixture](https://github.com/lowtolerance/TAF/blob/integration/taf-1.5-dev/test/testing/fixtures/status-ansi.json) includes actual ANSI output. |
| `assertAccessible(report, expected)` | Checks named controls, focus, labels and available actions. Motion assertions require `inspect:true`. Plain sessions force motion off. These checks cover reported semantics. Review keyboard operation, contrast and real assistive clients separately. |
| `assertCleanCapture(report)` | Checks session, reader, transfers, transport listeners, queue overflow, outstanding test timers and optional resource counts after teardown. Use caller-local probes such as `resources:{subscriptions:()=>hub.stats().subscriptions}` with an isolated hub. Each must return zero after cleanup. Global timers, external I/O and the process heap need separate monitoring. |
| `summarizeCaptures(reports)`, `assertCaptureBudget(reports, limits)` | Bound total flushes, bytes, overflows, deferred flushes and blocked writes or the maximum queue depth. Web cell frames have zero wire bytes. Latency limits are opt-in. `p95CallerMaxMs` is the nearest-rank p95 of each timed caller's maximum input-to-flush delay. A timing gate requires measured samples. |

Use `{baseline:summarizeCaptures(previous), maxRegressionPct:10}` for a relative timing gate. Match the hardware, code under test, workload and input sequence. The SDK checks OS, architecture, Node version, profile, final size and input sample mix. A shared CI machine can fluctuate. CI runs a small concurrent replay with deterministic budgets. From the TAF checkout, `npm run bench:testing` runs five batches of 200 simulated callers across Night Harbor and Checklist. Its elapsed time includes trace validation and comparisons. Measure application and network latency separately.

## Package an app for a host

If you want an HTML file to open in a browser, use [web export](web.md). The instructions here produce an application archive for a TAF host.

In the Set List folder, run the following check on a trusted project. Compilation, previews and tests execute local code with your operating system permissions.

```sh
npm run --silent qualify -- --size 40x14 --key enter --json
```

The command checks the manifest, builds the app, runs tests, captures ANSI and web sessions and writes a package. Look for `ok: true`, the completed checks, the archive filename and its SHA-256 digest. The unmodified starter produces `taf-example.set-list-0.1.0.tgz`. Change its example ID in `taf.json` before distribution. If an archive with that version already contains different bytes, give the changed app a new version.

The framework version and the minimum version declared by your app are separate. The generated Set List scripts use a 1.4.0 target. For an app using 1.5 APIs, declare `"taf": "^1.5.0"`, pass `--target 1.5.0` in CLI validation and packaging, and use a new store for that target. See [qualification and API discovery](agents.md).

## Local archive and migration

After packaging Set List, run `npm run --silent packages -- plan install taf-example.set-list-0.1.0.tgz --target 1.4.0 --store ../set-list-review --sha256 EXPECTED_SHA256 --json` using the digest from your trusted build. Inspect `plan.inventory`, `plan.permissions`, `plan.conflicts`, `plan.blockers` and `plan.warnings`. No app code runs and no files are installed. See [review and approval](package-cli.md#plan-a-change-before-approving-it) for policy, upgrade, rollback and removal. Use a trusted SDK checkout to inspect third-party archives.

To practice verifying a publisher, [rehearse signed deployment](security.md#rehearse-with-a-disposable-publisher) with a disposable publisher and a separate operator trust policy.

For a [two-repository rehearsal](registry.md#compare-two-repositories), build local snapshots from selected archives with `npm run --silent registry -- build`. Compare versions and plan each change against the same operator-controlled store. The public Node module is `@lowtolerance/taf/registry`.

The builder writes a standard gzip USTAR with sorted paths, fixed metadata, a minimal private ESM package.json, schema 1 taf.json, all emitted JavaScript including unused included sources, and named assets. The builder normalizes CRLF in the validated descriptor to LF. It leaves the source and asset bytes alone. Keep test fixtures, keys and private code outside the compiler include set. There is no npm lifecycle step or automatic bundling of third-party modules. Hosts must independently supply any runtime imports. Use a fixed compiler, Node version and identical source and asset bytes for repeat builds. Changes under the same app ID and version cannot overwrite the local file. Atomic creation requires local hard-link support.

Use [package review](package-cli.md) with the same explicit target, a trusted digest and a disposable store. A matching digest identifies bytes. Verify the publisher and required services separately. The host still binds an approved function to the exact ID, symbolic entry, version and digest. No command here enables remote discovery, executes an arbitrary archive or confines malicious JavaScript.

Existing projects can keep their build scripts. To adopt the new commands, install a reviewed development archive, follow the generated [compiler configuration](../src/dev/templates/jsx/tsconfig.json), add a test entry and call the new commands in npm scripts. Projects using custom transforms, extra outputs or other layouts can use the testing SDK independently. The runtime entry and the 1.3 manifest default remain unchanged. See [the roadmap](roadmap-1.5.md) for the remaining gates.

### 1.7 persistent text tasks

Import workspace and taskSwitcher from `@lowtolerance/taf/term/workspace`.
Create one workspace per authenticated caller. Derive owner from the host,
enforce exclusive login and supply synchronous account-scoped load and
atomic save functions. Keep the checkpoint private. Detach on disconnect.
On the next authorized login, interrupted indicates an open switcher or
task. Call taskSwitcher(ui, desk) from a scoped child. Esc or F7 returns
to the list, Esc again leaves. X then Y discards a selected checkpoint.

Register up to nine trusted tasks with title, start, valid and paint.
Optional input and tick mutate a JSON draft. Only foreground input is
routed. Background ticks require explicit background:true. The switcher
samples once per second while open. Outside it a host may call desk.tick()
or use absolute deadlines in state for offline progress. No process or
timer is restored. Recheck permissions when constructing the registry.
Use short synchronous callbacks and never persist credentials or grants.
The default cap is six tasks, 32768 serialized code units and a 24-hour
resume window. Expiry prevents restoration and does not erase storage.

### 1.7 experimental hosted tasks (Wave 7.1)

For an existing interactive application, register an async open(ui) in
place of paint. The switcher yields the only input reader until open
returns. Return 'parked' to keep the task and show the list. Return
normally to remove its entry. An initialTask option opens a named app
directly and returns to the parent on normal exit. A dropped connection
leaves the active task selected for the next authorized session.

Use available() to check current access. Locked rows hide their summaries.
Use summary() to report live progress. The host owns background services,
their cancellation on disconnect, and safe, account-scoped app recovery.
Never replay an operation on open. Supply stop() for explicit close with
X and Y. Use desk.discard(id) to await cleanup before dropping the entry.
desk.stop(id) only forgets a checkpoint. Keep cleanup idempotent in case
storage fails. Provide onError(error,id) for local diagnostics and recovery
to the switcher. Keep sensitive details off the terminal.
