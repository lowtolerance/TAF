# Export an app as one web page

`taf build --web` writes an app, TAF and a page host into a single HTML file. Open it in a browser with JavaScript enabled. When sharing on mobile, a link to a static host avoids attachment preview limitations. It needs no server and makes no requests of its own.

```sh
npm install -D esbuild
npx --no-install taf build --web
```

The result is `dist/web/index.html`. The page takes its title from `label` in `taf.json`. The project supplies esbuild, like its TypeScript, so pin it in the lockfile. TAF's runtime gains no dependency. Add `--json` for the size, whether the audio engine was included and any Node modules a package might ask for.

The live preview (`taf dev`) runs the app in a Node worker and sends frames to the browser. An exported page runs the app itself. Both use the same painter, pointer handling and key release reporting.

## Startup and mobile file previews

Opening an exported page starts the app immediately. Only sound needs a gesture.
The page keeps a startup message visible until it paints a frame and keeps
the controls hidden until the first paint. If a file viewer leaves the
startup message in place, open a hosted copy in a full browser. A file preview
that disables JavaScript cannot run a game. A web view that delays animation
callbacks gets a 35 ms fallback deadline while visible. A local canvas
still holds at most one frame in flight. A delayed paint during rotation
or wake leaves the next frame eligible at the usual rate. Network
transports continue to adapt to slow writes.

If the page cannot create a MessageChannel, the scheduler uses timers.
If the browser blocks object URLs, the optional audio engine can mix
on the page without a worklet. Neither API is required to reach the first frame.

## What the page provides

| Feature | Behavior |
| --- | --- |
| Screen | Fills the window at up to 240×80 cells. Small screens shrink the cells to keep 40 columns, or the number given to `--min-cols` |
| Images | [`Bitmap`](bitmap.md#in-an-exported-page) shows its original pixels, with later text and dialogs above it |
| Keyboard | All TAF keys, with key release for fixed-step apps. Ctrl+C, V, R, T, W and N, Alt and Command stay with the browser |
| Pointer | Clicks, drags and wheel steps for apps that set `pointer:true` |
| Touch | [Game pad, thumb keys and two canvas contacts](touch.md), with Type for text |
| Controller | [Standard gamepad input](editing.md#game-controllers) with per-app bindings and optional analog state |
| MIDI | [Opt-in MIDI input](midi.md) through an explicit Enable MIDI action |
| Sharing | [Versioned public snapshots](editing.md#share-a-small-public-snapshot) in the URL fragment |
| Paste | Text of up to 8,192 characters, delivered as a TAF paste event |
| Reading | A text description of the view and polite announcements for screen readers |
| Reduced motion | Follows the browser setting |
| Sound | Included when `@lowtolerance/taf-audio` is installed. Starts at the first key, tap or click, with a second request on finger release for phones. Device Silent mode remains in effect by default. Uses the app's exported `sounds`, and supports `stream()` |

The app receives these in `ui.services`.

- `page` is `true`. Use it to hide an Exit command that has nowhere to go. When an app does exit, the page offers **Start again**.
- `data` is a [settings store](foundations.md) in this browser's local storage, up to 256 KiB, kept apart by manifest ID. It lasts for one visit where the browser blocks storage.
- `locale` is the browser's language.
- `audio` is present when the engine is installed.

Export `const midi = true` or `const share = true` to request `ui.services.midi` or `ui.services.share` on the standalone page. A caller must still enable MIDI. Use `touchKeys`, `multiTouch` and `gamepad` for the browser controls. The live preview forwards mapped gamepad actions and touch input. The exported page also has local analog state. Keep all of these optional in terminal apps.

## Mobile games and page styling

The standalone build accepts the following named exports from the same module as your app.

```js
export const playbackSession = true
export const touchPad = {
  buttons: [{key:'z', label:'Jump'}, {key:'x', label:'Strike'}, {key:'c', label:'Dash'}],
  system: [{key:'m', label:'Map'}, {key:'escape', label:'Pause'}],
}
```

Use `playbackSession` for apps where players expect sound even with the phone silenced. With the optional audio package installed, a gesture requests the playback category on supported devices. The player releases it when the page hides or the session ends. Only boolean `true` opts in. Browser and device policies can still prevent playback. Check both positions of the Silent switch on a physical device.

The [game pad](touch.md#add-a-sliding-game-pad-to-a-web-export) binds to keyboard actions. It supports diagonals, sliding and chords. A valid pad takes precedence over `touchKeys` in the export. The live development preview still uses the key row. Keep the controls usable through a keyboard alone.

Use two optional UTF-8 files in the project's `src` folder. The build reads them directly and never runs the app to obtain page metadata.

**src/web.json** sets static page metadata and an optional desktop keyboard legend. The title defaults to the manifest label. The legend documents bindings, while the action map and the game pad define input.

```json
{
  "title": "Under the Mountain",
  "description": "Find a path to the summit.",
  "themeColor": "#17383c",
  "controls": [
    {"key":"Arrows", "label":"move"},
    {"key":"Z", "label":"jump"},
    {"key":"Esc", "label":"pause"}
  ]
}
```

All fields are optional. The file limit is 16 KiB. Use plain text for the title (128 characters), description (1024), and up to 16 key and label pairs (32 and 80). Use a six-digit hexadecimal theme color. The build escapes these strings before including them in the page.

**src/web.css** follows the standard styles. Use a regular file up to 128 KiB. Keep assets inline with data URLs or fragment references. Imports and file references are rejected. CSS is part of the trusted app. Preserve keyboard focus indicators and test the layout with a coarse pointer in both orientations.

```css
[data-taf=keys].touch-pad { --pad-base: #17383c; --pad-primary: #ffd05a }
[data-taf=controls] kbd { color: #ffd05a }
```

Use [measured cell dimensions](bitmap.md#in-an-exported-page) to choose a full-screen Bitmap resolution. For a [single-solver build](physics.md), import `createPhysicsWorld` from `@lowtolerance/taf/physics/2d` or `@lowtolerance/taf/physics/3d`. Only the selected solver needs to be installed.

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
