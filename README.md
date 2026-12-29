# Textmode Application Framework

See the [1.2 live update guide](docs/live.md) for opt-in presentation reloads and application lifetimes.

Build keyboard-driven terminal applications with optional mouse input in JavaScript. TAF handles ANSI and CP437 rendering, input, resizing, sessions and nested applications. The same app can run on a local terminal, in memory or over a host-provided WebSocket, SSH or Telnet connection.

**TAF 1.6 development** includes [terminal discovery](docs/client-negotiation.md). Try `taf studio --detect` in a terminal or inspect the effective view with `capabilitiesFor(ui)`. Active queries are opt-in.

**Open [TAF Studio](docs/studio.md)** with `npm run studio` or `npm run studio:web` after setup. Step through a sample, inspect its components, follow an input and launch a live preview. Open a local project read-only with `npm run studio -- ../set-list`. Grant source saves and trusted execution separately. Run a trusted project in the loopback browser with `npm run studio -- ../set-list --web --trust-project`. In Live, **F8** opens playback and inspection controls. **Esc** goes to the app.

**Try the Light Table demo** with `npm run light-table:web` or `npm run light-table` after setup. **N** changes the light and **M** switches between walking and a still frame. See [JSX layers, brushes and half-block graphics](docs/graphics.md) and [optional fullscreen Sixel and Kitty output](docs/bitmap.md). Traditional terminals keep the text path.

**TAF 1.6.0-dev.1** starts with [a complete local workflow](docs/sdk.md). Run `npm ci`, then `npm run create -- ../set-list --template tsx`. Inside the new folder, try `npm run dev -- --inspect --reader` or `npm run --silent capture -- --profile ansi --key enter`. Try [offline API discovery and qualification](docs/agents.md) with `npm run --silent api -- --component button --json` and `npm run --silent qualify -- --key enter --json` to test both profiles and package the result. [Review package contents and permission changes](docs/package-cli.md#plan-a-change-before-approving-it) before installing. Try `npm run dev:hot -- --debug` to [follow an input to its component and frame](docs/sdk.md#debug-a-session). Use [record and replay](docs/sdk.md#record-and-replay) to pinpoint visual, focus or input regressions. See [the 1.5 audit and release gates](docs/roadmap-1.5.md).

The [1.5 release candidate](docs/release.md) combines 1.3 foundations and Office, 1.4 responsive JSX, animation and audio, and 1.5 tooling, security, navigation and graphics. The stable release remains 1.2.0. TAF ships as an ES module package with TypeScript declarations and zero runtime dependencies. The framework supports Node.js 22.5 and newer. Use Node.js 24.22 or newer for the full SQLite Browser.

**Resize a live workspace.** After `npm ci`, run `npm run workspace:web` to try [Liner Notes](packages/kit/example/workspace.jsx). Type a draft at 40×14, switch to 80×25 and drag the divider. At 132×43 you can browse other records while editing. [Responsive JSX](docs/responsive.md) covers container queries, breakpoints, wrapping and state. See the [200-caller results](docs/responsive-qualification.md) for the simulated workload and its limits.

**Take the night watch.** After `npm ci`, run `npm run harbor:web` for [Night Harbor](examples/harbor/app.jsx) with the [animation inspector](docs/animation.md). Press **D** for dawn, **P** to pause and the arrow keys to step through the moving beam. Try `npm run harbor` in a terminal or add `-- --plain` for a text session.

**Export a web page.** Run `npx --no-install taf build --web` in a project with esbuild installed. [One HTML file](docs/web.md) runs the app without a server, with keys, touch, saved settings and optional sound.

**Try tracker playback.** After `npm ci`, run `npm run soundcheck:web`, press **P** and enable **Sound**. The four-channel test also runs silently with `npm run soundcheck`. [JSX audio controls](docs/audio.md) work with or without the [optional audio engine](packages/audio/README.md). It plays TAF-Tracker projects, MOD, S3M, XM, samples and synthesized effects.

**Read the catalog in Spanish.** After `npm ci`, try `npm run catalog:web -- --locale es`. Press **L** in the catalog to switch languages and **Shift+Esc** in the preview to read the current view. For keyboard navigation without ANSI redraws use `npm run catalog -- --plain --locale es` and **Ctrl+L** to repeat a page. See [localization](docs/localization.md), [JSX accessibility](docs/semantics.md) and [translation tools](docs/translation-tools.md).

**Try SSH key login.** A host can now [authorize SSH public keys](docs/ssh.md) and give each authenticated caller their own catalog layout. Run `npm run check:openssh` on Linux with OpenSSH installed to try the keyboard workflow on loopback.

**Compare releases offline.** Use [the operator registry](docs/registry.md) to browse public and private snapshots, resolve exact pins and review updates one package at a time. In a generated JSX or TSX project run `npm run --silent registry -- --help`.

**Authorize caller access.** Follow [signed releases and authorized launches](docs/security.md) to bind a publisher to an app namespace, review grants, audit decisions and cancel access for a single caller. Run `npm run bench:security` for a disposable 200-caller rehearsal. Only trusted host code runs.

**Link applications.** Use [caller-local navigation and signed intents](docs/intents.md) for keyboard-accessible links, versioned requests and replies, and revocable document or asset access. Run `npm run check:package` for the installed editor and reader rehearsal or `npm run bench:intents` for 200 synthetic callers opening children.

**Browse approved apps.** Run `npm ci`, then `npm run catalog` for a terminal or `npm run catalog:web` for the browser. Press P to toggle the plain layout. Open Workbench or Community board with Enter and return with Escape. The [JSX catalog](docs/catalog.md) uses built-in demos. Connect it to [verified local packages](docs/packages.md) for a caller-specific list.

**Try stateful JSX.** Run `npm ci` and `npm run workbench:web` for the [Workbench demo](docs/workbench.md) with a live component inspector, or `npm run workbench` for a keyboard session. Start a timer with Enter and reverse the rows with R. The timer and focus follow the task. Learn about [hooks and cleanup](docs/components.md), [focus scopes](docs/focus.md) and [developer tools](docs/development.md#inspect-jsx-components).

**Start with the 1.4 JSX field guide.** Run `npm ci` and `npm run kit:web` in the checkout or use `npm run kit` for a terminal. Expand Components, open a chapter and drag the divider. Tab and the arrow keys work too. The [guide source](packages/kit/example/app.jsx) composes four controls from the [optional kit](packages/kit/README.md). To start your own app, run `npm run create -- ../my-app --template jsx`.

**Edit and perform in 1.6.** Stepdeck demonstrates [undo, public snapshots and controller input](docs/editing.md), [scheduled sound](docs/audio.md), [two-finger controls](docs/touch.md) and [optional MIDI input](docs/midi.md). For a standalone test, run `node scripts/check-stepdeck.mjs /path/to/browser-tools /tmp/Stepdeck.html` with Playwright Core and Chrome available. MIDI and snapshot sharing require the exported page.

**Build with JSX.** Try [Stepdeck](examples/stepdeck/app.jsx) with `npm run stepdeck:web` or `npm run stepdeck`. Switch on **Sound** in the browser preview if you want to hear the beat. Choose **Play**, then click any pad or use arrows and Enter. A single JSX surface covers all 64 pads. Open the [walkthrough](docs/development.md#stepdeck) to see how to build a reusable grid, call a child app and inspect frame timing.

**Try the mouse.** Run `npm run dev` and open **Checklist**, or try `npm run checklist` in a mouse-capable terminal. Scroll over the tasks, click Delete, then click Cancel. Tab, arrows, Enter and Escape still work. For maps and game boards, [pick any cell with one JSX surface](docs/views.md#pick-a-surface-cell). See [enabling mouse input](docs/widgets.md#enable-mouse-input) for terminal profiles and custom hosts.

**Animation and host services.** Run `npm run animation` to try the [JSX friends panel](examples/animation/app.jsx). See [timelines and transitions](docs/widgets.md#timelines-and-transitions) for JSX and imperative playback. The [foundation API guide](docs/foundations.md) covers host grants, storage, discovery, commands, accessibility and optional audio.

**See a full application.** [TAF-SCI](https://github.com/lowtolerance/TAF-SCI) plays 16-color SCI0 adventure games in the terminal or browser preview, with the picture drawn in block characters. It is a separate project with its own releases.

## Try the development candidate

This checkout includes [responsive input and regions](docs/widgets.md#responsive-input-and-bounded-dispatch), [live redraws](docs/widgets.md#redraw-when-data-changes) and [terminal fixes](CHANGELOG.md). Build the candidate package locally with `npm pack --ignore-scripts` from a verified checkout. This branch has no published release.

In an existing project, install the package from your local copy of the candidate archive. Then start the sample music catalog in a terminal.

```sh
npm install --offline --ignore-scripts ./lowtolerance-taf-1.6.0-dev.1.tgz
npx --no-install taf sqlite
```

Use `npx --no-install taf create ../my-app` to generate a project, or `npx --no-install taf sqlite --web` to explore the database in a browser. The [release guide](docs/release.md) lists the stable API and shows how to install offline. See [what changed since 0.5](CHANGELOG.md).

## Try SQLite Browser

With Node.js 24.22 or newer, run this from the TAF checkout and open [the local browser](http://127.0.0.1:3000).

```sh
npm run sqlite:web
```

Explore the sample music database, follow foreign keys and chart query results. Press **Enter** on an album, then **1** to see the artist. Close the inspector with Escape. Press **Q** for the SQL editor, **F5** to run a query, **F6** for the query plan and **F8** for a bar chart. The web toolbar also opens SQLite snapshots and downloads CSV.

Use `npm run sqlite` for the same app in a terminal. To open an existing local file read-only, run `npm run sqlite -- ./music.db` or `npm run sqlite:web -- ./music.db`. See [SQLite Browser](docs/sqlite.md) for the controls, data limits and sample SQL.

## Preview all examples

Stop the standalone browser with Ctrl+C. The gallery uses built-in Node modules and includes SQLite Browser when Node provides the SQLite authorizer. The rest of the framework supports Node.js 22.5 or later.

```sh
npm run dev
```

Open [the local preview](http://127.0.0.1:3000). In **Horizon**, use Left and Right to change scenes, Space to pause, H to hide the labels and Q to quit. Try a different terminal size, save a PNG or switch apps. Run `npm run horizon` for the same [landscape](examples/horizon/app.js) in a truecolor terminal.

## Create an app

From the checkout, stop the gallery with Ctrl+C and create a project in a new folder.

```sh
npm run create -- ../my-app --template jsx
cd ../my-app
npm test
npm run dev
```

The generated test builds `dist/app.js` and checks Enter and click input in memory. Press Enter in the preview to increment the counter. Edit `src/app.jsx` and save. Each change restarts the app by default. Try `npm run dev:hot` for [state-preserving preview](docs/sdk.md#state-preserving-preview). If an edit fails, you can keep using the working counter. Run `npm start` in a terminal to try the same entry there.

For a keyboard-driven starter with an offline test, try the [reader](docs/development.md#build-from-the-reader-starter) with `--template reader`. Omit the template flag for the offline JavaScript counter or use `--template horizon` for a drawing loop. Read [the development guide](docs/development.md) for the CLI, live reload, shortcuts and package checks. The server executes local code with your permissions. Only run trusted projects.

## Explore the widgets

Run `npm run logbook` or `npm run checklist` to open these examples in a terminal.

**Signal Logbook** combines a sortable table, validated forms, multiline editor and themes. Start with a terminal of at least 56×17. Use the arrows to select a row and column, Space to sort, Enter to edit and N to add a station. Tab moves between fields. Ctrl+S saves to the current session. F2 changes the theme. Escape cancels an edit or exits the logbook. [Read the JSX source](examples/logbook/app.jsx) or [build your own form and table](docs/data-entry.md).

**Checklist** uses rows, columns, tabs, a scrolling list, a menu, an input, a button, a checkbox, a progress bar, a status line and a confirmation dialog. Use a terminal of at least 52×16. Press Tab or Shift+Tab to move focus, arrows to navigate, Enter to act and Escape to quit. Tasks last for one visit. [Read the JSX source](examples/checklist/app.jsx).

## Build a keyboard-driven app

Save this as `menu.mjs` in the checkout or in a project with TAF installed. Run `node menu.mjs` and use the arrows and Enter.

```js
import { run, createElement as h, Panel, Menu } from '@lowtolerance/taf'

let count = 0
await run(({ exit }) =>
  h(Panel, { title:'Counter', center:true, w:26 },
    h(Menu, { items:[
      { label:'Increment (' + count + ')', action:() => { count++ } },
      { label:'Quit', action:() => exit() }
    ] }))
)
```

Use `runView(ui, render)` inside an existing TAF application. For manual loops, `createView()` provides focus and event dispatch while `draw()` remains stateless. [Read the layout, focus and widget guide](docs/widgets.md).

## Try JSX and TinyCode

Run `npm run office` for a word processor, spreadsheet, presentation maker and database in one window. See [TAF Office](examples/office/README.md).

Run `npm run tinycode` on a 66×22 or larger terminal. Use the arrows to choose a textmode sketch, Enter to play it, Space to pause and **S** to inspect its source. The two bundled sketches fit in 140 UTF-8 bytes each. They run as trusted local JavaScript.

Run `npm run demo:jsx` to try Signal Atlas with a JSX receiver. Both examples include compiled JavaScript and run without installing dependencies. TAF supports function components, fragments, boxes, literal text and single-cell surfaces through the automatic JSX transform or a plain JS factory.

[Write a view, add a sketch and run the development checks](docs/views.md).

## Draw a screen

```js
import { Screen } from '@lowtolerance/taf/term/screen';
import { makeCaps } from '@lowtolerance/taf/term/caps';

const caps = makeCaps('ansi');
const screen = new Screen(80, 25);
screen.box(0, 0, 79, 25, { fg: 11 }, { kind: 'double' });
screen.center(12, 'Hello there', { fg: 14 });
const frame = caps.encode(screen.render(caps));
```

Every surface has its own front buffer. Encode the string returned by render once with the same capability profile. A second render with no change yields an empty string. Invalidate after interrupting display or changing profile. An app should read live dimensions on every redraw.

`makeCaps()` defaults to `ansi`. Choose `ansi`, `modern` or `web` explicitly for a known profile. In 1.0.1 an unknown name throws a `RangeError`. For a remote TERM or TTYPE value, use `capsForTerm(term, env)` instead.

- `term/screen`, `term/painter`, `term/caps`, `term/cp437` and `term/width` make up the standalone rendering core.
- `term/ansi` reads trusted ANSI artwork and SAUCE metadata. Hosts must bound sizes and vet art before rendering. For caller text use literal cells or `term/mci` with colors mode, no ANSI interpretation and no template callbacks. Only trusted system text gets full markup and injected token values.
- `term/input` exposes the original parseKeys for complete strings. For a stream create one `createKeyDecoder(emit, {encoding})` from `term/decoder` per connection. Feed a consistent stream of either text or bytes to write. A lone Escape waits up to 50 ms by default. Incomplete or oversized terminal sequences become unknown events. Reset on teardown and before raw or binary input to discard incomplete text and cancel the timer.

## Running an application

Run `npm run demo` in an interactive terminal to start **Signal Atlas**. Up and Down tune a station. Enter opens its receiver, a second Enter toggles its bookmark, Escape returns and Q quits. A new session starts with no bookmarks. The sample has no network or disk access.

To drive the same app without a TTY, run from this package in an ES module.

```js
import { TerminalSession } from '@lowtolerance/taf/session';
import { runApp } from '@lowtolerance/taf/runtime';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { atlas } from './examples/signal-atlas.js';

const transport = new MemoryTransport({ cells: true });
const session = new TerminalSession(transport);
try {
  const result = runApp(session, atlas);
  transport.send({ name: 'enter' });
  transport.send({ name: 'enter' });
  transport.send({ name: 'char', ch: 'q' });
  console.log(await result); // [0]
} finally {
  session.close();
}
```

An app is an async function taking a view with live `screen`, `cols`, `rows`, `key(ms?)`, `flush()`, `signal`, `services` and `push(child, services?)`. Await each read and each child. A timeout yields null. Close rejects pending input with `Disconnected`. Pass the cancellation signal to other asynchronous work and release resources in finally. The parent controls redraw on return. The runtime restores a saved grid and cursor only if the size still matches. An application may be run again on a connected session. The connection owner closes it. Use only trusted applications.

### Local transport conventions

The host supplies an event emitter with dimensions, `write`, `close`, and resize, close and drain notifications. Byte transports use `caps` and emit data. Virtual transports set `cells` to true, emit normalized key events and receive complete, detached snapshots. This interface is local and requires the host to validate input and authorize users. Do not expose a raw transport to a peer.

A false write means the frame was accepted and the transport needs time. The session coalesces updates until drain, then closes after five seconds without progress. Call `take()` on the memory transport to consume pending frames and notify the writer. Use one connection per session. Default input capacity is 1024 events. Terminal dimensions are limited to 300 columns and 120 rows.

Use `session.control(bytes)` for trusted, already encoded control output such as a bell or browser overlay. It shares the frame writer's deadline. Up to 256 waiting controls totaling at most 64 KiB drain in order before the next redraw or transfer. Overflow closes that caller. Virtual cell sessions and active transfers ignore control output. Application views have no access to this method.

### Host-supplied network transports

Use a fresh TerminalSession for each accepted transport. Install its listeners synchronously. The host owns all listeners, credentials, capacity, origin policy, TLS and access decisions. It can pass an async function as the connection callback. Catch and report host errors there, then close the session in finally. A rejected callback closes only that connection.

```js
import { TerminalSession } from '@lowtolerance/taf/session';
import { openRemoteSession } from '@lowtolerance/taf/term/client';
import { runApp } from '@lowtolerance/taf/runtime';
import { atlas } from './examples/signal-atlas.js';

async function connected(transport) {
  const session = transport.kind === 'web' ? new TerminalSession(transport)
    : await openRemoteSession(transport);
  try { await runApp(session, atlas); }
  finally { session.close(); }
}
```

The SSH and Telnet helper [negotiates graphics](docs/client-negotiation.md) for eligible callers. Use `{detect:false}` for a passive connection. Hosts can add [adaptive image previews](docs/bitmap.md#adaptive-host-graphics) without replacing text menus.

| Subpath below `@lowtolerance/taf/transport/` | Hook for the host |
| --- | --- |
| `web` | Call `attachWebTransport({WebSocketServer, server, path, verifyClient}, connected)` once with the ws constructor, HTTP(S) server and upgrade policy. Returns the WebSocket server. The path defaults to `/ws`. Supply a dedicated server or coordinate upgrades in the host. |
| `telnet` | Call `telnetTransport(socket, {}, connected)` for each accepted TLS socket. An unencrypted socket requires `allowPlaintext:true`. Use only on a trusted link. The module also exports TelnetParser and escapeIAC. |
| `ssh` | Call `sshTransport(socket, {Server, hostKeys, authenticate}, connected)` on each accepted TCP socket with the ssh2 Server constructor and its hostKeys option. The adapter uses injectSocket. No host key is generated or stored. |

Use HTTPS for browser clients outside loopback. Supply a host check for origin and authorization. Web input uses JSON hello and r messages with cols and rows, and d messages with a text d value. Output uses binary UTF-8 frames. Set allowEvents to true only for hosts that validate untrusted x payloads. The socket peer is the default remote address. An optional resolvePeer(request) must validate the proxy before returning any forwarded address.

The optional [SSH public-key callback](docs/ssh.md) looks up a registered public key and host identity for each request. Supply it alone for key-only login or keep password access with the existing callback. SSH authenticate receives method, username, password, remote and an AbortSignal. Deny access by default. Only true or an object with allow set to true grants a shell. Pass an optional opaque principal in the object for the second argument to connected. A keyboard-interactive request carries no password. Never treat it as proof of identity. Handle guest access explicitly in the host. The adapter allows one shell and no command execution. Only LANG, LC_ALL and COLORTERM affect display hints.

Network connections allow 4 KiB of early input, 64 KiB per input message and 2 MiB per outgoing terminal write. A false write requires waiting for drain. Web hello and Telnet negotiation wait at most two seconds. SSH uses a separate 15-second setup deadline including authentication. Bind no public services with test credentials.

### Exclusive byte modes

The session owner can grant a specific operation to a trusted app. Views do not expose raw sockets or transfer methods. Await the operation before resuming the app. A running read, child request or second transfer cannot take input from an active transfer.

```js
await session.raw(async io => {
  const off = io.onData(bytes => door.input(bytes));
  try {
    for await (const chunk of door.output(io.signal)) {
      if (!io.write(chunk)) await io.drain();
    }
  } finally { off(); }
}, {backspace:'bs'});

await session.binary(io => receiveFiles(io));
```

- Raw input uses CP437. Enter accepts CR, CR NUL or CR LF across packet boundaries. DEL maps to BS unless backspace is set to del. Raw output accepts CP437 bytes. Only an explicit host-supplied observe(text) option can mirror decoded output. Keep monitoring permissions in the host.
- Binary mode preserves payload bytes. Use a byte-transparent transport such as SSH or Telnet with binary negotiation. A cell session, the browser text protocol and interactive stdio reject binary mode. No observer receives binary data.
- The callback owns its input subscriptions and must handle cancellation through io.signal. Register input synchronously. Unsubscribe when done. A write accepts a Uint8Array up to 256 KiB. Await io.drain() after a false return. A bounded backlog of at most 256 chunks and 256 KiB holds short bursts. Overflow or a five-second stall disconnects that caller.
- Finalize the protocol before returning. Text decoding resumes with no queued keys or partial sequences. A resize survives. The screen is invalidated so the caller can redraw its current view on the next flush.

### Existing event-driven hosts

For an event-driven door, call `session.openRaw(onInput, options)` and keep the returned handle. It exposes write, signal and close. Always close it on exit. Closing a writable connection restores text synchronously. Await the returned promise if output is still draining. The host may use `session.post(event)` for validated local notifications and inspect `session.queue` for typeahead. Posting during a transfer has no effect. Only the host has these capabilities. Applications receive their normal views.

A host with a legacy input policy may pass a createDecoder factory to the constructor. It accepts an emit callback and options containing encoding and clock. Return write and reset methods. The default incremental decoder handles split UTF-8, escape sequences and line endings.

## Verify a checkout

Use Node.js 24.22 or newer to include the SQLite tests. Run these commands from the checkout.

```sh
npm ci
npm run verify
```

This runs the tests, checks generated examples, exercises the preview, renders SSH, Telnet and WebSocket sessions with xterm.js, and installs the archive in a temporary project. The package check compiles and runs a strict TypeScript consumer, then checks a generated starter after moving it and reinstalling offline.

## License

[MIT](LICENSE) © 2026 lowtolerance.
