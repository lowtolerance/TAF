# Developing a TAF app

Use Node.js 22.5 or newer and npm. Run `npm run dev` in a TAF checkout to explore [SQLite Browser](sqlite.md), Horizon, Signal Atlas, Logbook, Checklist, TinyCode and Taillight. Open the URL printed by the command. The default is [http://127.0.0.1:3000](http://127.0.0.1:3000). Stop the server with Ctrl+C.

## Start a project

From the checkout, choose one of these commands. Each creates a new directory under an existing parent and installs the project. An existing destination is left untouched.

```sh
npm run create -- ../counter
npm run create -- ../counter-jsx --template jsx
npm run create -- ../landscape --template horizon
```

In the new project, run `npm run dev` for the browser or `npm start` in an interactive terminal. Both call the same exported function. In the counter, press Enter to increment, then Tab and Enter to quit. In Horizon, try the arrow keys, Space and H.

| Template | Entry | Requirements |
| --- | --- | --- |
| `basic` (default) | `src/app.js` | Plain JavaScript, offline install |
| `jsx` | `src/app.jsx` | TypeScript as a development dependency, downloaded if absent from the npm cache |
| `horizon` | `src/app.js` | Animated cell drawing, offline install |

The project includes a copy of this TAF version in `vendor/`. Keep that archive and `package-lock.json` with your source. After moving the folder, use `npm ci`. Changes to the original checkout do not update your copy. The framework has no runtime dependencies and npm registry publishing is disabled.

To use a local build in an existing project, run `npm install ../TAF` or install the [release archive](release.md#install-the-release). Run `npx --no-install taf --help` there or use `taf` directly inside npm scripts.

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
