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
