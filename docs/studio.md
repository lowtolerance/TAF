# TAF Studio

Studio is a keyboard-first TAF application for exploring examples and working on trusted local projects. It uses the same published entry points, editor, layers, input dispatcher and developer tools as an independent app. See the [view](../examples/studio/app.jsx), [project host](../examples/studio/project.js), [simulator](../examples/studio/preview.js) and [inspector](../examples/studio/inspect.js).

## Try a sample

After `npm ci --ignore-scripts` in the checkout, run `npm run studio` in a terminal or `npm run studio:web` for a loopback browser preview. These two commands and the public gallery expose only three bundled samples. For a local project, explicitly select its directory at startup as described below. Start at 80×25 or larger. A compact layout works down to 40×12. Use `npm run studio -- --plain` for plain output.

1. Press **Enter** in Preview to turn Light Table from dawn to night. Press **C** to repeat the interaction on the ANSI16/CP437 profile.
2. Press **3** to check the focused button, JSX tree and layer geometry. **4** follows the Enter event through activation. **5** shows the frame budget, transport and cleanup counters. Scroll with arrows, Page Up, Page Down, Home or End.
3. Press **L** to launch a fresh live session. The app now owns the keys. Try **N** or **Enter**. Press **F8** then **Q** to stop the child and open its last frame in the inspector. **2** returns to the separate simulated run.
4. Use **1** then **Enter** to read the JSX. Press **Esc** to return. **G** cycles through Workbench, Night Harbor and Light Table. **T** exercises the selected sample on both profiles.
5. **A** opens the installed component reference. Select a component with the arrows and Enter. **?** shows the keyboard guide. **Q** quits from the main view.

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
the entry when the capture settles. It yields between batches of eight previews
and falls back to separate captures beyond 32 simultaneous groups or 256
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

Press G eight times from Light Table for [Game and cutscene](declarative.md#c6-games-and-cutscenes). Enter launches, arrows steer toward the star, R replays and Q exits.
