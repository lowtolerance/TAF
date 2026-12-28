# TAF 1.6 · Textmode Application Framework

Build a keyboard-driven app in JavaScript or TypeScript and run it in a terminal, in a browser or on a bulletin board system (BBS). TAF handles input, focus and resizing for each person, from a caller on a classic 80×25 terminal to someone using a touchscreen.

[Try the examples](#try-the-examples) · [Build an app](#build-your-first-app) · [Explore Studio](#explore-taf-studio) · [Take the visual tour](#visual-tour) · [Host a session](#host-a-session) · [Test and share](#test-and-share)

![Night Harbor at dawn. A tug crosses the bay toward a lighthouse, with playback controls and a timeline below the water.](docs/readme/night-harbor.webp)

*Every part of [Night Harbor](examples/harbor/app.jsx), from the sun’s reflection to the seek bar, is drawn with terminal characters. Press **D** to switch between dawn and moonlight. Pause with **P** and step through the crossing with **←** and **→**.*

**This is the [1.6 development branch](docs/roadmap-1.6.md), version `1.6.0-dev.1`.** The core is an ES module with TypeScript declarations and no runtime dependencies. The screenshots and session guide live in the repository. If you’re reading the SDK archive, use the [1.6 source checkout](https://github.com/lowtolerance/TAF/tree/integration/r1-1.6) for the examples.

## Try the examples

Use **Node.js 24.22 or newer** for the full gallery, including SQLite Browser. Core requires Node.js 22.5 or newer. If you already have this branch, start at `npm ci --ignore-scripts` in the repository root.

```sh
git clone --branch integration/r1-1.6 --single-branch https://github.com/lowtolerance/TAF.git
cd TAF
npm ci --ignore-scripts
npm run dev
```

Open the local address printed in the terminal. Scroll the row of app tabs sideways and select **Night Harbor**. Press **D** to bring up the sun. You can also open this example directly with `npm run harbor:web` after stopping the gallery. The size menu changes the number of columns and rows. The camera button saves the current screen as a PNG.

**Prefer a terminal?** Stop the preview with **Ctrl+C** and run `npm run harbor`. Press **Q** to quit. Try `npm run harbor -- --plain` for a text description you can navigate with the keyboard.

| If you want to… | Open in the gallery | Try this |
| --- | --- | --- |
| See what a traditional terminal can show | **TAF Studio** | Press **Enter**, then **C** to replay the same scene in 16 colors. |
| Explore a database | **SQLite** | Press **Enter** on an album and **1** to follow its link to the artist. |
| Make a beat | **Stepdeck** | Press **P** to play. Move with the arrows and toggle a pad with **Enter**. |
| Try a game | **Game and cutscene** | Press **Enter** to launch. Tap **→** eight times to dock. |
| Open a second app and return | **Signal Atlas** | Press **Enter** twice to open a receiver, save a station and return to the list. |

The preview runs local code with your operating system permissions. Run trusted projects and keep the preview private. If the default port is busy, try `npm run dev -- --port 3100`. Stop the server with **Ctrl+C** before starting another preview on the same port.

## Build your first app

Create **Set List**, a four-cue app you can operate with one key. Run these commands from the TAF checkout. Choose a new folder name if `../set-list` already exists.

```sh
npm run create -- ../set-list --template tsx
cd ../set-list
npm test
npm run dev -- --size 40x14 --inspect --reader
```

The generator installs the project, saves this checkout’s framework archive in `vendor/` and creates a lockfile. The first run may need npm access for TypeScript.

1. Open the printed address and press **Enter**. The cue changes from **Intro** to **Verse** and the progress bar reaches 50%.
2. Press **Shift+Esc** to read the same screen as text. **Esc** returns to the app. Switch to 80×25 and check that Verse is still selected.
3. Change `'Chorus'` in [src/cues.ts](src/dev/templates/tsx/cues.ts) to `'Solo'` and save. The preview restarts at Intro. Press **Enter** twice to see your edit.
4. Stop the server and run `npm start` to use the terminal. Press **Tab**, then **Enter** to quit.

| The app at 40×14 | The reading view at the same moment |
| --- | --- |
| ![Set List shows cue 2 of 4, Verse, with half the bar filled and Next cue focused.](docs/readme/set-list.webp) | ![The reading view names the current cue, reports 50 percent progress and marks Next cue as the focused button.](docs/readme/reading-view.webp) |

### How a key changes the screen

Open [src/app.tsx](src/dev/templates/tsx/app.tsx) in Set List. A TAF app starts with a function that receives `ui`, its view of the current session. It calls [`runView`](docs/widgets.md#start-a-view) with a function that describes the screen. In this app, a panel holds a label, progress bar and two buttons.

The `SetList` component remembers one number, the current cue index. The same button handles a key press, a click or a tap.

```tsx
<Button id="next" autoFocus onActivate={() => setIndex(i => (i + 1) % cues.length)}>
  Next cue
</Button>
```

When the index changes, `runView` draws the new label and progress bar. The `%` operator takes you back to Intro after the last cue. Open another browser tab and advance it independently. Each session has its own state.

<details>
<summary><strong>Prefer plain JavaScript? Run a complete menu in one file</strong></summary>

Save this as `menu.mjs` in the checkout root or in the generated project. Run `node menu.mjs` in an interactive terminal.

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

<details>
<summary><strong>Choose another starter</strong></summary>

From the checkout, replace `tsx` in the create command with a template below and give the project a new directory.

| Template | What you get |
| --- | --- |
| `jsx` | A [JavaScript counter](src/dev/templates/jsx/app.jsx) with JSX, type checks, tests and the same developer tools as Set List |
| `basic` (default) | A JavaScript counter with `npm start` and `npm run dev` |
| `reader` | A [keyboard-driven reader](docs/development.md#build-from-the-reader-starter) with English and Spanish text and an offline test |
| `horizon` | An animated [landscape](examples/horizon/app.js) with its own drawing loop |

The last three can be created offline from a ready checkout. Keep `vendor/` and the lockfile when moving a generated project.

</details>

## Explore TAF Studio

[Studio](docs/studio.md) is a TAF app for looking inside other TAF apps. Start it from the checkout with `npm run studio:web` or `npm run studio`. You can also select **TAF Studio** in the gallery.

### Replay one action on different terminals

Studio opens on **Light Table**. Press **Enter** to change the mountain trail from dawn to night. Press **C** to replay that input with a different display profile. The moon loses its smooth glow, but you can still follow the ridge and read the controls.

| Web · truecolor | Classic ANSI · 16 colors and CP437 |
| --- | --- |
| ![A moon with a blue halo lights the cyan trail in the 40 by 14 web simulation.](docs/readme/light-table-web.webp) | ![The same trail, summit height and buttons remain visible with the smaller ANSI palette.](docs/readme/light-table-ansi.webp) |

**C** cycles through web, classic ANSI and modern UTF-8. **Z** changes the simulated size. **N** opens the plain-text replay. **F** expands the picture and **Esc** returns. These simulations let you spot issues before checking a physical terminal.

### Pause a running app

Choose **96×30** or larger in the browser size menu to leave room for the tools. In Preview, press **G** twice from Light Table to reach Night Harbor. Press **L** to launch it live. The app now gets the keys, including **Esc**. Press **F8** for Studio’s tools, then **P** to pause and **3** to open the component tree.

![Studio pauses Night Harbor beside a tree showing the scene, its sprites, the text description and the focus order of the controls.](docs/readme/studio-live.webp)

Press **.** to advance by one interval or **,** to jump to the next framework timer. **4** shows input events and **5** shows frame statistics. **Q** in the tools stops the child. Studio pauses framework time. Native timers and network requests can keep running.

**Working on your own app?** In the generated Set List folder, `npm run studio` opens the files for reading. Add `-- --write` to edit existing sources or `-- --trust-project` to run the project and its tools. These are separate permissions. Trusted code can write files with your OS privileges. See [project access, editing and live controls](docs/studio.md#edit-and-qualify-your-own-app).

## Visual tour

[Layouts](#layouts-that-fit-the-terminal) · [Forms](#forms-tables-and-commands) · [Office and SQLite](#documents-and-data) · [Graphics and games](#graphics-charts-and-motion) · [Sound](#sound-and-controllers) · [Spectators](#messages-presence-and-spectators) · [Terminal support](#support-different-terminals)

Run the examples from the **TAF checkout**. The screenshots throughout this guide come from the browser preview, including Studio’s simulated terminal profiles. Select a picture on GitHub to see it at full size.

### Layouts that fit the terminal

Run `npm run workspace:web` and select **40×14**. Type a line in the Liner Notes draft, then switch to **80×25**. The preview fits beside the draft. At **132×43** a record list appears too. The draft and cursor belong to the editor even when the surrounding layout changes.

| 40×14 · edit the notes | 80×25 · proof the sleeve |
| --- | --- |
| ![The narrow editor ends with the new sentence One mic on the porch.](docs/readme/draft.webp) | ![The same draft remains on the left. A striped record sleeve on the right previews the new sentence under the cover art.](docs/readme/sleeve.webp) |

[Responsive layouts](docs/responsive.md) can react to the space inside a pane as well as the entire window. In [Liner Notes](packages/kit/example/workspace.jsx), drag the divider or focus it with **Tab** and use **←** and **→**. Explore the [optional Kit](packages/kit/README.md) with `npm run kit:web`.

### Forms, tables and commands

| Logbook · edit a station | Harbor Office · find a vessel |
| --- | --- |
| ![Station name, frequency, favorite checkbox, multiline notes and save controls in the Logbook form.](docs/readme/logbook.webp) | ![North Pier selected in a tree. The search egret filters the grid and Egret 4 is selected at berth 52.](docs/readme/harbor-office.webp) |

- **[Logbook](examples/logbook/app.jsx)** combines a sortable list with a validated form. Press **Enter** to edit, **Tab** through the fields and **Ctrl+S** to save for this visit. [Build a form or editor](docs/data-entry.md).
- **[Harbor Office](examples/harbor-office/app.jsx)** is a small workspace built from a tree, a divider and a data grid. At 80×25 press **→**, **↓**, then **Tab** twice. Type `egret`, press **Enter**, **Space** to sort and **Enter** again to reveal the berth. At 40×14 use **F2** to swap panes. [Build a workspace](docs/declarative.md#c3-workspaces).

| Harbor Dispatch · open a dialog | Workbench · move a running timer |
| --- | --- |
| ![A help dialog has focus over the watch log. Close returns to the log.](docs/readme/dispatch.webp) | ![The Design timer is running in the second row after the order was reversed. Its Pause button still has focus.](docs/readme/workbench.webp) |

- **[Harbor Dispatch](examples/dispatch/app.jsx)** is a scrolling watch log. **L** follows the latest entry, **A** adds a report and **H** opens help. A dialog keeps focus until dismissed. [Readers, commands and dialogs](docs/declarative.md#c2-component-contracts) share the same keyboard path.
- **[Workbench](docs/workbench.md)** shows why component identity matters. Start the Design timer with **Enter**, then press **R** to reverse the rows. The timer and focused button follow Design. [Keys and hooks](docs/components.md) keep state attached to the right item.

For a smaller example, try [Checklist](examples/checklist/app.jsx). Tab to the actions and choose **Delete**, then **Cancel**. Try the same sequence with a mouse. Watch where [focus](docs/focus.md) returns and how [pointer events](docs/widgets.md#pointer-and-modal-input) reach the active dialog.

### Documents and data

[TAF Office](examples/office/README.md) includes **Write** for Markdown, **Grid** for spreadsheets, **Deck** for slides and **Base** for SQLite databases. Open **Office** in the gallery for a temporary session. Run `npm run office` in a terminal to work with local files.

![Office pairs a Harbor Market plan and visitor chart in Write with the event budget, formulas and monthly profit chart in Grid.](docs/readme/office-split.webp)

*To compare the samples, choose **132×43**. Open **Market budget.grid**, select **Office** at the top left and open **Market plan.md**. Press **F9** to pair the two tabs. Use **F6** to switch sides and **F10** followed by the arrows to resize. Below 89 columns, F6 still switches documents.*

| Deck · arrange a talk | SQLite Browser · explore a query |
| --- | --- |
| ![Deck’s slide sorter shows a title slide, a bullet list, a chart and a two-column slide.](docs/readme/slide-sorter.webp) | ![A horizontal bar chart compares average album prices by artist in the sample SQLite database.](docs/readme/sqlite.webp) |

Open **Market pitch.deck** and press **F4** to arrange slides. **Shift+←** and **Shift+→** move the selected slide. Press **Enter** to edit and **F5** to present.

The separate [SQLite Browser](docs/sqlite.md) opens databases **read-only**. In `npm run sqlite:web`, press **Q** to open a sample query and **F8** to chart the results. Use **←** and **→** to change the metric. To inspect your own file locally, run `npm run sqlite -- ./music.db`.

### Graphics, charts and motion

A terminal screen is a grid of character cells. The upper half-block character `▀` lets you give the top and bottom of a cell different colors. That turns an 80×25 display into an 80×50 drawing surface while leaving labels and buttons on the same grid.

| [Horizon](examples/horizon/app.js) · landscape | [Bitmap Plasma](examples/bitmap/app.js) · pixel buffer |
| --- | --- |
| ![The sun sets over a lake between dark pine trees in Horizon’s Ember Lake scene.](docs/readme/horizon.webp) | ![Bands of red, green and blue from a plasma effect rendered with colored half-block characters.](docs/readme/bitmap.webp) |

**Horizon** draws a landscape from scratch. Press **←** or **→** to switch scenes, **Space** to pause and **H** to hide the labels. **Bitmap Plasma** starts with a 320×200 image. **C** changes the palette and **H** overlays help. The [Bitmap component](docs/bitmap.md) can send original pixels through Kitty graphics or Sixel when the host permits it and the image has the screen to itself.

| [Charts and meters](examples/charts/app.jsx) | [Game and cutscene](examples/game/app.jsx) |
| --- | --- |
| ![A line chart, small trend line, load meter and sample waveform fit on one screen.](docs/readme/charts.webp) | ![The ship has moved three times toward a star. The heads-up display shows five moves remaining and Flight control lists the keys.](docs/readme/docking.webp) |

- **Charts and meters** uses sample data. Press **Space** to compare the same values as a line, columns or horizontal bars. [Chart controls](docs/declarative.md#c4-charts-and-meters) also include meters, sparklines and waveforms.
- **Game and cutscene** draws a window onto a larger map. After launch, use the arrows, **WASD** or a click to move `>` toward `*`. The [viewport, status and dialogue](docs/declarative.md#c6-games-and-cutscenes) share a layout. [Tilemaps and sprites](docs/sprites.md) handle the moving pieces.
- **Night Harbor** uses an [animation timeline](docs/animation.md) so the wake, lights and tug stay together when you seek. [Layers and surfaces](docs/graphics.md) let you put controls over a scene and decide which layer receives a click.
- **[Pulse Lab](examples/pulse-lab/src/app.js)** advances in fixed time steps. Run `node src/dev/cli.js start examples/pulse-lab/src/app.js`, move with the arrows and press **Space** to send a pulse. Its [simulation clock](docs/fixed-step.md) can keep advancing while a slow connection catches up with drawing.

<details>
<summary><strong>See how much fits in a 140-byte sketch</strong></summary>

Run `npm run tinycode` at 66×22 or larger. Select **Phase Shift** and press **Enter**. Press **Space** to pause or **S** to see the code behind the wave. These sketches run as trusted JavaScript. [Write a TinyCode sketch](docs/views.md#tinycode).

| Phase Shift · output | The same sketch · source |
| --- | --- |
| ![A wave of colored shading characters moves across the TinyCode player.](docs/readme/sketch.webp) | ![TinyCode shows the 126-byte drawing loop and lists the available plotting functions.](docs/readme/sketch-source.webp) |

</details>

### Sound and controllers

| Stepdeck · program a rhythm | Soundcheck · follow playback |
| --- | --- |
| ![Stepdeck plays the Shuffle pattern with kick, snare, hat and clap pads across 16 steps.](docs/readme/stepdeck.webp) | ![A four-channel tracker advances through a test pattern while the audio output is silent.](docs/readme/soundcheck.webp) |

Run `npm run stepdeck:web`, press **P** and enable **Sound**. Each row is a drum and each column is a moment in the loop. Use the arrows and **Enter** to change a pad, **U** to undo, **R** to redo and **F2** to switch patterns. [Stepdeck’s source](examples/stepdeck/app.jsx) handles all 64 pads on one [interactive surface](docs/views.md#pick-a-surface-cell).

Run `npm run soundcheck:web` to try the [optional audio engine](packages/audio/README.md). Press **P** before enabling sound to see how a silent session works. The engine supports tracker modules, samples and synthesized effects. [Audio controls](docs/audio.md) manage playback, and [timed cues](docs/tick-audio.md) tie effects to simulation steps.

An app can also map [touch controls](docs/touch.md) and a [gamepad](docs/editing.md#game-controllers) to keyboard actions. Stepdeck’s [MIDI input](docs/midi.md) and [shareable pattern links](docs/editing.md#share-a-small-public-snapshot) use the standalone web export. MIDI needs the user’s permission. Anyone with a snapshot link can read its contents.

### Messages, presence and spectators

In **Messages and presence**, press **3** and **Enter** to watch Lee’s score. Press **A** to add a point. **F** expands the picture, **P** puts it back over chat and **X** revokes access.

| Press 3 to see the invitation | Press Enter to watch while chatting |
| --- | --- |
| ![One alert from Lee offers to share a public score.](docs/readme/invitation.webp) | ![Lee’s public score is 21 points in an inset above the checkpoint log.](docs/readme/spectator.webp) |

The [spectator component](docs/declarative.md#c5-messages-and-presence) clears the picture when access ends. The host decides which events to publish, who can see them and how long to delay them.

This [demo](examples/social/app.jsx) simulates two people locally. Hosts can use [presence and invitations](docs/foundations.md) for live sessions. The [experimental two-player room](scripts/w8/room.mjs) is a separate reference implementation.

## Support different terminals

Start with keyboard commands that also work on a traditional BBS. Add features as the host confirms what each caller can use.

- **Classic ANSI** uses 16 colors, the DOS character set (CP437) and individual key presses. In Studio Preview press **C** until the label reads **ANSI16 / CP437**.
- **Modern terminals** support UTF-8 and richer colors. Some can report mouse drags, modifiers and held keys. Run `npm run studio -- --detect --client-report` and quit to read the report.
- **Browsers** draw cells on a canvas and can expose a text reading view. Run `npm run catalog:web -- --locale es` and press **Shift+Esc** to read the Spanish controls.
- **Plain text** gives you readable updates with keyboard actions. Run `npm run catalog -- --plain`. **Ctrl+L** repeats the page and **L** changes language.

Active [terminal discovery](docs/client-negotiation.md) is opt-in. Apps can read `ui.capabilities` to decide whether to show a drag hint or an arrow-key hint. A host can reduce the pace of animation on a slow link while keeping input responsive. [Kitty keyboard reporting](docs/input-1.6.md#advanced-byte-input) and Kitty graphics are independent features.

Use [accessible labels and descriptions](docs/semantics.md) for controls and drawings. Honor reduced motion, keep a keyboard equivalent for each gesture and check the longest translated labels at a narrow width. See [localization](docs/localization.md) and [translation checks](docs/translation-tools.md).

<details>
<summary><strong>Try custom SyncTERM characters and browser effects</strong></summary>

Open **TAF Studio** in the browser. The page header has two tools for previewing optional client features.

| Glyph Studio | Effects |
| --- | --- |
| ![An eight-by-sixteen pixel tile appears beside its fallback number sign in Glyph Studio.](docs/readme/glyph-studio.webp) | ![A ring expands around an at sign. The preview reports one event and 85 bytes of local playback data.](docs/readme/effects.webp) |

Toggle a pixel in **Glyph Studio** and compare the tile with the fallback character. The transfer menu simulates a cache hit, a miss or a text-only client. [Custom SyncTERM fonts](docs/terminal-fonts.md) require a host grant.

In **Effects**, choose **Ring** and press **Replay**. Open **Event payload** to see the one message that starts the animation. The browser draws the frames locally. The host keeps the underlying scene and can [send ordinary frame updates](docs/client-negotiation.md) to other callers.

</details>

## Host a session

A **caller** is one person using your app. A **transport** carries their input and output. A **session** keeps their screen and key queue together. A host such as a BBS can run several apps in sequence on that connection.

### Open a child app and return

Run `npm run demo` in the checkout. In [Signal Atlas](examples/signal-atlas.js), press **Enter** on Low tide. The station list waits while the receiver takes the keyboard. Press **Enter** again to save and return.

| The receiver handles the next key | The station list resumes |
| --- | --- |
| ![A receiver opens over the station list, offering Enter to save Low tide or Escape to go back.](docs/readme/receiver.webp) | ![The list returns with a star beside Low tide and one of seven stations saved.](docs/readme/bookmark.webp) |

The parent calls `await ui.push(child, services)`. The child returns a value and the parent redraws with that result. The [session guide](docs/session-guide.md) traces those keys through both apps and shows how to run the same interaction in memory.

### Give each caller the right access

| Host task | Where to start |
| --- | --- |
| Connect a local terminal, SSH, Telnet or WebSocket client | [Create one session per connection](docs/session-guide.md#connect-a-caller). The host supplies listeners, authentication, encryption and access policy. [SSH](docs/ssh.md) can use registered public keys. |
| Draw directly or integrate an existing terminal loop | [Draw a screen](docs/session-guide.md#draw-a-screen), compare the bytes for successive frames and [decode split input](docs/session-guide.md#read-a-stream-of-keys). |
| Run a legacy BBS door or transfer a file | [Hand off the connection](docs/session-guide.md#hand-the-connection-to-a-door-or-file-transfer) for the duration of the operation. Use raw CP437 for a door and a byte-transparent connection for binary data. |
| Remember user choices | Scope [settings, storage and services](docs/foundations.md) to the caller and app. Release them when the app closes. |
| Install an app and list it for callers | Compare [registry snapshots](docs/registry.md), review the [package plan](docs/package-cli.md#plan-a-change-before-approving-it) and bind approved code to the [catalog](docs/catalog.md). Check [authorization](docs/security.md) again at launch. |
| Update a running system | Use [live updates](docs/live.md) to choose when new callers get a new version, what existing sessions keep and how to roll back. |

### Link to a particular screen

With the gallery running, add a path to the local address. For example, if the terminal prints `http://127.0.0.1:3000`, open `http://127.0.0.1:3000/office/grid`.

- `/office/grid` opens the Market budget sample in Grid.
- `/stepdeck/pattern/3` selects the Shuffle pattern.
- `/studio/project/bitmap/files` opens the Bitmap Plasma source files in Studio.

These links select bundled examples. For your own [deep links](docs/deep-links.md), register named routes in the host and give each caller a separate history. Check access again on Back and Forward. A menu can open the same destination with the keyboard.

Use [application intents](docs/intents.md) when you need a reply from another app. For example, a menu can ask an approved viewer to show a document, then regain focus. A temporary [document handoff](docs/exchanges.md) can give that viewer read access to a selection without putting private contents or file paths in the URL.

For a larger example outside this repository, [TAF-SCI](https://github.com/lowtolerance/TAF-SCI) uses terminal graphics and keyboard input to play adventure games. It has its own releases.

## Test and share

Return to the **generated Set List folder** for the next commands.

### Record a problem and replay it

```sh
npm run --silent capture -- --profile ansi --size 40x14 --key enter
npm run --silent capture -- --profile web --size 40x14 --key enter --resize 80x25 --record verse.trace.json
npm run --silent capture -- --replay verse.trace.json --debug --json
```

The first capture should show **2 / 4  Verse**, even from a UTF-8 shell. The second records startup, Enter and the resize. Use a fresh filename. [Replay](docs/sdk.md#record-and-replay) checks the result at each step so you can find the first changed cell or control. Traces can include keystrokes and screen contents. Use synthetic data.

<details>
<summary><strong>Inspect a component or keep state while editing</strong></summary>

Run `npm run dev:hot -- --inspect --reader --debug`. The inspector shows mounted components and their bounds. [Debug events](docs/sdk.md#debug-a-session) connect input, activation and drawing.

![Set List in Dev Preview next to the JSX inspector showing the SetList component and its layout.](docs/readme/inspector.webp)

[Hot reload](docs/sdk.md#state-preserving-preview) retains compatible state the app opts into. Check a cold restart too. For an offline reference, try `npm run --silent api -- --component Button --json` or [look up a module, diagnostic or example](docs/agents.md).

</details>

### Share one HTML file

```sh
npm install -D esbuild
npm run build -- --web
```

Open **`dist/web/index.html`** directly. In development the app runs in a Node worker. In the [standalone page](docs/web.md) it runs inside the browser, so the recipient needs no TAF server. Keep filesystem access, private credentials and host-only services out of the page.

### Package an app for a host

```sh
npm run --silent qualify -- --size 40x14 --key enter --json
```

This checks the manifest, builds and tests the app, runs ANSI and web captures and creates a local archive with a SHA-256 digest. Installation and launch are separate host decisions. The generated manifest’s `1.4.0` target is its compatibility minimum. The framework package has its own version. See [package review](docs/packages.md) before distribution.

### Verify the framework checkout

From the **TAF repository root**, run `npm run verify` after setup. It checks the API index, tests, generated JSX, preview, simulated clients, packed SDK and archive workflows. For an existing Node project, build a framework archive with `npm pack --ignore-scripts` in the checkout and [install the resulting file](docs/sdk.md#local-archive-and-migration) in that project.

[Development guide](docs/development.md) · [Widget reference](docs/widgets.md) · [1.6 roadmap](docs/roadmap-1.6.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE) © 2026 lowtolerance
