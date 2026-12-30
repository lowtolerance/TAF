# TAF JSX widget library

[Browse the widgets](#widgets) · [Desktop source](desktop) · [Portable source](portable) · [MIT license](../../LICENSE)

**Pick a widget, open its source and take just that file.** Each example shows its own state, keyboard behavior and a working layout. Links to headings open individual examples. Press **Y** on a GitHub source page for a link pinned to that revision.

## Get one component

With a copy of this branch, run the picker from the TAF root. Change the destination to your app's source directory. Existing files are preserved.

```sh
node examples/widgets/get.mjs --list
node examples/widgets/get.mjs progress-card ../my-app/src/widgets
```

In the TAF JSX starter, a `.js` import resolves to the matching `.jsx` source at build time. Import the named component to reuse it. The default export runs the example. This snippet assumes the caller provides a TAF host and render loop.

```jsx
import { ProgressCard } from './widgets/progress-card.js';

/** @param {{done: number}} props */
export function ReviewStatus({done}) {
  return <ProgressCard label="Reviews" done={done} total={12} />;
}
```

**Portable examples** use TAF Embedded E17's single-component JSX dialect. Copy the file to `examples/portable/` in a working checkout and run `npm run build:portable`. This updates the generated desktop modules and native launcher header. To combine a pattern with an existing panel, move the state declarations and JSX into its default function. Keep row positions and button IDs distinct.

## Link a component from the kit

The build below also creates an optional local package with eight desktop components and type declarations. Install the folder in your TAF app, then import only the subpath you use. No registry publication is required.

```sh
npm install --install-links ../TAF/examples/widgets/out/kit
```

```jsx
import { FilterList } from 'taf-widget-kit/filter-list';
```

The [filter example](desktop/filter-list.jsx) shows the parent state and callbacks. Each module depends on the TAF JSX runtime. The demo, gallery and other widgets stay outside that import.

## Run the interactive gallery

Use Node 24 and a disposable checkout. The gallery runs offline after the build.

```sh
git clone --single-branch --branch experimental/jsx-widgets https://github.com/lowtolerance/TAF.git
cd TAF
npm ci --ignore-scripts --no-audit --no-fund
node examples/widgets/build.mjs
```

Open `examples/widgets/out/TAF-Widgets.html`. Try a control with the keyboard or touch, inspect its JSX and copy a component or usage example. A fragment such as `#filter-list` opens a widget directly. **Copy link** gives you a shareable GitHub reference. The separate [kit](KIT.md) builds into `out/kit`. None of the examples are imported by the runtime.

For contributors, add a source file and catalog entry, then rebuild. Run `node examples/widgets/check.mjs --write` to regenerate this page and its previews from TAF frames. Run without `--write` to check them. Use `node examples/widgets/check-native.mjs` for the portable C simulator comparison.

## Widgets

| Example | Target | Source |
| --- | --- | --- |
| [Filtered list](#filtered-list) | Desktop | [filter-list.jsx](desktop/filter-list.jsx) |
| [Detail tabs](#detail-tabs) | Desktop | [detail-tabs.jsx](desktop/detail-tabs.jsx) |
| [Choice row](#choice-row) | Desktop | [choice-row.jsx](desktop/choice-row.jsx) |
| [Confirmation row](#confirmation-row) | Desktop | [confirm-row.jsx](desktop/confirm-row.jsx) |
| [Settings switches](#settings-switches) | Desktop | [switch-list.jsx](desktop/switch-list.jsx) |
| [Page controls](#page-controls) | Desktop | [page-nav.jsx](desktop/page-nav.jsx) |
| [Progress card](#progress-card) | Desktop | [progress-card.jsx](desktop/progress-card.jsx) |
| [Action menu](#action-menu) | Desktop | [action-menu.jsx](desktop/action-menu.jsx) |
| [Gain meter](#gain-meter) | Desktop + S3 | [gain-meter.jsx](portable/gain-meter.jsx) |
| [Mode selector](#mode-selector) | Desktop + S3 | [mode-selector.jsx](portable/mode-selector.jsx) |
| [Session checklist](#session-checklist) | Desktop + S3 | [sound-check.jsx](portable/sound-check.jsx) |
| [Thermostat](#thermostat) | Desktop + S3 | [thermostat.jsx](portable/thermostat.jsx) |
| [Ticket queue](#ticket-queue) | Desktop + S3 | [ticket-queue.jsx](portable/ticket-queue.jsx) |
| [Confirm reset](#confirm-reset) | Desktop + S3 | [confirm-reset.jsx](portable/confirm-reset.jsx) |

## Filtered list

Narrow a list while typing and pick a matching item.

![Filtered list initial screen](previews/filter-list.svg)

**Try** `f` → `m` → `tab` → `down` → `enter`

Reset the selected index to zero whenever the filter changes.

```jsx
import { FilterList } from './widgets/filter-list.js';
```

[View source](desktop/filter-list.jsx) · [Raw JSX](https://raw.githubusercontent.com/lowtolerance/TAF/refs/heads/experimental/jsx-widgets/examples/widgets/desktop/filter-list.jsx) · [Index](#widgets)

## Detail tabs

Switch between labeled panels without leaving the current view.

![Detail tabs initial screen](previews/detail-tabs.svg)

**Try** `right` → `right`

Pass a JSX tree as each page’s content and keep shared state in the parent.

```jsx
import { DetailTabs } from './widgets/detail-tabs.js';
```

[View source](desktop/detail-tabs.jsx) · [Raw JSX](https://raw.githubusercontent.com/lowtolerance/TAF/refs/heads/experimental/jsx-widgets/examples/widgets/desktop/detail-tabs.jsx) · [Index](#widgets)

## Choice row

Pick one preset while keeping the current choice visible as focus moves.

![Choice row initial screen](previews/choice-row.svg)

**Try** `tab` → `enter`

Use short labels and unique values so you can rename or reorder choices.

```jsx
import { ChoiceRow } from './widgets/choice-row.js';
```

[View source](desktop/choice-row.jsx) · [Raw JSX](https://raw.githubusercontent.com/lowtolerance/TAF/refs/heads/experimental/jsx-widgets/examples/widgets/desktop/choice-row.jsx) · [Index](#widgets)

## Confirmation row

Ask a question inline with Cancel focused first.

![Confirmation row initial screen](previews/confirm-row.svg)

**Try** `tab` → `enter`

Name the action after its effect and handle Escape in the containing view.

```jsx
import { ConfirmRow } from './widgets/confirm-row.js';
```

[View source](desktop/confirm-row.jsx) · [Raw JSX](https://raw.githubusercontent.com/lowtolerance/TAF/refs/heads/experimental/jsx-widgets/examples/widgets/desktop/confirm-row.jsx) · [Index](#widgets)

## Settings switches

Toggle independent preferences with a visible on or off label.

![Settings switches initial screen](previews/switch-list.svg)

**Try** `tab` → `space`

Use a unique ID prefix for each group and store values by option key.

```jsx
import { SwitchList } from './widgets/switch-list.js';
```

[View source](desktop/switch-list.jsx) · [Raw JSX](https://raw.githubusercontent.com/lowtolerance/TAF/refs/heads/experimental/jsx-widgets/examples/widgets/desktop/switch-list.jsx) · [Index](#widgets)

## Page controls

Move between numbered pages with arrow keys or buttons.

![Page controls initial screen](previews/page-nav.svg)

**Try** `right` → `right`

Pass a zero-based page index and reset it when the data set changes.

```jsx
import { PageNav } from './widgets/page-nav.js';
```

[View source](desktop/page-nav.jsx) · [Raw JSX](https://raw.githubusercontent.com/lowtolerance/TAF/refs/heads/experimental/jsx-widgets/examples/widgets/desktop/page-nav.jsx) · [Index](#widgets)

## Progress card

Pair a progress bar with a count and percentage.

![Progress card initial screen](previews/progress-card.svg)

**Try** `enter` → `enter` → `enter` → `enter` → `enter`

Pass zero as the total while the number of tasks is still unknown.

```jsx
import { ProgressCard } from './widgets/progress-card.js';
```

[View source](desktop/progress-card.jsx) · [Raw JSX](https://raw.githubusercontent.com/lowtolerance/TAF/refs/heads/experimental/jsx-widgets/examples/widgets/desktop/progress-card.jsx) · [Index](#widgets)

## Action menu

Preview a command before running it and skip unavailable actions.

![Action menu initial screen](previews/action-menu.svg)

**Try** `down` → `enter`

Set disabled per entry and use the command string to route actions.

```jsx
import { ActionMenu } from './widgets/action-menu.js';
```

[View source](desktop/action-menu.jsx) · [Raw JSX](https://raw.githubusercontent.com/lowtolerance/TAF/refs/heads/experimental/jsx-widgets/examples/widgets/desktop/action-menu.jsx) · [Index](#widgets)

## Gain meter

Adjust an input level in five-point steps and mute it without losing the setting.

![Gain meter initial screen](previews/gain-meter.svg)

**Try** `right` → `right` → `enter` → `enter`

When changing the step size, update both boundary checks to keep the level between 0 and 100.

```sh
node examples/widgets/get.mjs gain-meter examples/portable
```

[View source](portable/gain-meter.jsx) · [Raw JSX](https://raw.githubusercontent.com/lowtolerance/TAF/refs/heads/experimental/jsx-widgets/examples/widgets/portable/gain-meter.jsx) · [Index](#widgets)

## Mode selector

Browse three lighting scenes with wraparound arrows and apply a selection with Enter.

![Mode selector initial screen](previews/mode-selector.svg)

**Try** `left` → `enter` → `right`

Use choice for the preview and active for the setting your application reads.

```sh
node examples/widgets/get.mjs mode-selector examples/portable
```

[View source](portable/mode-selector.jsx) · [Raw JSX](https://raw.githubusercontent.com/lowtolerance/TAF/refs/heads/experimental/jsx-widgets/examples/widgets/portable/mode-selector.jsx) · [Index](#widgets)

## Session checklist

Toggle studio tasks and watch their completion total drive a progress bar.

![Session checklist initial screen](previews/sound-check.svg)

**Try** `down` → `enter` → `down` → `enter`

When adding a task, include its flag in both totals and the readiness check, then raise the meter maximum.

```sh
node examples/widgets/get.mjs sound-check examples/portable
```

[View source](portable/sound-check.jsx) · [Raw JSX](https://raw.githubusercontent.com/lowtolerance/TAF/refs/heads/experimental/jsx-widgets/examples/widgets/portable/sound-check.jsx) · [Index](#widgets)

## Thermostat

Use two state hooks to adjust a comfort target and temporarily hold a preset temperature.

![Thermostat initial screen](previews/thermostat.svg)

**Try** `right` → `enter` → `right` → `enter`

Change the room value to test how heating responds above or below the target.

```sh
node examples/widgets/get.mjs thermostat examples/portable
```

[View source](portable/thermostat.jsx) · [Raw JSX](https://raw.githubusercontent.com/lowtolerance/TAF/refs/heads/experimental/jsx-widgets/examples/widgets/portable/thermostat.jsx) · [Index](#widgets)

## Ticket queue

Issue numbered tickets and serve them in order using a four-item list.

![Ticket queue initial screen](previews/ticket-queue.svg)

**Try** `enter` → `enter` → `down` → `enter`

Match the list capacity to the row count in the nested layer and the full-queue checks.

```sh
node examples/widgets/get.mjs ticket-queue examples/portable
```

[View source](portable/ticket-queue.jsx) · [Raw JSX](https://raw.githubusercontent.com/lowtolerance/TAF/refs/heads/experimental/jsx-widgets/examples/widgets/portable/ticket-queue.jsx) · [Index](#widgets)

## Confirm reset

Require a second activation to clear a lap count and offer a way to cancel.

![Confirm reset initial screen](previews/confirm-reset.svg)

**Try** `enter` → `down` → `enter` → `up` → `enter` → `enter`

Keep the original value until confirmation so cancellation needs no backup copy.

```sh
node examples/widgets/get.mjs confirm-reset examples/portable
```

[View source](portable/confirm-reset.jsx) · [Raw JSX](https://raw.githubusercontent.com/lowtolerance/TAF/refs/heads/experimental/jsx-widgets/examples/widgets/portable/confirm-reset.jsx) · [Index](#widgets)
