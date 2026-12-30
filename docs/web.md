# Export an app as one web page

`taf build --web` writes an app, TAF and a page host into a single HTML file. Open it from disk, attach it to a message or put it on any static host. It needs no server and makes no requests of its own.

```sh
npm install -D esbuild
npx --no-install taf build --web
```

The result is `dist/web/index.html`. The page takes its title from `label` in `taf.json`. The project supplies esbuild, like its TypeScript, so pin it in the lockfile. TAF's runtime gains no dependency. Add `--json` for the size, whether the audio engine was included and any Node modules a package might ask for.

The live preview (`taf dev`) runs the app in a Node worker and sends frames to the browser. An exported page runs the app itself. Both use the same painter, pointer handling and key release reporting.

## What the page provides

| Feature | Behavior |
| --- | --- |
| Screen | Fills the window at up to 240×80 cells. Small screens shrink the cells to keep 40 columns, or the number given to `--min-cols` |
| Keyboard | All TAF keys, with key release for fixed-step apps. Ctrl+C, V, R, T, W and N, Alt and Command stay with the browser |
| Pointer | Clicks, drags and wheel steps for apps that set `pointer:true` |
| Touch | [Custom thumb keys and two simultaneous contacts](touch.md), with Type for text |
| Controller | [Standard gamepad input](editing.md#game-controllers) with per-app bindings and optional analog state |
| MIDI | [Opt-in MIDI input](midi.md) through an explicit Enable MIDI action |
| Sharing | [Versioned public snapshots](editing.md#share-a-small-public-snapshot) in the URL fragment |
| Paste | Text of up to 8,192 characters, delivered as a TAF paste event |
| Reading | A text description of the view and polite announcements for screen readers |
| Reduced motion | Follows the browser setting |
| Sound | Included when `@lowtolerance/taf-audio` is installed. Starts at the first key, tap or click, with a second request on finger release for phones. Device Silent mode remains in effect unless the app exports [`playThroughSilent`](#play-through-silent-mode). Uses the app's exported `sounds`, and supports `stream()` |

The app receives these in `ui.services`.

- `page` is `true`. Use it to hide an Exit command that has nowhere to go. When an app does exit, the page offers **Start again**.
- `data` is a [settings store](foundations.md) in this browser's local storage, up to 256 KiB, kept apart by manifest ID. It lasts for one visit where the browser blocks storage.
- `locale` is the browser's language.
- `audio` is present when the engine is installed.

Export `const midi = true` or `const share = true` to request `ui.services.midi` or `ui.services.share` on the standalone page. A caller must still enable MIDI. Use `touchKeys`, `multiTouch` and `gamepad` for the browser controls. The live preview forwards mapped gamepad actions and touch input. The exported page also has local analog state. Keep all of these optional in terminal apps.

## Play through Silent mode

An iPhone's Silent mode mutes an exported page by default. That suits an app where sound is an extra. An instrument or a player seems broken instead. Opt in from the entry module.

```js
export const playThroughSilent = true
```

The page then asks for the playback audio category from the first gesture and holds it with a silent loop where the browser ignores the request. Other audio on the phone may stop, as it does for a music app. Leaving the page releases it. Only the value `true` opts in. The setting has no effect in a terminal, the live preview or a page without the audio engine. A custom host decides for itself with `createPageAudio({playbackSession:true})`.

## Limits

- Everything in the page is public, including the source, assets and any text in them. Never bundle a secret.
- There is no `node:fs`, network transport or database. A static import of a Node module in your own code stops the build with `TAF_WEB` and the line in `dist/`. A package that asks for one through a dynamic import gets a clear error only if it makes the call.
- Read assets as modules. `readFileSync(new URL(…))` works in a terminal but not here.
- The app shares one thread with painting. Work that blocks for longer than a frame will be seen.
- Top-level `await` is unsupported in the exported page.
- Sound uses an audio worklet from a blob. Where the page's address or policy forbids that, including a page opened straight from disk, the main thread mixes in blocks of up to 256 frames. The fallback buffers 60 ms ahead and schedules relative to that lead. Stalls can still interrupt playback.
- The generated page uses one inline script. A strict content security policy needs to allow it.

## Put an app in your own page

Import the host directly when you already have a bundler and a design.

```js
import {mount} from '@lowtolerance/taf/web'
import app from './dist/app.js'

const session = mount(app, {
  root: document.querySelector('#terminal'),
  id: 'example.reader',
  minCols: 60,
  services: {scores},
  onExit() { showMenu() },
})
// Later, when the visitor navigates away:
session.close()
```

`root` holds four elements: `<canvas data-taf="screen" tabindex="0">` with a CSS size, `<input data-taf="typing">`, and two elements marked `data-taf="reading"` and `data-taf="live"`. Any button with `data-taf-key="escape"` or another key name sends that key. Give the live element `aria-live="polite"`. Your bundler must supply `Buffer`, `setImmediate` and the Node modules `events`, `string_decoder` and `crypto`. `taf build --web` does this for you.

## Checks

`node --test test/dev/web-build.test.js` builds a disposable project and checks the page, its escaping, repeatability, keys, sizes, storage and Node stand-ins. `node scripts/check-web-export.mjs DIRECTORY` opens exported pages in a browser, where DIRECTORY has `playwright-core` installed. It covers keyboard, touch, exit, restart, listener cleanup and a hidden page.

### Local translations

For standalone export, enable `resolveJsonModule` in the project's TypeScript configuration and import local JSON from inside `src` with a JSON import attribute. The web build checks the source path, emits the corresponding JSON under `dist` and bundles it into the page. Ordinary project and package builds still require JavaScript output. Browser locale hints with POSIX suffixes are normalized before the app starts. Explicit host locale settings take precedence.
