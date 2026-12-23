# Developing a TAF app

Use Node.js 22.5 or newer and npm. Run `npm run dev` in a TAF checkout to explore [SQLite Browser](sqlite.md), Horizon, Signal Atlas, Logbook, Checklist and TinyCode. Open the URL printed by the command. The default is [http://127.0.0.1:3000](http://127.0.0.1:3000). Stop the server with Ctrl+C.

### Try the mouse

Choose Checklist in the browser preview. Click a tab, use the wheel over the task list, then click a task and choose Toggle. Click New task to focus the editor. The same actions work from the keyboard. The basic and JSX counter starters and the reader menu also opt in.

For an explicit terminal protocol, run `node src/dev/cli.js start examples/reader/app.js --mouse sgr` in the checkout. Try `legacy` for a client that sends three-byte reports or `none` for keyboard-only operation. See [host settings and the event API](widgets.md#enable-mouse-input).

## Start a project

For a new component-based UI, start with the JSX counter. From the checkout, choose one of these commands. Each creates a new directory under an existing parent and installs the project. An existing destination is left untouched.

```sh
npm run create -- ../counter-jsx --template jsx
npm run create -- ../counter
npm run create -- ../landscape --template horizon
npm run create -- ../bulletins --template reader
```

In the new project, run `npm run dev` for the browser or `npm start` in an interactive terminal. Both call the same exported function. In the counter, press Enter to increment, then Tab and Enter to quit. In Horizon, try the arrow keys, Space and H.

| Template | Entry | Requirements |
| --- | --- | --- |
| `basic` (default) | `src/app.js` | Plain JavaScript, offline install |
| `jsx` | `src/app.jsx` | TypeScript as a development dependency, downloaded if absent from the npm cache |
| `horizon` | `src/app.js` | Animated cell drawing, offline install |
| `reader` | `src/app.js` | Command menu, plain mode, an app descriptor and a headless test, offline install |

The project includes a copy of this TAF version in `vendor/`. Keep that archive and `package-lock.json` with your source. After moving the folder, use `npm ci`. Changes to the original checkout do not update your copy. The framework has no runtime dependencies and npm registry publishing is disabled.

To use a local build in an existing project, run `npm install ../TAF` or install the [release archive](release.md#install-the-release). Run `npx --no-install taf --help` there or use `taf` directly inside npm scripts.

## Compose a JSX app

Open `src/app.jsx` in the generated JSX project. Keep the counter in the exported application function so every session owns its state. Move the repeated view into a function component that receives values and callbacks as props. For an example with multiple components, see [the friends panel](../examples/animation/app.jsx). A `Friend` renders one row and `FriendsPanel` groups the rows inside a timeline. The toggle sits outside the timeline and stays usable during a wipe.

Run `npm run animation` from the framework checkout to try the compiled example. Press Enter or click the toggle, switch motion with M, and shrink the view below 48 columns. The compact version keeps the handles and online status. Use `npm run build:jsx` after editing the example. CI checks that the generated JavaScript matches its source.

For your own app, keep the entry point in JSX or TSX when using the live loader. Use the [automatic JSX transform](views.md#try-a-view) to compile source for distribution. Start the generated entry with `npx --no-install taf start dist/app.js`. The runtime needs no JSX compiler. For a JavaScript host that imports a JSX component, precompile the components before loading the host.

## Build from the reader starter

From a 1.3 development checkout, choose a new project directory and run the generated test before editing the app.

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
| Incompatible taf range | The development checker targets `1.3.0`. The development package is a prerelease. Set `taf` according to the APIs the app requires. |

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

Saving JavaScript, JSX, TypeScript, TSX or JSON under the working directory restarts all connected app workers. This reloads imported modules and clears in-memory data. The server ignores hidden paths, `node_modules`, `vendor` and `dist`. Launch from the project root so your edited files are watched. After a syntax error, fix the file and save again. The same page will resume. Use `npm run dev -- --no-watch` for manual restarts.

The server runs trusted Node.js code with access to your files and environment. Workers isolate in-memory sessions. Your code can still share files and external services. Keep development data disposable. Browser input selects a registered app and sends key and resize events. The preview accepts up to eight sessions, each between 20×8 and 180×60 cells.

Use `npm run dev -- --port 3100` if the default port is busy. The server binds to loopback by default. Use `--host 0.0.0.0` only in a trusted environment with access controls. The development server provides no authentication or TLS. For deployed services, use [a host-supplied transport](../README.md#host-supplied-network-transports).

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
| `npm run check:jsx` | Generated examples match the JSX source |
| `npm run check:dev` | Temporary loopback server, tab isolation, input, reload, error recovery and SQLite uploads where supported |
| `npm run check:clients` | SSH, Telnet and WebSocket sessions on loopback, with rendering, input, nested dialogs and resize checked in xterm.js |
| `npm run check:package` | Offline archive install, declared exports, strict TypeScript consumer, CLI and a portable generated starter |
