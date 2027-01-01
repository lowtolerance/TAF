# TAF 1.7 experimental · Textmode Application Framework

TAF is a JavaScript and TypeScript library for building apps that run in a terminal, in a browser or on a bulletin board system (BBS). You describe the screen and what each control does. TAF handles keyboard input, moves focus between controls and redraws the screen when the window changes size.

![Night Harbor at dawn. A tug crosses the bay toward a lighthouse, with playback controls and a timeline below the water.](docs/readme/night-harbor.webp)

*[Night Harbor](examples/harbor/app.jsx) draws the whole scene with terminal characters. Look at the light on the water. A half block (`▀`) lets the top and bottom of one character cell show different colors.*

[Run Night Harbor](#run-night-harbor) · [Build your first app](#build-your-first-app) · [Explore the examples](#explore-the-examples) · [Host apps on a BBS](#host-apps-on-a-bbs)

## Ship a small terminal app

Try `npm run create -- ../hello --template minimal` for an ANSI screen and keyboard input, or `--template ui` for an interactive counter. Both install offline. [Build a single Node file or a shared runtime](docs/integration-r5.md).

## Run Night Harbor

You’ll need [Git](https://git-scm.com/) and [Node.js](https://nodejs.org/) with npm. Use **Node 24.22 or newer** so you can run every example. Check your version with `node --version`.

Open a terminal and run these commands to try the **1.7 integration branch**. If you already have `experimental/1.7-integration-r1`, open your `TAF` folder and start at `npm ci`.

```sh
git clone --branch experimental/1.7-integration-r1 https://github.com/lowtolerance/TAF.git
cd TAF
npm ci --ignore-scripts
npm run harbor:web
```

If the port is busy, use `npm run harbor:web -- --port 3100`.

1. Open the local address printed in the terminal. Leave the command running while you use the browser.
2. The harbor starts in moonlight. Press **D** to see the sunrise pictured above.
3. Press **P** to pause, then **→** to advance a quarter of a second. Watch the boat, wake and lighthouse beam move together.
4. Close the preview tab. Back in the terminal, press **Ctrl+C** to stop the server. You’re still in the `TAF` folder.

The preview runs local code with your computer’s permissions. Use trusted projects and keep the address private.

To try the same scene directly in your terminal, run `npm run harbor`. Press **Q** to quit.

## Build your first app

**Set List** is a cue sheet for a musician. Each press of Enter moves to the next part of a song. You’ll change one of its four cues, test it, then turn the app into an HTML file you can open offline.

### 1. Create the project

Start in the `TAF` folder. The first command creates a new folder called `set-list` beside it and installs the tools for a TypeScript project. If that folder already exists, choose a new name in both commands.

```sh
npm run create -- ../set-list --template tsx
cd ../set-list
```

**Stay in `set-list` for the rest of this lesson.** Start the preview at 40 columns by 14 rows.

```sh
npm run dev -- --size 40x14 --reader
```

### 2. Advance one cue

Open the printed address. **Next cue** already has keyboard focus, so pressing **Enter** takes you from **Intro** to **Verse**. Clicking or tapping the button does the same thing.

<img src="docs/readme/set-list.webp" width="425" alt="Set List shows Verse, cue 2 of 4. The progress bar is half full and Next cue is highlighted.">

Press **Shift+Esc** to move to the reading view. It describes the same screen in words, including the progress bar and the focused button. Press **Esc** to return.

<img src="docs/readme/reading-view.webp" width="425" alt="The reader reports Verse, 50 percent progress and focus on Next cue.">

### 3. Make a change

Leave the preview open. In your editor, open **`src/cues.ts`** inside the `set-list` folder. Change `'Chorus'` to `'Solo'` and save. The four cues should now appear in this order.

```ts
export const cues: readonly string[] = [
  'Intro', 'Verse', 'Solo', 'Outro'
]
```

Saving restarts this preview at Intro. Press **Enter** twice. You should see **3 / 4 Solo** and the bar should be 75% full.

<img src="docs/readme/set-list-solo.webp" width="425" alt="The edited app displays Solo as the third of four cues, with Next cue still focused.">

<details>
<summary>How does the button know which cue comes next?</summary>

Open `src/app.tsx` in your project. The [SetList component](src/dev/templates/tsx/app.tsx) remembers the current position in `index`. Here’s the part that connects the button, label and progress bar, with the surrounding layout left out.

```tsx
const [index, setIndex] = useState(0)

return (
  <Stack>
    <Text>{index + 1} / {cues.length}  {cues[index]}</Text>
    <Progress value={(index + 1) / cues.length} accessibleLabel="Set progress" />
    <Button autoFocus onActivate={() => setIndex(i => (i + 1) % cues.length)}>
      Next cue
    </Button>
  </Stack>
)
```

JavaScript counts from zero. Solo is at index 2, so the label shows 3 and the progress bar gets 3 ÷ 4. The button adds one each time you activate it. The `%` operator wraps the position back to zero after Outro.

Try opening the preview address in a second tab. It starts at Intro while the first tab stays on Solo. Each tab has its own **session**, including its own screen, focus and cue position.

</details>

### 4. Test it and take it offline

Close the preview and press **Ctrl+C** in the terminal. Run the starter’s tests.

```sh
npm test
```

You should see three passing tests. They check that the cue and focus survive a resize on two display types and that clicking, tapping and pressing Enter agree. To check your own change in the terminal, run `npm start`, press **Enter** twice, then **Tab** and **Enter** to quit.

Install the tool that bundles the app into a single page and build it.

```sh
npm install -D esbuild
npm run build -- --web
```

In the `set-list` folder, open **`dist/web/index.html`** in your browser. Press **Enter** twice to confirm Solo is there. You can share that one file. The [exported app](docs/web.md) runs in the recipient’s browser without Node or a server.

For the next change, [inspect a component, keep your place across edits or replay a bug](docs/sdk.md). Those commands also run in `set-list`.

## Explore the examples

The [illustrated gallery guide](docs/gallery.md) explains what to try in each demo. Select any screenshot to see it at full size on GitHub.

### Fit an app to the available space

An editor might have room for one paragraph on a phone and a whole workspace on a desktop. [Liner Notes](docs/gallery.md#liner-notes) keeps the same draft while the layout changes. At 40 columns you see the draft. At 80 columns you also see the record sleeve. Look for “One mic on the porch” in both views.

<img src="docs/readme/draft.webp" width="410" alt="A compact editor shows the notes for Dune Fence, ending with One mic on the porch.">
<img src="docs/readme/sleeve.webp" width="410" alt="The same draft appears beside an illustrated record sleeve that previews the new sentence.">

[Responsive layouts](docs/responsive.md) let individual panes react to their width. [TAF Office](docs/gallery.md#office) uses this to keep two documents open even when only one fits on screen.

![Office shows a market plan and visitor chart in Write beside a budget and monthly profit chart in Grid.](docs/readme/office-split.webp)

### Check the same screen on different terminals

[TAF Studio](docs/gallery.md#taf-studio) lets you replay a keypress on several simulated displays. Compare **Light Table** in a browser with the same scene on a simulated 16-color ANSI terminal. The moon’s glow changes, but the trail, summit label and controls remain visible.

<img src="docs/readme/light-table-web.webp" width="410" alt="A blue halo surrounds the moon over a cyan mountain trail.">
<img src="docs/readme/light-table-ansi.webp" width="410" alt="The moon and ridge use fewer shades while the summit label and buttons stay legible.">

An app can also offer a [plain reading view](docs/semantics.md), reduce motion or accept [mouse and touch input](docs/widgets.md#pointer-and-modal-input). [Terminal discovery](docs/client-negotiation.md) is optional. Keep a keyboard path for callers who can only send individual key presses.

### Find an example for your project

Open a new terminal in the original `TAF` folder and run `npm run dev` for the [example gallery](docs/gallery.md#open-the-gallery). In `set-list`, that command opens only your app. Liner Notes, Soundcheck and Pulse Lab have [separate launch commands](docs/gallery.md#separate-demos).

| I want to build… | Start with |
| --- | --- |
| A searchable list, form or editor | [Logbook and Harbor Office](docs/gallery.md#forms-and-lists) |
| A dashboard with charts and meters | [Charts and meters](docs/gallery.md#charts-and-meters) |
| An animated scene or a game | [Drawing and animation](docs/gallery.md#drawing-and-animation) and [Game and cutscene](docs/gallery.md#game-and-cutscene) |
| A sequencer with optional sound | [Stepdeck](docs/gallery.md#stepdeck) |
| Chat with invitations and a live score | [Messages and presence](docs/gallery.md#messages-and-presence) |

## Host apps on a BBS

A **host** accepts connections and decides which apps each person can open. TAF gives each connected person, or **caller**, a separate session. Several apps can take turns using that session without making the caller reconnect.

In [Signal Atlas](docs/gallery.md#signal-atlas), the station list hands control to a receiver. When the caller saves a station, the receiver returns a result and the list draws a star beside the station.

<img src="docs/readme/receiver.webp" width="410" alt="A receiver opens over Low tide and offers Enter to save or Escape to return.">
<img src="docs/readme/bookmark.webp" width="410" alt="Low tide is still selected and now has a star. The list reports one of seven stations saved.">

- [Follow the two keypresses in code](docs/session-guide.md#run-signal-atlas-in-memory) before connecting a real client.
- [Connect over SSH, Telnet or WebSocket](docs/session-guide.md#connect-a-caller) and decide which services the caller can use.
- Run `npm run game-studio` for [Game Studio](docs/game-studio.md), or press **D** in Studio’s sample gallery. Edit Skyglass, rewind a flight, inspect the warden and use `npm run export:game-studio` for the offline editor and four-way preview.
- Run `npm run ashwing` or `npm run ashwing:web` for [Ashwing](docs/game.md#play-ashwing). Forge a sunblade, fight a dragon and decide who gets the winter fire. The example uses ten optional gameplay modules. **V** plays a full run and **T** cycles display tiers.
- Run `npm run tidepost` for [Tidepost](docs/game.md#run-tidepost). Build a lighthouse and offer another player a job across logins. **V** demonstrates both shifts. Run `npm run check:game-persistence` to check real process restarts.
- Run `npm run echo-vault` for [Echo Vault](docs/game.md#explore-echo-vault). Guide four divers through a seeded vault. **X** shows the sonar route, **V** steers automatically and **T** changes tier. Run `npm run check:game-network` for the four-player loopback match and replay.
- Run `npm run roofline` or `npm run roofline:web` for [TAF Game characters](docs/game.md#run-the-rooftops). Jump and dash between rooftops, or press **V** to see an entire run. **T** switches display tiers without restarting.
- Run `npm run night-watch` for [TAF Game AI](docs/game-ai.md). Steal a key, whistle to draw a guard away, and press **I** to inspect the evidence and path behind a guard's decisions.
- Run `npm run star-ferry` or `npm run star-ferry:web` for [TAF Game](docs/game.md). Use the arrows or WASD to collect the stars and reach the dock. Both charts share one persistent boat. **V** engages the pilot. See [drawing with ANSI blocks](docs/game-blocks.md) and use `npm run export:game` to try all six games offline.
- Run `npm run physics` for [Physics Lab](docs/physics.md). Press **Z** for [Silkworks](docs/physics.md#silkworks) to cut a moving flag, bounce jelly or dent a metal panel. Press **X** to fly [Skyline](docs/physics.md#skyline) through a streamed 24 km city. Press **U** for Undertow, then **Space** to breach the dam and float cargo to the lighthouse. **Y** runs the Foundry, **A** opens Rally and **M** opens Breach. Try **I** to inspect a body and **V** to replay the landing. Press **X** in TAF Studio for the physics playground.
- Build a [3D scene](docs/scene3d.md) with textured geometry, terminal shading and camera paths. Try [Scene workshop](docs/studio.md#scene-workshop) inside Studio.
- [Negotiate graphics](docs/client-negotiation.md) for SSH and Telnet callers. The host can show [adaptive image previews](docs/bitmap.md#adaptive-host-graphics) while keeping text menus available.
- [Add a deep link](docs/deep-links.md) so a menu item and a browser URL can open the same screen. Have the host check access on every visit.
- [Run a legacy door or transfer a file](docs/session-guide.md#hand-the-connection-to-a-door-or-file-transfer) and return control to the app.

## Project reference

- [Choose a starter](docs/development.md#start-a-project) for JavaScript, JSX or TypeScript.
- [Use Studio](docs/studio.md) to read sample code, step through a running app or inspect keyboard input.
- [Package your app](docs/sdk.md#package-an-app-for-a-host) for a host to review.

TAF `1.6.0-dev.1` is a development build. The core is an ES module with TypeScript declarations, no runtime dependencies and a minimum Node version of 22.5. SQLite Browser needs a newer Node build. The [source repository](https://github.com/lowtolerance/TAF/tree/experimental/1.7-integration-r1) includes the images and examples. To check a complete checkout, run `npm run verify` from the `TAF` folder after setup.

[Developer guide](docs/development.md) · [Widgets](docs/widgets.md) · [1.6 roadmap](docs/roadmap-1.6.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE) © 2026 lowtolerance
