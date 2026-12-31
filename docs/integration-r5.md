# TAF 1.7 R5 • Small apps and shared runtimes

Start with the smallest package that supports your app. ANSI 16 and keyboard input work in every profile. Adding a renderer leaves the caller's live capabilities in charge. Neither a package choice nor a saved setting grants pixels.

## Ship one file

From a trusted SDK checkout with Node 24 and the locked development dependencies, create an offline starter.

```sh
npm ci --ignore-scripts
npm run create -- ../hello --template minimal
cd ../hello
npm start
node ../TAF/src/dev/cli.js build --standalone
node dist/terminal.mjs
```

This assumes the checkout is named `TAF`. Use the actual path to the SDK if it differs. The last command needs Node and the single output file. The slim starter keeps the local runtime archive in `vendor/` so you can reinstall with `npm ci --offline --ignore-scripts`. Use `--template ui` for a counter with focus, a button and keyboard navigation.

The terminal bundler takes `src/start.js` or wraps the default export of `src/app.js` in a local host. It uses the project's esbuild or the SDK's. It checks that only Node built-ins remain external. Use a package for applications that open asset files at runtime, load native dependencies, launch separate workers or import modules dynamically by a computed name. A browser export still uses `build --web` in a configured JSX or TypeScript project. Use the SDK to develop, test and inspect apps.

## Install one runtime

Run `node src/dev/cli.js runtime ../my-runtime --profile core --json` from the SDK. The destination must be new and its parent must exist. The builder writes ordinary ESM, declarations, license and a package manifest. It runs no installer. The SDK, examples and test suite are excluded from generated runtimes.

| Profile | Use it for | Imports |
| --- | --- | --- |
| core | Text screens, keyboard, session and transport | `@lowtolerance/taf/core` and selected host modules |
| ui | Widgets, state, focus, JSX and layout | `@lowtolerance/taf/ui`, also the slim root |
| web | UI with the browser host, cell painter and web MIDI | UI plus `@lowtolerance/taf/web` |
| full | Existing applications that rely on the complete public runtime | Original root and all runtime entries |

Core is the default. App presets default to UI and add the interactive root. Explicit subpaths are the most portable choice across profiles. The complete SDK keeps its existing root exports. The plain UI entry excludes fixed-step simulation. Use `@lowtolerance/taf/ui/interactive` for simulated time, Bitmap nodes and a drawing surface. Host protocol encoders are separate. The `graphics` feature also exposes terminal bitmap encoding.

Pass `--feature NAME` once for each extra public subpath you need. For example, `--feature physics/2d` selects only that solver interface. Install its pinned optional peer separately in the consumer. `--feature term/client` supplies negotiation. `--feature term/indexed` adds native IDX1 presentation. The original `--feature voxel` still means world only. `--feature voxel/full` includes both the renderer and the world entry. Select game modules individually, for example `--feature game/blocks`. The general game entry does not imply every extension.

## Share a runtime

Use the app presets when several of the supplied examples live under a common host. The builder takes the union of their public entry points. The app sources and third-party solvers are supplied separately.

| Preset | Selected work |
| --- | --- |
| craft | Voxel engine and world, local terminal and Telnet host paths |
| physics-lab | Both physics interfaces, 3D, voxel world and terminal launcher |
| game-studio | 2D, block art and game editor |
| ashwing | 2D, block art, combat, inventory, abilities, quests and related game modules |

From the SDK, build and check a new package before the host uses it.

```sh
node src/dev/cli.js runtime ../games-r5 --app craft --app physics-lab --app game-studio --app ashwing --json
node src/dev/cli.js runtime ../games-r5 --app craft --app physics-lab --app game-studio --app ashwing --verify --json
```

You can also import `buildRuntimePackage` and `verifyRuntimePackage` from `@lowtolerance/taf/dev`. Both take the same options and return the selected entries, file count, bytes and SHA-256 digest. Verification derives the expected files from the trusted SDK, checks exact contents and rejects missing, linked or extra entries. It does not import the staged code. The digest covers the generated files. App source and external peers require separate review.

1. Keep a complete installation in a fresh versioned directory. Place the host and app sources below the same parent as its `node_modules`. Install the runtime as `node_modules/@lowtolerance/taf` with its optional peers alongside it. Avoid nested copies that could give the app and host different session state.
2. Verify the installed package directory with the same SDK, profile, apps and features. Use the returned digest to distinguish variants that share the same development version. Check the selected solver versions separately.
3. Exercise the staged apps in a fresh process. Keep the previous directory available. Let the host route new sessions to the tested installation, with existing sessions finishing on their original runtime.
4. For rollback, point new launches at the complete previous installation. Mixing individual files between versions can leave a running process with incompatible module instances. The CLI only creates and checks files. The host owns activation and rollback.

## Reproduce

- `npm run check:r5` exercises both offline starters, runtime selections, grants and all four tiers, then runs the shared package and size checks.
- `npm run check:r5-apps` packs and installs isolated and shared variants, drives real controls in four apps, removes web pixel grants and replays a staged rollback. The test uses local memory transports and fresh Node processes. It never changes a live host.
- `node scripts/check-bundle-size.mjs --json` reports raw and gzip bytes for the standalone fixtures and installed bytes for the profiles. The hosted fixture is a compressed app payload for an existing host.
- `npm run check:physics-package` checks optional solvers independently. `npm run verify` runs the broader repository checks.

A shared installation saves duplicated package files. Per-process memory, network bandwidth and rendering speed are separate measurements.
