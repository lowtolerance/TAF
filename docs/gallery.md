# TAF 1.6 example gallery

[Back to the README](../README.md) · [Studio](#taf-studio) · [Forms and lists](#forms-and-lists) · [Documents and data](#documents-and-data) · [Drawing and animation](#drawing-and-animation) · [Games](#game-and-cutscene) · [Music](#stepdeck) · [BBS apps](#bbs-apps) · [Separate demos](#separate-demos)

## Open the gallery

After [setting up TAF](../README.md#run-night-harbor), open a terminal in the **TAF repository** and run the following command. Stop any other preview with **Ctrl+C** first.

```sh
npm run dev
```

Open the address the terminal prints. Use the tabs across the top to select an app. Scroll that row sideways to see more. Choose **Restart** in the toolbar to reset an example. Switching tabs starts a fresh session, so finish an exercise before switching.

The gallery has 19 tabs. [Liner Notes, Soundcheck and Pulse Lab](#separate-demos) each have their own launch command. The screenshots show the browser preview, including Studio simulations. Select an image on GitHub to enlarge it.

### Open a specific example

A **deep link** opens a particular screen inside an app. Add one of the paths below to your gallery address. For example, if the terminal printed `http://127.0.0.1:3000`, open `http://127.0.0.1:3000/stepdeck/pattern/3`.

- `/stepdeck/pattern/3` opens [Stepdeck](#stepdeck) with **Shuffle** selected.
- `/office/grid` opens the [Office](#office) sample budget in Grid.
- `/studio/project/bitmap/files` opens the Bitmap Plasma source in [TAF Studio](#taf-studio).

These paths work in the gallery. To support the same kind of shortcut in your own host, [register a destination](deep-links.md).

## TAF Studio

Studio lets you repeat an action on different displays or stop a running app to inspect it. Start each exercise on the **TAF Studio** tab with a fresh session.

### Compare two displays

The first sample is **Light Table**. Press **Enter** to switch the trail to night in the full-color browser view. Press **C** to repeat that keypress on a simulated 16-color terminal using the CP437 character set. The glow around the moon changes, while the summit elevation and keyboard controls remain legible.

<img src="readme/light-table-web.webp" width="410" alt="A moon with a smooth blue halo lights the cyan trail.">
<img src="readme/light-table-ansi.webp" width="410" alt="The same trail and buttons in the classic terminal palette.">

**C** cycles through browser, classic ANSI and modern UTF-8 profiles. **Z** changes size. **N** shows a text replay. **F** enlarges the scene and **Esc** returns. These are [display simulations](studio.md#simulator-and-live-preview). Check your intended terminal as well.

### Pause Night Harbor

1. Choose **96×30** or larger in the browser size menu to leave room for the tools.
2. From Light Table, press **G** twice to select Night Harbor. Press **L** to run it live. The harbor now receives your keys.
3. Press **F8** to give Studio the keyboard, **P** to pause and **3** to see the components that make up the scene.

![The paused harbor sits beside a list of its components, a description of the scene and the focus order of the controls.](readme/studio-live.webp)

Use **.** to advance one interval or **,** to jump to the next framework timer. **4** shows input events and **5** shows frame statistics. **Q** in the tools stops the sample. [Studio’s clock](studio.md#live-controls) controls framework time. Network operations and ordinary JavaScript timers may continue.

### Preview optional client features

These tools appear in the page header when **TAF Studio** is selected.

**Glyph Studio** shows how a custom character will look on SyncTERM. Toggle a pixel on the left. The tile changes while its fallback stays `#`. The transfer menu simulates a cache hit, a miss or a text-only terminal. [Using a custom font](terminal-fonts.md#glyph-studio) in a real session requires host permission.

<img src="readme/glyph-studio.webp" width="420" alt="A tile drawn on an eight-by-sixteen pixel grid is paired with its ordinary number sign fallback.">

**Effects** shows how the browser can animate a single message from the host. Choose **Ring**, press **Replay** and open **Event payload**. The browser draws the expanding ring locally. The host still draws the underlying scene. See [client-rendered effects](client-negotiation.md#w1011--client-rendered-cell-effects).

<img src="readme/effects.webp" width="420" alt="An animated ring around an at sign is driven by one 85-byte message.">

## Forms and lists

### Logbook

Open a station with **Enter**. Press **Tab** to move through the name, frequency, favorite checkbox and notes. **Ctrl+S** saves changes for this visit. Back in the list, use **Space** to sort the selected column.

<img src="readme/logbook.webp" width="600" alt="The Low tide station form has a frequency field, a favorite checkbox, notes and Save and Cancel buttons.">

The [Logbook source](../examples/logbook/app.jsx) combines a sortable table with a [validated form and multiline editor](data-entry.md). For a simpler example, open **Checklist**. Choose **Delete**, then **Cancel**. Repeat the same sequence with the keyboard and a mouse to check [focus after a dialog closes](focus.md).

### Harbor Office

This sample is a port directory. Use it to see how a tree, a search box and a table work together.

1. Choose **80×25**. Press **→** to expand All vessels and **↓** to select North Pier.
2. Press **Tab** twice to reach the filter. Type `egret` and press **Enter** to focus the matches.
3. Press **Space** to sort and **Enter** to display the selected berth. Change the size to **40×14** and press **F2** to switch between panes.

<img src="readme/harbor-office.webp" width="640" alt="Egret 4 is selected among the North Pier matches. The footer identifies berth 52.">

[Harbor Office source](../examples/harbor-office/app.jsx) · [Trees, split panes and data grids](declarative.md#c3-workspaces)

### Harbor Dispatch

Press **L** to follow the watch log and **A** to add a report. Press **H** for help. While the dialog is open, keyboard actions go to it. Press **Esc** to return to the log.

<img src="readme/dispatch.webp" width="550" alt="A Help dialog takes focus over the watch log and shows how to follow new reports.">

[Harbor Dispatch source](../examples/dispatch/app.jsx) · [Scrolling text, commands and dialogs](declarative.md#c2-component-contracts)

### Workbench

Press **Enter** to start the Design timer. Wait a few seconds and press **R** to reverse the rows. The timer keeps running beside Design, and the highlighted Pause button moves with it. A stable key tells TAF which task owns the timer even when its position changes.

<img src="readme/workbench.webp" width="550" alt="Design is now below Build. Its timer has reached two seconds and Pause still has focus.">

[Workbench walkthrough](workbench.md) · [How components remember state](components.md)

## Documents and data

### Office

[TAF Office](../examples/office/README.md) contains four editors. **Write** edits Markdown, **Grid** works with spreadsheets, **Deck** makes presentations and **Base** works with SQLite databases. The gallery gives you a temporary workspace with sample files.

**Compare a plan with a budget.** Set the size to **132×43** and open **Market budget.grid**. Select **Office** at the top left, then open **Market plan.md**. Press **F9** to pair the two tabs.

![A plan and a visitor chart in Write sit beside the monthly budget and profit chart in Grid.](readme/office-split.webp)

Use **F6** to switch sides. Press **F10**, then **←** or **→** to move the divider. Press **Enter** to return to editing. Below 89 columns, F6 still switches between the two documents.

**Reorder a presentation.** Return to the Office start page, open **Market pitch.deck** and press **F4**. Use the arrows to select a slide. Hold **Shift** and press an arrow to move it. Press **Enter** to edit and **F5** to present.

<img src="readme/slide-sorter.webp" width="720" alt="Deck's slide sorter shows a title, a bullet list, a chart and a two-column slide.">

### SQLite

[SQLite Browser](sqlite.md) is a separate, **read-only** database viewer. Its gallery tab needs Node’s SQLite authorizer. Use Node 24.22 or newer.

Press **Enter** on the first album in the sample music catalog, then **1** to follow the link to its artist. Press **Esc** twice to return. **Q** opens the sample query and **F8** plots the results. **←** and **→** change the metric.

<img src="readme/sqlite.webp" width="580" alt="A horizontal bar chart compares average album prices by artist for the sample query.">

### Charts and meters

Press **Space** to switch the same measurements between a line, columns and horizontal bars. Compare the full chart with the small trend line below it. The meter shows the current value, while the waveform displays a separate sample signal.

<img src="readme/charts.webp" width="600" alt="A line chart is followed by a compact trend, a load meter at 49 percent and a cyan waveform.">

[Chart sample source](../examples/charts/app.jsx) · [Build a chart or meter](declarative.md#c4-charts-and-meters)

## Drawing and animation

### Horizon

Press **←** and **→** to change landscapes. **Space** pauses the animation and **H** hides the labels. The [drawing loop](../examples/horizon/app.js) uses colored characters to create the sky, trees and reflections.

![The sun sets over a lake between dark pine trees in Horizon’s Ember Lake scene.](readme/horizon.webp)

### Light Table and Night Harbor

**Light Table** draws an elevation profile on a [layered surface](graphics.md). Press **N** to change the light. With full motion enabled, **M** alternates between a moving trail marker and a still summit view.

**Night Harbor** uses a [timeline](animation.md) to keep the wake, tug and lighthouse beam together. Drag the seek bar to the middle or pause with **P** and step with the arrows. The tug reaches the beacon six seconds into the twelve-second crossing.

![The harbor at dawn. Playback buttons and the seek bar share the character grid with the scene.](readme/night-harbor.webp)

### Bitmap Plasma

Press **Space** to freeze the moving colors, **C** to change the palette and **H** to overlay help. The [sample](../examples/bitmap/app.js) draws a 320×200 image. In this browser view, each character cell carries two samples of the image.

<img src="readme/bitmap.webp" width="510" alt="Colored half-block characters form diagonal ribbons of red, green and blue.">

On supported terminals the [Bitmap component](bitmap.md) can use Kitty graphics or Sixel for the original pixels. The host must allow it and the image must have the screen to itself. Overlaying help brings the display back to text.

### TinyCode

Choose **Phase Shift** and press **Enter**. **Space** pauses the wave. Press **S** to open the JavaScript drawing it. Only run sketches you trust.

<img src="readme/sketch.webp" width="410" alt="A wave made of multicolored shaded characters.">
<img src="readme/sketch-source.webp" width="410" alt="TinyCode shows the 126-byte loop that draws the wave and lists the plotting functions.">

[Write a TinyCode sketch](views.md#tinycode)

## Game and cutscene

Press **Enter** to launch. Move the ship `>` toward the star `*` with the arrows, **WASD** or a click. Eight taps of **→** from the starting position will dock the ship. Press **R** to replay.

<img src="readme/docking.webp" width="520" alt="The ship has moved three times toward its target. The range display shows five moves left.">

This [turn-based game](../examples/game/app.jsx) draws a [window onto a larger map](sprites.md) and keeps the [status and dialogue](declarative.md#c6-games-and-cutscenes) fixed around it. For an example that advances with time, try [Pulse Lab](#pulse-lab).

## Stepdeck

Stepdeck is a drum machine. Each row is an instrument. Each column is one of 16 steps in the loop.

1. Press **F2**, choose **Shuffle** and press **Enter**. You can also [open this pattern directly](#open-a-specific-example).
2. Press **P** to play. Watch the highlighted column and enable **Sound** to hear the drums.
3. Move to a pad with the arrows and press **Enter** to toggle it. **U** undoes the edit and **R** restores it.

<img src="readme/stepdeck.webp" width="650" alt="Stepdeck plays Shuffle across four rows of kick, snare, hi-hat and clap pads.">

The [sequencer](../examples/stepdeck/app.jsx) uses one [interactive surface](views.md#pick-a-surface-cell) for all 64 pads. [Touch controls](touch.md) and a [gamepad](editing.md#game-controllers) can trigger the same actions. In the standalone web export, the user can enable [MIDI input](midi.md) and [share a pattern](editing.md#share-a-small-public-snapshot). The link contains the selected steps and tempo, so anyone with it can read them. See [pattern controls and timing](development.md#stepdeck) for more.

## BBS apps

### Signal Atlas

Select **Low tide** and press **Enter** to open its receiver. Press **Enter** again to save. The list gets the result and resumes with a star beside the station. The bookmark lasts for this visit.

<img src="readme/receiver.webp" width="410" alt="The receiver offers to save Low tide or return without saving.">
<img src="readme/bookmark.webp" width="410" alt="Low tide has a star and the list reports one saved station.">

[Signal Atlas source](../examples/signal-atlas.js) · [Follow the handoff between two apps](session-guide.md#run-signal-atlas-in-memory)

### Catalog

Press **↓** to choose Community board. Press **Enter** to open it, **N** for the next bulletin and **Esc** to return. The same board stays selected. Press **L** to switch between English and Spanish.

The [catalog](catalog.md) displays approved apps. It also demonstrates [localization](localization.md) and how a child app receives the caller’s language preference. [Check a translation](translation-tools.md) before distributing it.

### Messages and presence

This example simulates two people locally. Press **3** to open the alerts and **Enter** to watch Lee’s score without leaving the conversation. Press **A** to add a point.

<img src="readme/invitation.webp" width="410" alt="An alert offers to show Lee’s public score.">
<img src="readme/spectator.webp" width="410" alt="A small panel above the checkpoint log shows Lee at 21 points.">

**F** expands the score, **P** puts it back over chat and **X** revokes access. The [spectator view](declarative.md#c5-messages-and-presence) clears when access ends. The host decides who can watch and whether the feed needs a delay.

[Demo source](../examples/social/app.jsx) · [Presence and invitations](foundations.md)

## Separate demos

Stop the gallery with **Ctrl+C**. These examples run individually from the **TAF repository**. For each browser preview, open the printed address and stop the server before starting another example.

### Liner Notes

From the `TAF` folder, run `npm run workspace:web` and open the printed address. Set the size to **40×14**, add a sentence to the draft, then switch to **80×25**. Your edit appears on the record sleeve. At **132×43**, a record list opens alongside both panes.

<img src="readme/draft.webp" width="410" alt="A draft for Dune Fence ends with One mic on the porch.">
<img src="readme/sleeve.webp" width="410" alt="The new line also appears below the striped cover on the sleeve.">

Drag the divider or focus it with **Tab** and use the arrows. The cover art reacts to the width of its own pane. See the [source](../packages/kit/example/workspace.jsx), [responsive layouts](responsive.md) and the [optional Kit](../packages/kit/README.md).

### Soundcheck

Run `npm run soundcheck:web`. Press **P** before enabling sound. Watch the four tracks progress in silence, then choose **Sound** to hear the test pulses. **T** triggers a test effect.

<img src="readme/soundcheck.webp" width="580" alt="The four tracker channels advance with the playback status set to silent.">

The [optional audio engine](../packages/audio/README.md) plays tracker modules, samples and synthesized effects. [Audio controls](audio.md) manage playback. [Timed cues](tick-audio.md) tie effects to simulation steps.

### Pulse Lab

Run `node src/dev/cli.js start examples/pulse-lab/src/app.js` in a terminal. Move with the arrows and press **Space** to send a pulse. **B** sets a target. Press **Esc** and then **Q** to quit.

[Pulse Lab](../examples/pulse-lab/src/app.js) uses a [fixed time step](fixed-step.md). While the display is catching up, the simulation can keep tracking how long the pulse has been expanding.

[Back to the gallery index](#taf-16-example-gallery) · [Return to the README](../README.md)
