# Undo, snapshots and controllers in 1.6

## Undo and redo

Create one history per open document per caller. Store only editable JSON data.
Leave live audio handles, other users' state, permissions and storage outside it.

```js
import {createUndoHistory} from '@lowtolerance/taf';
const history = createUndoHistory({title:''}, {limit:100, maxBytes:1048576});
history.commit({title:'A'}, {group:'title'});
history.commit({title:'Ab'}, {group:'title'});
history.endGroup();
const original = history.undo();
const updated = history.redo();
```

Read `history.value` for an independent copy. Consecutive commits sharing a
group form one undo step, useful for typing or a drag. End the group on blur
or release. An unchanged commit keeps redo intact. A divergent edit discards
redo. Use `canUndo` and `canRedo` for controls, and `reset(model)` on a new
document. The history evicts oldest snapshots to fit both limits. A single
snapshot that exceeds the byte budget throws before modifying history.

## Share a small public snapshot

Export `const share = true` from an app built with `taf build --web`. The
page supplies `ui.services.share`. Use an explicit Share action. The browser
shows a selectable link and requests clipboard or native sharing only from
the corresponding button. The web host sends no request to store the data.

```js
const shared = ui.services.share?.read(x =>
  x !== null && typeof x === 'object' && Number.isInteger(x.page) && x.page >= 1 && x.page <= 20);
let page = shared?.page ?? 1;
function sharePage() { ui.services.share?.open({page}); }
```

Anyone with the link can read and edit it. Include only chosen public fields,
never tokens, session IDs, personal information or file paths. Check shape,
bounds and types before use. Sharing grants no permissions. Reload the target
page to import. Opening a link should never publish, save, or start playback.

A host can import `createShareLinks` from `@lowtolerance/taf/share` and supply
`{app:'example.reader',baseURL:'https://example.org/reader',version:1}`.
Call `href(value)` and `read(link,validate)`. The base URL must be trusted.
Query strings and old fragments are dropped. Without an HTTPS or loopback
page address, share the fragment alone and append it to the same offline
page on the other device. The codec uses at most 2048 UTF-8 JSON bytes and
4096 URL characters. Invalid payloads, a different app or version, and failed
validators return undefined. Use the existing [intent router](intents.md)
for authenticated operations and document handoffs.

## Game controllers

The web preview and exported page recognize an app module's `gamepad`
export. Set it to true for standard navigation or name only the controls
you want. For direct web mounts, pass the same option to `mount`.

```js
export const gamepad = {
  left:'left', right:'right', up:'up', down:'down',
  south:'enter', east:'escape', west:'u', north:'r', start:'p'
};
```

The default maps the D-pad and left stick to arrows, south and Start to
Enter, east to Escape, west to Space, north to Tab and the bumpers to Page
Up and Page Down. A custom map replaces the defaults. It also supports
select, leftStick, rightStick, leftTrigger and rightTrigger. Map to a named
key or one printable ASCII character. The first connected standard-layout
controller feeds the same held-action reader as the keyboard. Press at
0.55 and release below 0.35 avoid toggling near the threshold. Unplugging,
losing focus, switching readers or closing clears held inputs. A user may
need to press a hardware button before the browser exposes the device.

Exported pages also expose `ui.services.gamepad?.state` while connected
and focused. Read it during a tick for proportional steering. Axes x, y,
rx and ry range from -1 to 1 with a central dead zone. Each trigger ranges
from 0 to 1. The frozen buttons list contains logical names. A preview
worker receives only mapped keys. Always retain keyboard navigation.

## Stepdeck

The existing step sequencer combines these APIs. U or F7 undoes an edit,
R or F8 redoes one, and S opens Share on an opted-in page. Only the selected
16-step grid and tempo travel in the link. It opens stopped in the fourth
slot. F3 through F6 audition the four percussion lanes and F9 toggles playback.
The [touch row](touch.md) maps the same actions. The [MIDI](midi.md) input
listens for note-on 36, 38, 42 and 39. Live hits leave the pattern unchanged.
The sequencer requests each subsequent hit up to 12 ms early, with the
remaining time supplied as `delayMs` to the [audio service](audio.md).
