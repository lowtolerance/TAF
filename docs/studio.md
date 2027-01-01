# TAF Studio

Studio is a keyboard-first TAF application for exploring examples and working on trusted local projects. It uses the same published entry points, editor, layers, input dispatcher and developer tools as an independent app. See the [view](../examples/studio/app.jsx), [project host](../examples/studio/project.js), [simulator](../examples/studio/preview.js) and [inspector](../examples/studio/inspect.js).

## Try a sample

After `npm ci --ignore-scripts` in the checkout, run `npm run studio` in a terminal or `npm run studio:web` for a loopback browser preview. Studio includes [core samples, Physics Lab, Lantern Run and Game Studio](../src/dev/samples.js). The development gallery also includes standalone apps such as Office and Stepdeck. For a local project, explicitly select its directory at startup as described below. Start at 80×25 or larger. A compact layout works down to 40×12. Use `npm run studio -- --plain` for plain output.

1. Press **Enter** in Preview to turn Light Table from dawn to night. Press **C** to repeat the interaction on the ANSI16/CP437 profile.
2. Press **3** to check the focused button, JSX tree and layer geometry. **4** follows the Enter event through activation. **5** shows the frame budget, transport and cleanup counters. Scroll with arrows, Page Up, Page Down, Home or End.
3. Press **L** to launch a fresh live session. The app now owns the keys. Try **N** or **Enter**. Press **F8** then **Q** to stop the child and open its last frame in the inspector. **2** returns to the separate simulated run.
4. Use **1** then **Enter** to read the JSX. Press **Esc** to return. **G** advances one sample at a time, starting with Workbench and Night Harbor after Light Table. **T** runs checks on the selected sample.
5. **A** opens the installed component reference. Select a component with the arrows and Enter. **?** shows the keyboard guide. **Q** quits from the main view.

### Review a file with Copilot

Press **F4** in Files or the editor to review the selected file or current
draft. Copilot works offline. It can suggest import corrections and explain
a compiler diagnostic after a jump. Use the arrows or PgUp and PgDn to
read suggestions. Esc returns with the draft, focus and undo history intact.
The review uses Studio's current palette and leaves the preview settings alone.

Local projects check their installed TAF package on each review. If Studio
cannot match the runtime to a trusted SDK, it withholds import fixes.
Bundled samples use Studio's own SDK. A hosted project can supply an
`sdk` handle or a function that returns one to select its runtime.
For capture analysis, API questions and optional local models, see
[TAF Copilot](ai-1.8.md#a10--taf-copilot).

### Edit Skyglass

Press **D** from the bundled gallery to open [Game Studio](game-studio.md).
Use **G** for the test flight, **2** to paint tiles or **3** to edit
sprite frames. **Q** returns to the gallery. The editor starts with its
own in-memory project. Use the standalone editor to import or export a
scene, or to see the simultaneous four-tier preview in a browser.

### Inspect Physics Lab

Press **X** in the sample gallery or open `/studio/project/physics-lab/preview` on the local Studio server. The [Lab](physics.md) appears when both optional Rapier packages are installed. It opens paused at tick zero in ANSI 16 with a dynamic body selected. The source browser lists the Lab modules read-only.

1. Use the simulator buttons or press **I** to send keys. Press **J** to push the highlighted body, **N** for one tick and **[** or **]** to select another body. **A** opens the vehicle track and **M** opens Breach. Press **F8** to release the keyboard.
2. Open **5 Stats** for the selected body's position and velocity, the contact transitions and joint count. These figures describe the captured solver tick. Studio's frame timing and framework counters follow. **2** returns to Preview. **U** undoes one recorded input and **X** toggles the inspector.
3. **L** starts a fresh live simulation. **P** pauses the Lab, **N** steps once and **V** opens replay. With the app in focus, **I** toggles inspection. The physics dock appears at 112 columns. At 64 columns or more, **F8**, **X** selects it and **F8** returns to the app. **F8**, **Q** stops Live and retains its final frame for inspection.

With the Lab focused, press **X** for [Skyline](physics.md#skyline). Use **G** to visit the next district and **N** to inspect the next tick. The gallery shortcut **X** still opens the Lab.

With the Lab focused, press **U** for [Undertow](physics.md#undertow). Use **G** and **N** to reverse the current and step the water simulation. With Studio focused, **U** still means Undo. Press **Y** in the Lab to run the [Foundry](physics.md#foundry). Press **Space** followed by **N** while paused to inspect the clamp release.

Studio displays terminal cells. For negotiated Kitty or Sixel graphics, run the [standalone Lab](physics.md#try-the-lab).

## Edit and qualify your own app

Create a disposable project in a trusted checkout. The initial template install may need npm access for TypeScript.

```sh
npm run create -- ../stage --template tsx
cd ../stage
npm run studio
```

This command opens the file browser. Try **V** to validate the original manifest bytes against the 1.4 preview target. Quit and choose the capabilities needed for this session.

| Command in the generated folder | Allowed Studio operations |
| --- | --- |
| `npm run studio` | Browse and validate |
| `npm run studio -- --write` | Also edit existing source files |
| `npm run studio -- --trust-project` | Also execute the local app, compiler and tests, write build output and create a local bundle |
| `npm run studio -- --trust-project --write` | Both grants |

The equivalent checkout command is `npm run studio -- ../stage --trust-project --write`. Use your own trusted CLI to examine another directory. Running an npm script from that directory trusts its package scripts. Keep credentials, private files and real caller data out of development projects.

**Execution is a trust decision.** Project code, compiler and tests run with the operating system privileges of the developer. They can write files independently of Studio's editor grant. Disposable workers reset module state and control lifetimes. They provide no security boundary. Replaying inputs executes the app again, including its startup and any side effects. Use synthetic services and data. Never run downloaded applications to review them. Follow [package review](package-cli.md) and [publisher trust](security.md) separately.

### Preview a trusted project in a browser

Run `npm run studio -- ../stage --web --trust-project` from this checkout, or `npm run studio -- --web --trust-project` in a generated project with the matching SDK. Open the printed loopback URL. Select **2** for simulation or **L** for Live. Each tab gets its own Studio instance. Leave the terminal open and press Ctrl+C there to stop the server.

The CLI chooses one project with an ordinary, unlinked entry under `src/` named `app.js`, `app.jsx`, `app.tsx` or `app.ts`. Browser Studio allows source reading, validation and previews. Source saving, building, testing and packaging stay in the terminal. The browser cannot change the directory or request additional grants. Project code still runs with your OS permissions. Keep the URL private and avoid shared hosts, port forwarding and real caller data.

### Project compatibility

Studio keeps 1.4.0 for compatible projects and checks 1.5.0 when the manifest requires it. For an application using 1.5 APIs, declare `"taf": "^1.5.0"`, pass `--target 1.5.0` in CLI validation and packaging, and use a new store for this target. Existing templates retain their minimum target.

### Repair a real error

1. Open the generated TSX project with both grants. In **1 Files**, select `src/cues.ts` and press Enter. Change the quoted cue `'Verse'` to the number `5`. Save with **F2** or **Ctrl+S**, then **Esc**. Tab also reaches Save. Ctrl+Z and Ctrl+Y undo and redo during this editor session.
2. Press **B** and choose Run with **Tab**, **Enter**. Build, test and package confirmations start on Cancel. Select **Enter** on the diagnostic report to jump to the first local compiler location. TypeScript columns count UTF-16 units. The [editor](data-entry.md#open-a-file-at-a-source-location) maps them to visible graphemes.
3. Delete the number, type `'Verse'`, save and return. Press **2**, **Enter**, **3**. Look for Verse and `state[0] = 1`. The project explicitly opts that numeric hook into debugging. Arbitrary component data and input values are excluded.
4. Run **T** to build and test. Return with Esc. Run **K** for [local qualification](agents.md), including compilation, project tests, reduced-motion ANSI and web captures and packaging. Check the archive name and SHA-256. This uses the selected size, a fresh startup and no extra assets or input script. Use the CLI for named assets and trace replay. An existing different archive at the same version blocks replacement. No installation, upload or activation occurs.

A failed save keeps the draft open. Esc requests confirmation before discarding unsaved text. Save conflicts require reviewing and reopening the latest revision. Copy any edits you need to keep before discarding a conflicted draft. There is no automatic recovery after a disconnect. Reopen Studio to refresh the project file list. Build and test operations occupy this local session until they finish.

## Simulator and live preview

**Keys belong to the app** in Live and in Preview's Send keys mode. Try Space, Esc, arrows, WASD, Tab, Shift+Tab, function keys, Shift+arrows and Ctrl+letters. F8 or Ctrl+G gets back to Studio. The host may reserve its own shortcuts such as Ctrl+C in a raw local terminal or Ctrl+L in plain mode. Byte clients also share some encodings, such as Tab and Ctrl+I. Use the on-screen F8 button on a touch device.

| Key in Preview | Action |
| --- | --- |
| I | Send keys directly. F8 or Ctrl+G releases the keyboard. Press either while released in Preview to send that literal key. |
| Enter, J | Send Enter or Tab while Studio has the keyboard |
| Comma | Step to the next scheduled framework timer |
| Period | Advance by the selected interval, initially 100 ms |
| [ or ] | Select 1, 10, 16, 33, 50, 100, 250, 500 or 1,000 ms |
| U, R | Undo the last step or start over |
| C, Z, M | Cycle Web, ANSI16/CP437 and UTF-8 profiles, select a size or toggle reduced motion when allowed |
| F, arrows, Esc | Expand, pan a clipped frame and return |
| L | Start a fresh live session |

Click, drag or turn the wheel over the picture in either mode. Each completed simulator drag records one path with up to 64 points. A long path keeps its endpoints and samples intermediate positions. Cancelling the gesture or dragging outside the picture discards it. The host must support motion reports for continuous dragging. Use SGR mouse reporting on compatible terminals. Keyboard-only and plain clients can use the app's keyboard commands.

Each simulator step replays up to 256 operations from startup with seed 42. Changing the profile or size replays the script with the same absolute coordinates. A failed step keeps the last successful capture. Press **R** after external source changes. Saving in Studio invalidates the capture. Use [checked hot reload](sdk.md#state-preserving-preview) separately for continuous file watching and compatible state transfer.

When several callers request the same Light Table or Night Harbor demonstration
at once, Studio runs one capture. These demos use the fixed seed and the same
profile, grid, motion setting and sequence of up to 32 Enter, Tab and time
steps. Only the immutable prepared image is shared. Each viewer gets a copy
of the capture, including timing for that single demonstration. Studio removes
the entry when the capture settles. It yields every four viewers per group,
or every two while multiple compiler processes run in the same host.
Only the number of active compilers affects this decision. Studio falls back
to separate captures beyond 32 simultaneous groups or 256
viewers per group. Workbench uses wall time and always runs separately.
Typed text, gestures, local projects, live workers and SDK captures also run
independently.

ANSI uses the byte path during capture. The projection maps logical glyphs, attributes, palette and the last cell for a classic client. The enclosing terminal can reduce colors further. Use captured wire bytes for protocol comparisons.

### Live controls

Press **F8** or **Ctrl+G** for tools. Press again to return keyboard input to the running app. Opening tools leaves the simulation running. The footer shows the latest draw time and frame number while playing. A wider display adds changed cells, missed budgets and a side panel. Frame draw time excludes encoding, transport and display. The embedded app has its own cell session, so its counters describe that session, even on a byte terminal.

| Key while tools have the keyboard | Action |
| --- | --- |
| P | Pause or resume at the selected speed |
| S | Play at 0.5×, 0.25×, 0.1× or 1× |
| Comma, period, [ and ] | Use the same stepping controls as Preview. A step automatically pauses playback. |
| 3, 4, 5 | Show the component tree, newest events first or statistics alongside the app |
| Up, Down, wheel | Scroll the side panel |
| 0 | Hide the panel. The panel starts open at 112 columns and needs at least 64. Opening or closing it resizes the child. |
| K | Send the next key literally, including F8 or Ctrl+G |
| Q | Stop this child and inspect its last frame |

Live keeps the same worker across pause, input, step and resume. The clock controls TAF view animations, timed input waits and [fixed-step updates](fixed-step.md). Stats show the last presented tick, skipped steps, queued and rejected commands. Trace identifies the corresponding tick for each frame. Action values and pasted text stay out of diagnostic events. Recorded input and screen captures can still contain sensitive data. Use synthetic input for shared traces. Native timers, explicit app clocks, network deadlines and diagnostics keep running independently. A frame step advances to the next framework deadline, up to one second, or 16 ms without a pending timer. A static view may have nothing to repaint. A timed step wakes due timers once. Use repeated frame steps to observe intervening paints. Projects pinned to older SDKs need a matching 1.6 development SDK for the new controls and gesture recording.

### Try Pulse Lab

Run either command from this checkout. [Pulse Lab](../examples/pulse-lab/src/app.js) is a small original test instrument for a 1.5-second pulse, steering, a menu and an aimable target.

```sh
npm run studio -- examples/pulse-lab --trust-project --profile ansi --mouse none
npm run studio -- examples/pulse-lab --web --trust-project --size 120x30
```

1. In Preview press **2**, **I**, **Left**, **Space**, **F8**, **comma**, **period**. Check for position 7,3 and a pulse age of 150 ms. Press **C** to replay on the classic profile.
2. Press **L**, **F8**, **P**, **5**, **F8**. Move left and press Space. Press Esc twice to open and close the app menu. Press F8 and period seven times, then comma once. Look for a half-finished pulse at 750 ms. The statistics stay alongside the app.
3. Press F8 to return to the app. Drag from the probe to move the target, or press **B** to place it at the probe and use **Shift+arrows** to adjust. Press **F8**, **S** to continue at half speed. **Q** from tools returns to inspection.

## Build another host

Use these public Node-only calls from `@lowtolerance/taf/dev`. No editor or preview infrastructure is imported by ordinary runtime applications.

```js
import {openProjectSources, captureProject, openPreviewSession} from '@lowtolerance/taf/dev'

const directory = process.cwd()
const files = openProjectSources({directory})
const source = files.read('src/app.tsx')
const capture = await captureProject({
  directory, profile:'ansi', cols:40, rows:14, debug:true,
  steps:[{key:'enter'}], reducedMotion:true, seed:42
})
console.log(source.revision, capture.inspector?.summary)

let latest
const live = await openPreviewSession({
  directory, cols:80, rows:25, inspect:true,
  onFrame(snapshot) { latest = snapshot }
})
try {
  console.log(latest.frame.cols, latest.semantics.length)
} finally {
  await live.close()
}
```

- `openProjectSources` returns a bounded navigator, reader and optional revision-checked writer. Pass `writable:true` and call `save(path,{revision,text})` with the previous revision. Use existing ordinary UTF-8 files up to 64 KiB with consistent LF or CRLF, spaces for indentation and no terminal or bidirectional control characters. Saves preserve the BOM, line endings and ordinary mode bits. The SDK stages a sibling, rechecks the revision and renames it. Use a single trusted checkout without hostile filesystem races. The checks do not guarantee atomic exclusion against unrelated writers.
- Available files include portable JS, JSX, TS, TSX, JSON and Markdown sources under `src/` and the root manifest, package descriptor, tsconfig, README and AGENTS. The scan stops at 1,024 entries and excludes links, hidden paths and common credential filenames. Filenames cannot establish that contents are safe to share.
- `captureProject` executes a trusted source entry with the existing capture worker. It returns the normal [testing report](sdk.md) without the app return value. Supply an AbortSignal for cancellation. A 15-second worker deadline bounds startup and the full capture. Use `captureApp` directly to supply custom services or clocks.
- `openPreviewSession` waits up to 15 seconds for the first frame callback. It uses the existing development worker without starting a server. The callback can await presentation. Only one frame is in flight. Later draws coalesce until delivery. Use `key(input)`, `resize(cols,rows)` and `click(col,row,frame.pointerRevision)`. Check their boolean results for invalid, stale or over-capacity input. The window holds up to 128 pending messages. A click uses two. Pass `clock:true` to opt into `speed(rate)` and `advance(ms?)`. Set rate to zero to pause. Forward `wheel(col,row,deltaRows,revision)`, `drag(event,revision)` for move and end, and `cancelDrag()` on loss of capture. Only offer drag when the child frame advertises `pointerDrag`. Sizes range from 20×8 to 240×80. Use `finished` to observe exit or failure and always await `close()`. Startup errors reject the opening promise. Runtime failures return an error through `finished`.
- Both `captureProject` and `openPreviewSession` accept `hosted:true`. This starts the trusted project worker without inherited Node flags, copies only `SystemRoot` on Windows and requests V8 limits of 256 MiB for the old generation and 32 MiB for the young generation. The host discards worker logs and stops an active hosted worker after observing more than 256 KiB of combined standard output and error. Local projects keep their environment variables by default. Process-level V8 flags can override worker limits.
- Resolve assets relative to the application module. Library calls use the host process working directory for relative filesystem I/O. The trusted terminal CLI switches to the selected project before execution. Keep debug values and rendered cells local to the developer.

Run `npm run check:sdk` for the installed repair exercise. `npm run bench:studio` runs 200 concurrent simulated Studio callers through the sample stepper, inspector, resize, exit and disconnect paths. It excludes simultaneous live workers, compiler jobs, physical devices and network latency.

Run `node --expose-gc scripts/bench-studio.mjs --diagnose` to separate input-to-flush delays by action and terminal profile. Event-loop stalls are measured independently so a delay before input dispatch stays visible. For the same comparison as M1 CI, install dependencies in both checkouts and run `node scripts/compare-m1-studio.mjs PATH_TO_BASELINE` from the candidate. The baseline is TAF commit `3d09f0ffe2abd425fd40b9142cf26212cf44b504`. Each pair uses fresh processes on the same runner. The script alternates execution order and preserves all three pairs in the log.

### Bitmap Plasma

In the bundled gallery, press G three times to inspect Bitmap Plasma in
the simulator. Press P in the gallery to run it fullscreen. Space pauses,
C changes colors, H toggles a text overlay and Q returns to Studio.
The simulator and web gallery use cells. Run `npm run studio -- --detect`
to allow negotiated Kitty or Sixel output in the fullscreen demo. Default
terminal sessions keep text. A visible overlay restores the shared Screen.

### Harbor Dispatch

Press G four times from Light Table to explore the [declarative component sample](declarative.md). Send H to open Help, Escape to return, L to follow and A to append.

### Harbor Office

Press G five times from Light Table for [Harbor Office](declarative.md#harbor-office), a filterable vessel grid with a lazy port tree, resizable split and compact single-pane layout.

### Charts and meters

Press G six times from Light Table to see the [visualization components](declarative.md#c4-charts-and-meters). Send Space to change chart type.

### Messages and presence

Press G seven times from Light Table. In the [social components sample](declarative.md#c5-messages-and-presence), send 3 and Enter to watch a local score. F expands it, P restores PiP, X revokes the stream.

## Trusted Studio host for 1.6

The [disposable host](../examples/studio/host.js) lets a trusted developer edit a private project, run its tests, inspect a live preview and submit the verified archive to a separate reviewer. All data disappears when the host shuts down. This is a development rehearsal for a Nightline-style host. There is no connection to Nightline or a public catalog.

**Only grant access to someone you would let run Node on this machine.** Use a segregated test account without credentials or sensitive files. Editing source gives the developer code execution. Tests can start processes. Hosted capture and live preview workers share the host's privileges and working directory. They receive a filtered copy of the environment. The controls below constrain the Studio interface and cooperating tools. OS isolation of arbitrary caller code is still open under W9. Keep the normal browser gallery and untrusted callers outside this workflow.

### Try it in a terminal

From a verified repository checkout, run `npm ci --ignore-scripts`. Run `npm run check:sdk` once to exercise the installed starter and populate the npm cache for the pinned compiler. Provisioning uses `scaffold(folder,'tsx',{offline:true})`. A missing cache entry fails startup. No session can install dependencies.

```sh
npm run studio:host -- --profile ansi
npm run studio:host -- --plain
```

1. Studio creates a disposable Set List project. Choose `src/cues.ts`, press Enter and change Intro to Harbor. Press F2, then Esc. The test checks Verse, so leave that cue in place. Edit `assets/help.md` the same way.
2. Press **2** for the preview. **Enter** advances the cue. **L** opens the live app. Use **Ctrl+G**, **P**, **5**, **period** to pause, inspect and step. Press **Q** in live tools to return.
3. Press **6** to see the tools. **B** builds, **T** tests and **K** runs qualification and creates a private package. Confirm with Tab and Enter. Esc or Ctrl+G cancels a running tool. A failed build preserves the source. Enter on a compiler diagnostic jumps back to its location.
4. After qualification, inspect the digest. **S** opens a separate confirmation for review. The default choice cancels. Tab and Enter submit the checked bytes. Saving, disconnecting or submitting invalidates that qualification. To revise a submitted version, update the version in `taf.json` and qualify again.
5. This terminal demo has no approval grant. Quit to discard the entire rehearsal. To exercise a separate reviewer, a second caller and cleanup in a controlled fixture, run `npm run check:studio-host`. The focused tests in `test/reference/studio-*.test.js` also exercise signed upgrades and rollback.

### Bind an authenticated test caller

An operator constructs `createStudioHost({projects, authorize, limits})` before accepting connections. Each reviewed project has `{tenant,user,app,reviewer,trusted:true}`. Use different authenticated users for author and reviewer. The host permits one project per user and one owner per app in each tenant, with up to eight projects. The first open creates private source files from the offline starter. Saved revisions survive reconnects for the lifetime of the host.

Pass `host.studio({tenant,user,app,signal})` directly to `runApp` or `ui.push`. Resolve these fields from authenticated host state. Abort the grant signal on withdrawal or identity change. The public `scopeApplication(app,signal)` runtime adapter binds each invocation to that grant, including an idle editor or child prompt. A parent retains its session. Always await `host.close()` on shutdown. The lower-level `host.open(caller)` lease is for host adapters and must be closed in a finally block.

- Return exactly `true` synchronously from `authorize({tenant,user,app,action,sha256})` for each allowed operation. Developer actions are `provision`, `open`, `read`, `save`, `validate`, `capture`, `live`, `build`, `test`, `qualify` and `submit`. Authorize the reviewer separately for `list`, `plan` and `approve`. Check `launch` for the intended recipient and digest. Deny other operations. No caller supplies a host path, role, signing key, dependency set or launch binding.
- Only the app source, cue list, checks, one help asset and manifest are editable. Keep the assigned ID, the symbolic entry and zero grants. The SDK's optional `openProjectSources({directory,writable:true,assets})` accepts up to 16 named existing UTF-8 files under `assets/` with .md, .txt or .json extensions. It applies the same 64 KiB, link, control character and revision checks as the source editor. Reopen a stale file to compare before retrying.
- Each authenticated project can hold one running or queued operation. Builds and previews have independent first-in, first-out queues. The host rechecks authorization at dispatch, periodically while waiting or running, and before returning a result. Live input and frames also check the grant. Cancellation removes a waiter immediately. A running job retains its slot until the direct child closes or the worker finishes.
- The disposable compiler process requests below-normal scheduling priority where available. It keeps any lower inherited priority and leaves the interactive host unchanged. A host that declines the request still enforces admission and cancellation. Jobs may take longer when live callers need CPU.
- The build process and its cooperating Node test children receive a fixed 256 MiB old-space and 8 MiB semi-space setting. The build process caps its serialized report at 256 KiB. Cancellation targets a POSIX process group or Windows process tree. These controls cannot bound all native allocations or independently detached descendants.
- Qualification reuses the SDK's build, tests, reduced-motion ANSI and web captures, and deterministic archive checks. The host verifies the digest, holds a single private copy and rechecks the source revisions on submission. Starting another qualification discards the earlier receipt even if the new request is denied or cancelled. The [review broker](../examples/studio/review.js) accepts eight distinct versions up to 1 MiB each. It signs a private index with an ephemeral key. A signature expires after one hour.
- Keep `host.review(owner)` strictly on the operator side. Select a digest from `submissions()`, request `plan(sha256)` and independently check the files, permissions, proof and content against a reviewed build. Supply the current review ID to `approve(sha256,reviewId)` only after an explicit decision. An older version requires a fresh rollback plan. Installation alone cannot start code. Use `launch(caller,binding,ui.push)` with a separately reviewed function, matching entry, version and digest. The fixture recreates the candidate from known source and runs only that independent build. See [publisher trust](security.md).

### Trusted host budgets

Pass these optional fields in `limits`. Use `host.stats()` for jobs and `host.previewStats()` for live and capture workers. Both return `{running, queued, closed}`.

| Resource | Build, test and qualification | Live and capture |
|---|---|---|
| Active slots | `concurrency` 2 | `previewConcurrency` 2 |
| Waiting slots | `maxQueued` 8 | `maxPreviewQueued` 6 |
| Maximum queue wait | `queueTimeoutMs` 60,000 | `queueTimeoutMs` 60,000 |
| Running deadline including startup | `timeoutMs` 60,000 | `previewTimeoutMs` 300,000 |
| Grant check interval | `refreshMs` 1,000 | `previewRefreshMs` 1,000 |

The SDK's 15-second deadline still applies to a full capture or the first live frame. A saturated queue returns `TAF_JOB_FULL`, an expired wait returns `TAF_JOB_WAIT`, and a running operation can time out with `TAF_JOB_TIMEOUT`. Grant withdrawal is permanent for the affected operation. Reopen the project with a fresh grant after a disconnect.

### Reproduce mixed Studio pressure

Start in a trusted candidate checkout with the W7 commit available locally. Install locked dependencies in each checkout and warm the offline starter cache once.

```sh
npm ci --ignore-scripts
npm cache add typescript@5.9.3 --ignore-scripts
git worktree add --detach ../studio-w7 be32bb475766d1be8395f1ad1815ea18cc1544b5
npm ci --prefix ../studio-w7 --ignore-scripts
node scripts/compare-w9-studio.mjs ../studio-w7 --matrix
node --expose-gc scripts/bench-w9-studio.mjs both --rounds=6
node --expose-gc scripts/bench-w9-studio.mjs queue --rounds=3
```

The comparison runs three alternating pairs per mode. Each process serves 100 ANSI and 100 web gallery callers plus two developer leases. The modes keep the leases idle, send a live key 50 ms after each acknowledged frame, qualify one TSX project, or do both. Omit `--matrix` for the combined case. `--quick` uses one pair. The harness verifies 1,700 measured input samples, 1,900 flushes, cleanup, live cue order and identical qualification archives. It prints the p95 and p99 of caller maxima, counts over 500 ms, event-loop delay and separate live and compiler measurements. Timing varies by runner. This synthetic comparison excludes transport latency, physical clients and dedicated soaks.

The six-round check reopens the same two projects in one process. The queue check adds two compiler projects. To compare with the earlier scheduling policy, run the same queue command on `b4b71e07038c7af2236cd5c3ed3952b5355140ab` with its own locked dependencies. Three qualifications compete for two active slots while a fourth developer drives the live view alongside the 200 gallery callers. Each round must release both queues, worker ports and grant listeners, and produce the same bundle. Check retained heap after garbage collection and resident memory separately. A few clean rounds cannot establish long-term memory stability.

### OS limits for a disposable Studio session

Use a reviewed checkout with dependencies installed, a dedicated unprivileged test account, and an empty, dedicated npm cache outside the checkout. Keep credentials, unrelated workspaces and operator signing keys off this account. Run one launcher per trusted developer. All previews, builds and nested tests share that launcher's budget. Ordinary Studio commands and in-process embedding do not enter these limits.

On Linux use systemd, unified cgroup v2 with CPU, memory and PID controllers, a stock Node distribution with bundled npm, and an operator authorized to start transient services. Run as a non-root user with an existing sudo authorization. Do not grant callers sudo access. Use paths without whitespace, colon or percent characters.

```sh
export TAF_STUDIO_CACHE="$(mktemp -d)"
npm cache add typescript@5.9.3 --ignore-scripts --cache "$TAF_STUDIO_CACHE"
node scripts/studio-isolated.mjs check
node scripts/studio-isolated.mjs ansi
```

On Windows use the built-in Windows PowerShell 5.1 supervisor, Node with bundled npm and a host that permits nested Job Objects and CPU rate control.

```powershell
$env:TAF_STUDIO_CACHE = Join-Path $env:TEMP ([guid]::NewGuid().ToString())
npm cache add typescript@5.9.3 --ignore-scripts --cache "$env:TAF_STUDIO_CACHE"
node scripts/studio-isolated.mjs check
node scripts/studio-isolated.mjs ansi
```

Select `plain`, `ansi` (default) or `modern`. The launcher stops on setup errors. Use the Node command so Windows creates a dedicated supervisor. The launcher copies the prewarmed cache for each session. Remove the dedicated seed cache when finished.

| Boundary | Linux transient service | Windows Job Object |
|---|---|---|
| Memory | 1536 MiB, swap disabled | 1536 MiB job commit |
| CPU | Two logical CPUs worth of time per 10 ms period | 50% hard rate |
| Admission | 128 tasks including threads | 16 processes including supervisor |
| Cleanup | Entire control group on exit, one-hour service limit | Kill members when supervisor handle closes |
| Ambient access | Read-only checkout, masked homes, private tmp and network, Unix sockets allowed | Account filesystem and network permissions still apply |

The check reads back kernel policy, fills the process budget with short-lived children, runs the synthetic Studio lifecycle and two 200-caller queue rounds, then verifies that a stray child disappeared. The gallery shares the capped service during this stress check. When two compilers run under the cap, each replay group releases one viewer per turn to leave more time for input. Compare separately with the paired benchmark outside the cap. Do not size a production host from these timings.

**Trusted projects only.** A resource cap cannot protect secrets from same-account code. Linux still exposes readable system paths and local sockets. Windows keeps the account's access rights. Use a disposable host. Keep arbitrary caller execution disabled pending independent confinement and broker review.

### Single-module confinement check

Run `node scripts/isolation/check-cell.mjs` from a reviewed checkout on a disposable Windows Server 2025 x64 or Ubuntu 26.04 x64 runner with Node 24 or 26. Windows needs PowerShell 7, gcc, the local Windows Docker engine and a preloaded `mcr.microsoft.com/windows/servercore:ltsc2025` image. CI pulls the official image and launches by its local ID. All Windows checks require Hyper-V isolation. Linux needs gcc, a non-root operator with preauthorized systemd-run access, unified cgroups, PID namespaces and seccomp. Do not grant callers administrator or sudo rights. The runner never falls back to ordinary Studio if setup fails.

The command starts a fresh sandbox for each synthetic module. Before import it checks for a leaked environment marker, attempts to read and overwrite another project's disposable file, tries to modify the staged SDK tree, connects to a host loopback listener and attempts to create a process. The supervisor checks the listener and files independently. The normal sample must render through ANSI and web capture. Separate fixtures exit with a known error, exhaust the wall clock and repeat the normal capture after teardown.

| Control | Windows | Linux x86-64 |
|---|---|---|
| Identity | ContainerUser in a fresh Windows container | Dynamic user, private PID and IPC namespaces |
| Files | One read-only mount containing the runtime, SDK and module | Private root with read-only SDK and runtime libraries |
| Network | No network adapter, private loopback | Private network and socket syscall filter |
| Processes | Child creation restricted, two CPUs, 1536 MiB | Seccomp permits threads and denies forks, 24 tasks, 512 MiB |
| Deadline | Guard terminates Node, supervisor removes the container | systemd terminates the control group |

For a disposable lab check, pipe one UTF-8 JavaScript module to `node scripts/isolation/check-cell.mjs --stdin`. The limit is 128 KiB. Export a default TAF application that accepts Enter. No checkout paths, dependency installs, live input, developer credentials, signing keys or approval endpoints are provided. Output stays inside the sandbox. A module can exit early and choose its own status. Never promote a module based on this result.

This narrow check is separate from the trusted editor and host. Windows uses a new Hyper-V guest for each fixture. The Windows guest has private writable storage. Linux exposes runtime libraries and private kernel interfaces. The checks do not certify arbitrary native code, disk exhaustion resistance, every network route, or isolation of the full compiler, live preview and review workflow. Keep untrusted callers out of those paths until an independent review covers them.

### Hosted workflow qualification

Use the same disposable OS runners as the single-module checks, with the locked SDK dependencies installed. Run these in order from the repository root.

```sh
npm ci --ignore-scripts --no-audit --no-fund
node scripts/isolation/check-cell.mjs --hosted
node scripts/isolation/check-operator.mjs
```

The first test runs one bundled author in a fresh guest. It saves through the ANSI editor, breaks and repairs TSX, tests the compiler descendant against an external marker and listener, checks web and live previews, then qualifies and submits the fixture against an expected digest. The author has no signing keys or review store. The compiler needs nested processes, so this fixed fixture uses a separate process budget. The single-module input path retains its stricter policy. No caller-selected module or project can select the hosted mode.

The operator independently reconstructs the reviewed source recipe in a new directory. The two processes share a pinned test digest. The operator accepts no files, reports, identities, decisions or paths from the guest. It verifies the bytes, stages only its own build, tests invalid submissions, checks signed registry proof and approval, and launches the independent binding in both profiles before withdrawing access. All decisions and keys are disposable. The guest exit status only indicates test completion.

This validates a known-source workflow. It does not admit arbitrary caller applications to the trusted editor. The separate third-party intake below handles dynamic projects. Keep production keys and real promotion outside both rehearsals.

### Third-party project intake

The repository supervisor can now receive submissions whose contents and package digest are unknown at startup. Keep caller execution outside the privileged process. Use `createProjectIntake` from `examples/studio/review.js` on the same disposable OS runners as the hosted workflow. This is a host API. It creates no network listener. Use one instance per authenticated tenant, author, reserved application ID and distinct reviewer. Never construct that scope from a submission.

1. Contributors use their own SDK checkout to build a TAF 1.4-compatible package with the pinned compiler, JSX template configuration and explicit assets. Encode a UTF-8 JSON object with exactly `schema` (1), `files` (pairs of portable relative names and canonical base64 bytes), and `archive` (canonical base64 of the proposed .tgz). The archive is a proposal. The host never executes it.
2. Send the bounded Buffer to `author.submit(buffer, signal)`. Limit input at the transport to 3 MiB. The snapshot allows 128 files, 256 KiB per file, 1 MiB total source and 1 MiB compressed package. Include taf.json, one src/app entry, JS/JSX/TS/TSX sources, src/check.mjs or test/*.test.js, and optional assets/. No caller compiler configuration, package scripts, dependency installation, identities, approval fields or paths on the host are accepted.
3. A disposable guest rebuilds from the frozen source with the supplied archive digest as the comparison target. This phase never runs project code. A different fresh guest runs SDK qualification including tests, ANSI and web captures and a second bundle comparison. The privileged process receives no executable exports or paths. Treat test results as untrusted evidence. A failed or withdrawn job cannot enter review. Cancellation retains capacity until the active guest exits.
4. Only operator code receives `operator`. Inspect `operator.pending()` and `operator.inspect(submission)` in a safe data viewer. The latter returns a copy of the exact input. Review code, metadata, tests and assets. Reject with `operator.reject(submission)` or explicitly authorize `operator.endorse(submission, sha256)` for the exact input and package. Only endorsement enters the private signed registry. The store verifies the package bytes and manifest again. Inspect the resulting plan and authorize `operator.approve(sha256, reviewId)` separately. Installation never binds executable code. No launch API is exposed.
5. The synchronous host callback must return literal true for each permitted action. Check author upload and submit, reviewer list, inspect, reject, endorse, plan and approve against authenticated scope. Endorsement must match both digests. The queue holds up to eight pending items per instance and remembers up to 64 accepted input hashes until close. Call `await intake.close()` to withdraw access and discard test state.

Run `node scripts/isolation/check-handoff.mjs` after installing locked dependencies and preparing the OS runner. A separate contributor process generates a new project each time. The operator process tests disagreement between source and archive, a failing suite with an unchanged package, queue isolation, unauthorized signing, stale approvals and the approved install. These are disposable decisions. This does not grant caller access to the trusted multi-user editor, publish packages or enable server-side execution of approved submissions.

See [W9 independent review and dedicated soak](w9-review.md) for the review checklist and separate Windows and Linux runbooks.
Press G eight times from Light Table for [Game and cutscene](declarative.md#c6-games-and-cutscenes). Enter launches, arrows steer toward the star, R replays and Q exits.

### Comparing the same app across clients

Use **C** to switch rendered profiles. Press **N** to replay the current keyboard script at the selected size as plain CP437 text with motion reduced. The sheet shows the last 512 lines. Escape returns to the existing capture. Undo pointer gestures or reset with R before plain replay. This command requires the same capture permission as the simulator.

Hosted live previews now receive the same encoding, palette, pointer, drag and frame rate limits as local previews. The hosted boundary still withholds the local audio callback. The simulated client remains a separate choice from the host display.

Studio, `taf dev --examples` and `taf api --example` share the [sample list](../src/dev/samples.js). The game sample routes arrow and WASD input through the action map. Clicks use GameViewport picking. Movement remains turn-based and ignores key releases.

## Scene workshop

Open the bundled **Scene workshop** sample with G, then use I to send keys to
the sample. In the browser you can also open `/studio/project/scene3d/preview`
on the local Studio server. The white cap marks the selected column. Press Enter
to select another, N to duplicate, X to remove, C to recolor, and the arrows
to move across the floor. W and S adjust height. Plus and minus adjust size.
Use the brackets to scrub the camera path. U undoes an edit, R restores the
three original objects, and H toggles the key legend. F8 returns to Studio.

Every workshop opens in ANSI 16. Press B to toggle a CP437 inlay on the
selected column. T cycles through the supported cell tiers. At 80 columns
or wider, V compares the ANSI view with an enhanced view of the same scene.
Use T in that view to switch enhancements. Press A at 80×18 or larger to
compare every permitted view. P selects a web pixel region when available.
L cycles dusk, day and night. U also undoes lighting changes. All panes
use the same camera and scene. A compact window returns to one view.

The workshop holds up to 12 objects in the caller's session. Closing it discards
the layout. To reuse a layout in an application, copy the coordinates, scale and
ink values into the example's initial list. The [scene API](scene3d.md) also
accepts mesh data and supports rendering a camera move into a cutscene.

## Test a platformer route

Open **Lantern Run** in the samples gallery. Its Tests command runs a bounded search, then plays the successful directions from a fresh spawn. In Live, press **V** to watch that input sequence or **R** to take over from the start. Reach the lantern with the arrows, **Z** to jump and **X** to dash.

See [level verification](levels.md) for the reusable solver and route format. A search that exhausts its budget leaves the level unresolved.
