# Developing a TAF app

[Choose a starter](#start-a-project) · [Write an entry](#write-an-entry) · [Use the preview](#preview-controls) · [Inspect components](#inspect-jsx-components) · [Verify the checkout](#verify-a-checkout)

Follow the [setup instructions](../README.md#run-night-harbor) to install the tools in the TAF repository. The commands below use two folders. Run `npm run create` in **TAF**. Run your app’s commands inside **the new project**.

## Choose a runtime

For a small terminal app, start with one of these templates from the experimental SDK checkout. The checkout needs `npm ci --ignore-scripts` once for its build tools.

```sh
npm run create -- ../hello --template minimal
npm run create -- ../counter-ui --template ui
```

**Minimal** uses the core profile for text output and a key read. **UI** adds widgets, focus and state. Both starters keep a small, offline runtime archive in `vendor/`. Run `npm start` in the generated directory. For these two starters, `npm run dev` watches files and restarts the terminal app. The original Basic starter remains the default for the SDK's browser preview workflow.

### Ship one file

For a local JavaScript app, run the SDK from the project folder. This example assumes the checkout is named `TAF`.

```sh
cd ../hello
node ../TAF/src/dev/cli.js build --standalone --json
node dist/terminal.mjs
```

Ship just `dist/terminal.mjs` to a machine with Node. The builder bundles `src/start.js` or supplies a terminal host for an app with only `src/app.js`. It uses esbuild from the project or the SDK and includes the TAF license. For apps that read external data, use native add-ons, launch workers or load modules by computed paths, supply those resources separately and test on a clean machine. The builder follows statically resolvable imports.

For an installed host, provide the app entry and its own assets. The host supplies a matching TAF runtime. In a JSX or TSX project, `npm run package` creates an app archive without the SDK. Check its imports before choosing the host profile. The [web exporter](web.md) embeds its browser host and app into a single HTML page.

### Provision a shared package

Run these commands from TAF. Each destination must be new and its parent must already exist.

```sh
node src/dev/cli.js runtime ../runtime-core
node src/dev/cli.js runtime ../runtime-ui --profile ui --json
node src/dev/cli.js runtime ../runtime-game --profile ui --feature game --feature graphics --feature physics/2d
```

| Profile | Included API |
| --- | --- |
| `core` | `@lowtolerance/taf/core`, screen, capabilities, session, runtime, memory and stdio transports |
| `ui` | Core plus `@lowtolerance/taf/ui`, JSX, widgets, layout, focus and state |
| `web` | UI plus the browser host, page rendering, touch, input and MIDI support |
| `full` | All runtime entry points including the original root API, without SDK tools, tests, examples or docs |

In UI and web packages, the root import resolves to the UI subset. Core has no root export. Existing applications using broader root imports can use the full profile. `@lowtolerance/taf/ui` omits the fixed-step game loop. For simulation, add `--feature game` and import `runView` from `@lowtolerance/taf/ui/view`. Existing SDK and full-package root imports still support simulation.

Each `--feature` selects a public subpath such as `graphics`, `audio`, `3d`, `term/ansi` or `transport/ssh`. Use `voxel` for `voxel/world`. `physics/2d` and `physics/3d` each declare one optional solver. `physics` enables both entry points. Provision external engines and providers separately when required. Development and testing entry points belong to the SDK.

The command writes an ordinary private Node package containing the selected modules, their dependencies, type declarations and license. The JSON report lists its exports, file count and uncompressed size. Use the directory as the input to a host's runtime installer, or run `npm pack --offline --ignore-scripts` inside it for local distribution. Keep different snapshots in separate directories. Multiple builds may share a version string, so pin the exact runtime by digest when hosting.

### Check size and dependencies

Run `npm run check:bundle-size` in the SDK for the size table or append `-- --json` for data. The same gate runs during verification. It builds real starters and checks the compressed hosted archive, installed profile sizes, raw Node and HTML sizes, and their gzip sizes. It also checks which modules contributed code. For example, even a small game dependency fails the UI counter check. Review changes to the limits in `scripts/check-bundle-size.mjs` alongside the measured output.

## Start a project

For a TypeScript project, follow the [Set List walkthrough](../README.md#build-your-first-app).

For JavaScript, choose one command below. The first creates a counter with JSX, a syntax for writing the layout inside your JavaScript. The second builds a counter in plain JavaScript. The last two start with an animated landscape or a bulletin reader. Each command creates a folder next to TAF and leaves existing folders untouched.

```sh
npm run create -- ../counter-jsx --template jsx
npm run create -- ../counter
npm run create -- ../landscape --template horizon
npm run create -- ../bulletins --template reader
```

In the new project, run `npm run dev` for the browser or `npm start` in an interactive terminal. Both call the same exported function. In the counter, press Enter to increment, then Tab and Enter to quit. In Horizon, try the arrow keys, Space and H.

### What each starter includes

- **Basic** is the default. Edit the counter in `src/app.js`.
- **JSX** splits the counter between `src/app.jsx` and `src/Counter.jsx`.
- **TSX** puts Set List in `src/app.tsx` and its cues in `src/cues.ts`.
- **Horizon** draws an animated landscape in `src/app.js`.
- **Reader** adds a command menu, plain text mode, an app descriptor and an automated test to the JavaScript starter. See [Build from the reader starter](#build-from-the-reader-starter).

Basic, Horizon and Reader can install offline. JSX and TSX both use the TypeScript compiler during development. If it’s missing from your npm cache, npm downloads it.

The project includes a copy of this TAF version in `vendor/`. Keep that archive and `package-lock.json` with your source. After moving the folder, use `npm ci`. Changes to the original checkout do not update your copy. The framework has no runtime dependencies and npm registry publishing is disabled.

To use a local build in an existing project, run `npm install ../TAF` or build a local archive with `npm pack --ignore-scripts` in TAF and install the resulting file from your project directory. Run `npx --no-install taf --help` there or use `taf` directly inside npm scripts.

<details>
<summary><strong>Run a JavaScript menu in one file</strong></summary>

Save this as `menu.mjs` in the TAF folder or a generated project. Run `node menu.mjs` in an interactive terminal.

```js
import { run, createElement as h, Panel, Menu } from '@lowtolerance/taf'

let count = 0
await run(({ exit }) =>
  h(Panel, { title: 'Counter', center: true, w: 26 },
    h(Menu, { items: [
      { label: 'Increment (' + count + ')', action: () => { count++ } },
      { label: 'Quit', action: () => exit() }
    ] }))
)
```

Press **Enter** to increment, then **↓** and **Enter** to quit. This script owns one local terminal. In an app serving multiple people, keep `count` inside the function that starts each session.

</details>

## Compose a JSX app

Open `src/app.jsx` in the generated JSX project. The application renders `<CounterApp />` inside `runView`. Each mounted instance calls `useState(0)` to keep its own count. Choosing Increment calls `setCount(n => n + 1)` and schedules a redraw. Open two preview tabs and increment one to see how each session keeps its own state.

The `Counter` component in `src/Counter.jsx` receives `value`, `onIncrement` and `onQuit` as props. To reuse it, pass a different pair of callbacks from the parent. Each instance gets its own place in the focus order.

The live loader and compiled entry both use `import { Counter } from './Counter.js'`. In JSX and TSX files a missing relative `.js` import resolves to a sibling `.jsx`, then `.tsx`, then `.ts`. A real `.js` file takes priority. The starter builds to a separate `dist` folder and checks props under strict TypeScript settings.

Run `npm test` in the generated project to build `dist/app.js` and run `src/check.mjs` against it. Byte and cell sessions increment, resize and exit at one. A compact session clicks the rendered button. Use `npm run build` for compilation alone.

For an example with multiple components, see [the friends panel](../examples/animation/app.jsx). A `Friend` renders one row and `FriendsPanel` groups the rows inside a timeline. The toggle sits outside the timeline and stays usable during a wipe.

Run `npm run animation` from the framework checkout to try the compiled example. Press Enter or click the toggle, switch motion with M, and shrink the view below 48 columns. The compact version keeps the handles and online status. Use `npm run build:jsx` after editing the example. CI checks that the generated JavaScript matches its source.

For your own app, keep the entry point in JSX or TSX when using the live loader. Use the [automatic JSX transform](views.md#try-a-view) to compile source for distribution. Start the generated entry with `npx --no-install taf start dist/app.js`. The runtime needs no JSX compiler. For a JavaScript host that imports a JSX component, precompile the components before loading the host.

The generated JSX counter includes a preview descriptor. Run `npx --no-install taf check --target 1.4.0` in the project, then `npm run package` to produce a local archive from current compiler output. Use the [package commands](package-cli.md) with a separate 1.4.0 store and [bind the approved entry](packages.md#launch-for-one-caller) at the host.

## Inspect JSX components

In the generated project, run `npm run dev -- --inspect`. The **JSX inspector** appears beside the preview on wide screens and below it on smaller screens. The first row shows `CounterApp` with its `useState` hook. The indented `Counter` row shows the child. Press Tab in the terminal to move from Increment to Quit. The focus indicator changes from 1 of 2 to 2 of 2.

The live JSX and TSX loader includes the file name, line and column of the JSX element that created each component. Compiled JavaScript can omit these locations. In a checkout, try `node src/dev/cli.js dev examples/animation/app.jsx --inspect`. For a terminal session in the generated project, run `npm start -- --inspect` and quit the app normally. The CLI prints the last report to standard error after restoring your terminal.

Run `npm run harbor:web` to try the [animation inspector](animation.md#inspect-and-qualify). Each timeline gets a numbered slot, independent playback controls and timing metrics. The terminal inspector prints a final summary of channel costs and skipped frames.

For event routing, frame costs, selected synthetic state and JSON downloads, try [session diagnostics](sdk.md#debug-a-session) with `--debug`.

Basic inspection (`--inspect`) is off by default. Browser inspection runs on loopback only. Each tab receives its own report with the rendered frame. It shows up to 32 components, 12 indentation levels and eight hook names per component. Reports omit props, keys, widget IDs, state values, typed input, screen text and directory paths. The preview still displays the application's normal output. Use trusted local apps and disposable test data.

For a headless test, call `view.inspect()` after `view.draw(...)`, or pass `onInspect(snapshot)` in the options for `createView` or `runView`. Each snapshot contains `components` in render order, `focusCount` and a zero-based `focusIndex` (`-1` with no focus). A component includes its name, depth, hook names and optional source location. The programmatic API preserves source paths supplied by the JSX compiler. Keep those paths local when writing your own reports.

## Inspect responsive layouts

From the source checkout, run `node src/dev/cli.js dev examples/workbench/app.jsx --inspect --size 40x14`.
The terminal size menu includes 40×14, 80×25, 132×43, 160×50 and 240×80. To check a breakpoint
one cell at a time, start the preview with a custom size such as `--size 63x19`. It stays in the
menu for that server. Switching sizes sends resize events to the current session. **Auto fit**
tracks changes in the available canvas area. While an input request is in flight the browser
combines consecutive pending resize reports, keeping the latest dimensions. An intervening key,
pointer or other input always separates the reports.

In **Layout**, choose a region to see its allocated width × height, zero-based column and row,
and active breakpoint names. A **!** marks overflow. The X and Y indicators distinguish width
and height issues. Turn on **Highlight region** for a cyan outline that turns amber on overflow.
The outline clips to the viewport and passes clicks and drags through to the application.
The saved PNG contains only terminal output.

The terminal inspector (`taf start … --inspect`) lists the same regions in its final report.
Responsive views report up to 128 entries in `view.inspect().layout`. Region numbers refer to
the current frame only. Use static names for breakpoints because they appear in diagnostics.
Keep customer data out of those names.

## Build from the reader starter

If you already created `bulletins`, open its folder and start at `npm test`. Otherwise, run all four commands from the TAF folder.

```sh
npm run create -- ../bulletins --template reader
cd ../bulletins
npm test
npm run dev
```

The test prints `example.reader@0.1.0` and checks menu navigation, shortcuts, plain mode and resize recovery in memory. Open the printed preview URL or use `npm start` in an interactive terminal. Try the arrow keys and Enter, **N** to advance, **P** for text mode, and **Q** to exit. Below 32×12, resize to continue or press Q to quit.

Edit `posts` in `src/app.js`. When changing titles, update the matching expectations in `src/check.mjs` and run `npm test` again. The test waits for the session to finish dispatching queued keys before inspecting the screen. This keeps it reliable when a view yields between events.

The JavaScript entry and test carry types through JSDoc and the installed package declarations. If your project already has TypeScript and Node type declarations, you can run a strict check in the generated folder.

```sh
npx --no-install tsc --allowJs --checkJs --strict --noEmit --target ES2022 --module NodeNext --types node src/app.js src/check.mjs
```

This check is optional. The generated `npm test` works offline without a compiler. The framework's `npm run check:package` also typechecks the generated files against a freshly installed archive.

The menu and hints use one command registry. Let the view handle editing and dialogs before shortcuts. Build the registry once per invocation and supply the current abort signal. The menu binds IDs at render time and checks availability again before running an action.

```js
import {createElement as h} from '@lowtolerance/taf';
import {createCommands} from '@lowtolerance/taf/ui/commands';
import {CommandMenu,commandHints} from '@lowtolerance/taf/ui/command-menu';

function actions(signal, next) {
  const commands = createCommands([
    {id:'reader.next', key:'n', label:'Next post', run:next},
  ], {signal});
  return {
    menu:()=>h(CommandMenu,{commands,id:'actions',accessibleLabel:'Actions'}),
    hints:()=>commandHints(commands).join('  '),
    onKey:async ({key})=>{ await commands.dispatch(key); },
  };
}
```

Supply `onKey` to the owning view. Plain hints include only commands with shortcuts. For virtual character events, send `{name:'char',ch:'n',alt:true}` or `ctrl:true` when the modifier is held. The registry ignores modified shortcuts. A plain `N` and `n` invoke the same command. Omit sensitive content from labels. Menu clicks require an opted-in pointer controller.

Run `npx --no-install taf check [path]` against a local descriptor. The default is `taf.json`. The check parses up to 8 KiB of UTF-8, validates schema 1 against target 1.3.0 and prints the ID, version and required services. It never imports app code. It cannot confirm an installed entry, dependency graph or host grants. Choose your own app ID and bind the symbolic entry at the trusted host before deployment. See [host services](foundations.md).

| Check failure | What to change |
| --- | --- |
| Missing manifest | Run the check beside `taf.json` or pass its path explicitly. |
| Invalid id | Use a namespaced lowercase ID such as `club.bulletins`. |
| Invalid entry | Use a symbolic entry such as `reader`. Supply the file path to `taf dev` or `taf start` separately. |
| Incompatible taf range | The checker targets `1.3.0`. Set `taf` according to the APIs the app requires. |

## Write an entry

Export a function that accepts a TAF application view. A minimal `src/app.js` can use the [widget runtime](widgets.md).

```js
import { runView, createElement as h, Panel, Button } from '@lowtolerance/taf'

export default function app(ui) {
  return runView(ui, ({exit}) =>
    h(Panel, {title:'Hello', center:true, w:30, padding:1},
      h(Button, {onActivate:() => exit()}, 'Close')))
}
```

The CLI owns the terminal session. Use `runView(ui, render)` or draw to `ui.screen`, call `ui.flush()` and await `ui.key()` in a loop. A top-level call to `run()` opens its own terminal and is unsuitable for a preview entry. To use a named export, run the CLI with `--export`.

```sh
node src/dev/cli.js dev examples/logbook/app.js --export logbook --port 3100
node src/dev/cli.js start examples/logbook/app.js --export logbook
```

For a `.jsx` or `.tsx` entry, the CLI uses the project's TypeScript installation for the automatic TAF JSX transform. Include file extensions on local imports. This is a per-file transform without type checking. The gallery uses the checked-in JavaScript versions. To edit one of the bundled JSX apps directly, run `npm ci` in the checkout, then `node src/dev/cli.js dev examples/logbook/app.jsx --export logbook`. See [the JSX guide](views.md) for the build workflow.

## Preview controls

Click the terminal to send keys to the app. The buttons below it send the same keys. Touch devices also show **Type** for text input. Some browsers reserve keyboard combinations, so the preview toolbar also provides buttons.

| Control | Action |
| --- | --- |
| Tab or Shift+Tab | Move focus in the app |
| Shift+Escape | Return keyboard focus to the browser toolbar |
| Size menu | Send a resize event or fit the grid to the window |
| Ctrl+Shift+F | Expand or restore the preview |
| Ctrl+Shift+R | Restart with a fresh session |
| Camera | Download the visible terminal as a PNG |
| Run again | Restart an exited or failed app |

Every browser tab has an independent TAF session and worker. The browser renders the cell grid including wide characters, colors, attributes and cursor. Font metrics and the palette may differ from your terminal. Test real terminal input and encoding with `npm start`.

## Live reload and safety

By default, saving JavaScript, JSX, TypeScript, TSX or JSON under the working directory restarts all connected app workers. This reloads imported modules and clears in-memory data. The server ignores hidden paths, `node_modules`, `vendor` and `dist`. Launch from the project root so your edited files are watched. After a syntax error, fix the file and save again. The same page will resume. Use `npm run dev -- --no-watch` for manual restarts.

In a generated JSX or TSX project, use `npm run dev:hot` for [state-preserving preview](sdk.md#state-preserving-preview). Each tab can keep its own compatible state, drafts and focus across saves. Use trusted synthetic inputs because a staged worker can execute setup and effects even when an update fails.

The server runs trusted Node.js code with access to your files and environment. Workers isolate in-memory sessions. Your code can still share files and external services. Keep development data disposable. Browser input selects a registered app and sends key and resize events. The preview accepts up to eight sessions, each between 20×8 and 240×80 cells.

Use `npm run dev -- --port 3100` if the default port is busy. The server binds to loopback by default. Use `--host 0.0.0.0` only in a trusted environment with access controls. The development server provides no authentication or TLS. For deployed services, use [a host-supplied transport](session-guide.md#connect-a-caller).

## Try a feature in the examples

Start each exercise in the **TAF repository**. Stop each preview with **Ctrl+C** before launching another.

### Try the reading view

Run `npm run catalog:web -- --locale es` or start a local project with `npx --no-install taf dev src/app.jsx --reader`. Press Shift+Esc to move from the canvas to the text pane and Esc to return. Check the focus, selected row and announcements against your [JSX labels](semantics.md). Use `taf start src/app.jsx --plain` for terminal text and Ctrl+L to repeat the page. See [localization](localization.md) and [translation checks](translation-tools.md) for language packs and narrow layouts.

### Try tracker playback

Run `npm run soundcheck:web` and press **P** before enabling **Sound**. The position advances in silence. Listen for the test pulse when you opt in. Use **M** to mute, **T** to trigger an effect and **S** to stop. See [optional audio and JSX](audio.md) for the terminal, tracker formats and host API.

### Try the mouse

Choose Checklist in the [example gallery](gallery.md#open-the-gallery). Click a tab, use the wheel over the task list, then click a task and choose Toggle. Click New task to focus the editor. The same actions work from the keyboard. The basic and JSX counter starters and the reader menu also opt in.

For an explicit terminal protocol, run `node src/dev/cli.js start examples/reader/app.js --mouse sgr` in the checkout. Try `legacy` for a client that sends three-byte reports or `none` for keyboard-only operation. See [host settings and the event API](widgets.md#enable-mouse-input).

### Use the optional component kit

From the source checkout, run `npm run kit:web` for the JSX field guide or `npm run kit` for its compiled terminal entry. Open Components in the index, choose a chapter, drag the divider and use F10 to open the menu. The separate `@lowtolerance/taf-kit` package supplies `MenuBar`, `TreeView`, `SplitPane` and `DocumentView`. See the [Kit guide](../packages/kit/README.md) in the checkout for installation and examples.

When a full-screen renderer returns the same immutable tree repeatedly during a burst, it can request `{coalesceFrames:true, reuseTree:true}`. TAF dispatches every input and skips mounting that identical object only on intermediate coalesced frames. Every presentation, replacement tree and resize still mounts. Office uses this for rapid typing. Leave reuse off for stateful widgets, mutable frames or components whose handlers, layout or focus targets can change without a new tree.

### Stepdeck

In the framework checkout, run `npm run stepdeck:web` and open the local URL. For a terminal, use `npm run stepdeck`. The [JSX app](../examples/stepdeck/app.jsx) runs on a 40×16 grid and enlarges pads on wider or taller screens. Its four patterns are private to the current visit.

1. Choose **Play** or press P. The asterisk marks the current sixteenth note. Browser sound starts off. Use the toolbar's **Sound** button to opt into [preview effects](foundations.md#browser-preview-audio).
2. Click a pad, or move with the arrows and press Enter. An `x` is a hit and a dot is a rest. Turn a hit on while stopped to audition it. Use M or **Mute** for the selected row. Use +, - or the wheel over the grid to adjust tempo from 40 to 200 BPM.
3. Press Shift+Tab from the pads to edit the pattern name. F2 opens the bank even while typing. Escape cancels the chooser and returns to the same field. Enter in the field returns to the pads. Use **Bank** to pick a different pattern and **Clear** to erase the selected pattern's hits after confirmation.
4. Choose **Stats** for the frame count, recent 95th percentile draw time and completed bank visits. Use **Exit** or Escape to return the bank, slot, tempo and mute flags to the host. The CLI discards the result.

The parent stops the [clock](../examples/stepdeck/clock.js) before a confirmation or child visit, when the layout becomes too small and on exit. It stops only voices it owns. A late timer advances directly to the current step. Browser cues follow the host over the preview connection, so timing depends on the event loop and network latency.

The pattern chooser receives a copy of the names and the selected index. `ui.push` gives it exclusive input and an empty service set. It returns the chosen index or `undefined` on cancellation. The parent keeps the editable patterns and grid cursor. See `test/ui/stepdeck.test.js` in the source checkout for cancellation, resize, teardown and per-session state.

## Verify a checkout

Install the compiler, provider libraries and type declarations, then run all checks from the TAF root.

```sh
npm ci
npm run verify
```

To rerun a single stage, use the corresponding command.

| Command | Coverage |
| --- | --- |
| `npm test` | In-memory applications, rendering, keyboard input, host adapters and SQLite where supported |
| `node scripts/check-workbench.mjs` | [200 simulated JSX sessions](workbench.md#check-caller-isolation) with CP437 and cell input |
| `npm run check:jsx` | Generated examples match the JSX source |
| `npm run check:dev` | Temporary loopback server, tab isolation, input, reload, error recovery and SQLite uploads where supported |
| `npm run check:clients` | SSH, Telnet and WebSocket sessions on loopback, with rendering, input, nested dialogs and resize checked in xterm.js |
| `npm run check:package` | Offline archive install, declared exports, strict TypeScript consumer, CLI and a portable generated starter |
| `npm run check:w10` | Portable client checks, three matched short 200-caller runs and the external app rehearsal |
| `npm run check:archives` | Build private packages and install the external consumer in a disposable project |

Run `npm run kit:setup` and `npm run audio:setup` when starting from a fresh checkout and running only the W10 checks. For the longer comparison, use [the release guide](release.md#run-the-w10-checks). The archive check only keeps build outputs when given an explicit empty destination.

## Inspect frame times and app lifetimes

Use `createViewDiagnostics` when a view feels slow or a child app appears to keep running after return. Create one monitor for each session under test. Wrap the entry functions you want to count with `track` and pass `onFrame` to the views you want to measure. Unwrapped children remain independent. The monitor never installs an input listener, opens a timer or logs a report.

This example runs a child in memory. Save it as `inspect.mjs` beside your installed package and run `node inspect.mjs`.

```js
import { createElement as h, runView } from '@lowtolerance/taf'
import { createViewDiagnostics } from '@lowtolerance/taf/ui/diagnostics'
import { runApp } from '@lowtolerance/taf/runtime'
import { TerminalSession } from '@lowtolerance/taf/session'
import { MemoryTransport } from '@lowtolerance/taf/transport/memory'

const stats = createViewDiagnostics({capacity:120})
const wire = new MemoryTransport({cells:true})
const session = new TerminalSession(wire)
const child = stats.track(ui => runView(ui, ({exit}) =>
  h('button', {onActivate:() => exit()}, 'Close'),
  {onFrame:stats.onFrame}))
const parent = stats.track(ui => ui.push(child))

try {
  const done = runApp(session, parent)
  wire.send({name:'enter'})
  await done
  console.log(stats.snapshot())
} finally {
  session.close()
}
```

Expect `started` and `completed` to equal 2 and `active` to return to 0. A parent waiting on a child still counts as active. If the app's signal is aborted when the wrapper settles, the exit counts as `cancelled`. Other thrown errors count as `failed` and propagate to the host. Each snapshot contains numbers only. The monitor discards keys, identifiers, screen contents, results and error messages.

`frames` counts measured draws, including intermediate frames whose flush was skipped (`coalesced`). `yieldDue` counts frames where the dispatch budget called for a yield. These totals cover the monitor's lifetime. `sampled`, `p95Ms` and `maxMs` cover the most recent durations, up to `capacity` (1–4096, default 120). Both timings are zero before the first sample. Query snapshots outside the frame callback because each query sorts a copy of the recent samples.

Frame duration includes synchronous layout, drawing and flush work. For queue depth, backpressure and input-to-flush measurements, use the separate [session diagnostics](widgets.md#measuring-responsiveness).
