# TAF Studio

Studio keeps 1.4.0 for compatible projects and checks 1.5.0 when the manifest requires it. For an application using 1.5 APIs, declare `"taf": "^1.5.0"`, pass `--target 1.5.0` in CLI validation and packaging, and use a new store for this target. Existing templates retain their minimum target.

Studio is a keyboard-first TAF application for exploring examples and working on trusted local projects. It uses the same published entry points, editor, layers, input dispatcher and developer tools as an independent app. See the [view](../examples/studio/app.jsx), [project host](../examples/studio/project.js), [simulator](../examples/studio/preview.js) and [inspector](../examples/studio/inspect.js).

## Try a sample

After `npm ci --ignore-scripts` in the checkout, run `npm run studio` in a terminal or `npm run studio:web` for a loopback browser preview. The browser and gallery expose only three bundled samples. They accept no project folder, source writes or external code choices. Start at 80×25 or larger. A compact layout works down to 40×12. Use `npm run studio -- --plain` for plain output.

1. Press **Enter** in Preview to turn Light Table from dawn to night. Press **C** to repeat the interaction on the ANSI16/CP437 profile.
2. Press **3** to check the focused button, JSX tree and layer geometry. **4** follows the Enter event through activation. **5** shows the frame budget, transport and cleanup counters. Scroll with arrows, Page Up, Page Down, Home or End.
3. Press **L** to launch a fresh live session. The app now owns the keys. Try **N** or **Enter**. **Esc** stops the child and opens its last frame in the inspector. **2** returns to the separate simulated run.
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

### Repair a real error

1. Open the generated TSX project with both grants. In **1 Files**, select `src/cues.ts` and press Enter. Change the quoted cue `'Verse'` to the number `5`. Save with **F2** or **Ctrl+S**, then **Esc**. Tab also reaches Save. Ctrl+Z and Ctrl+Y undo and redo during this editor session.
2. Press **B** and choose Run with **Tab**, **Enter**. Build, test and package confirmations start on Cancel. Select **Enter** on the diagnostic report to jump to the first local compiler location. TypeScript columns count UTF-16 units. The [editor](data-entry.md#open-a-file-at-a-source-location) maps them to visible graphemes.
3. Delete the number, type `'Verse'`, save and return. Press **2**, **Enter**, **3**. Look for Verse and `state[0] = 1`. The project explicitly opts that numeric hook into debugging. Arbitrary component data and input values are excluded.
4. Run **T** to build and test. Return with Esc. Run **K** for [local qualification](agents.md), including compilation, project tests, reduced-motion ANSI and web captures and packaging. Check the archive name and SHA-256. This uses the selected size, a fresh startup and no extra assets or input script. Use the CLI for named assets and trace replay. An existing different archive at the same version blocks replacement. No installation, upload or activation occurs.

A failed save keeps the draft open. Esc requests confirmation before discarding unsaved text. Save conflicts require reviewing and reopening the latest revision. Copy any edits you need to keep before discarding a conflicted draft. There is no automatic recovery after a disconnect. Reopen Studio to refresh the project file list. Build and test operations occupy this local session until they finish.

## Simulator and live preview

| Key in Preview | Action |
| --- | --- |
| Enter, J, click | Send Enter, Tab or a primary click to the simulated app |
| Period, U, R | Advance the synthetic clock one second, undo one step or start over |
| C | Cycle web cells, classic ANSI16/CP437 bytes and modern UTF-8 bytes |
| Z | Cycle 40×14, 80×25 and 120×36 |
| M | Toggle reduced motion when the host allows full motion |
| F, arrows, Esc | Expand the frame, pan within a clipped frame and return |

Each step replays at most 32 operations from startup with seed 42. TAF's logical clock controls framework time. It cannot control native timers or third-party services. Changing the profile or dimensions reruns the same script, including absolute click coordinates. A failed step keeps the last successful capture. Press **R** after external source changes. Saving in Studio invalidates the previous capture. Use [checked hot reload](sdk.md#state-preserving-preview) separately for continuous file watching and compatible state transfer.

ANSI uses the byte path during capture. The on-screen projection maps the final logical glyphs, attributes, palette and last-cell policy for a classic client. The enclosing terminal can reduce colors further. Use capture wire bytes for protocol comparisons. The image in Studio is a simulation. Live mode uses an independent cell session sized to the available terminal, reserving one status row. It forwards keys, primary clicks and resize events while active. It does not expose the host's file access, raw transport or production services to the child as application grants.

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
- `openPreviewSession` waits up to 15 seconds for the first frame callback. It uses the existing development worker without starting a server. The callback can await presentation. Only one frame is in flight. Later draws coalesce until delivery. Use `key(input)`, `resize(cols,rows)` and `click(col,row,frame.pointerRevision)`. Check their boolean results for invalid, stale or over-capacity input. The window holds up to 128 pending messages. A click uses two. Sizes range from 20×8 to 240×80. Use `finished` to observe exit or failure and always await `close()`. Startup errors reject the opening promise. Runtime failures return an error through `finished`.
- Resolve assets relative to the application module. Library calls use the host process working directory for relative filesystem I/O. The trusted terminal CLI switches to the selected project before execution. Keep debug values and rendered cells local to the developer.

Run `npm run check:sdk` for the installed repair exercise. `npm run bench:studio` runs 200 concurrent simulated Studio callers through the sample stepper, inspector, resize, exit and disconnect paths. It excludes simultaneous live workers, compiler jobs, physical devices and network latency.
