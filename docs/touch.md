# Touch controls in TAF 1.6

The development preview and self-contained web export support two independent ways to use touch. Use a key row for games and shortcuts. Enable canvas contacts when the app needs the positions of two fingers, for example on a pair of instrument pads. Both features are optional. Keep a keyboard path for every operation on SSH, Telnet and local terminals.

## Add large keys

Export the row from the app entry module. It works alongside the app's existing keyboard handlers.

```js
export const touchKeys = [
  {label:'Left', key:'left'},
  {label:'Right', key:'right'},
  {label:'Fire', key:'space'},
  {label:'Back', key:'escape'},
]
```

Use one to eight distinct keys. A key can be a printable ASCII character, `space`, a direction, `enter`, `escape`, `tab`, `backtab`, `backspace`, `insert`, `delete`, `home`, `end`, `pageup`, `pagedown`, or `f1` through `f12`. Labels must be nonempty text up to 16 UTF-16 code units. Control characters, directional overrides and invalid rows fall back to the standard controls. Labels are rendered as text.

With a [keyboard action map](input-1.6.md), hold Left with one finger and press Fire with another. Releasing or cancelling either finger leaves the other active. Pressing the same logical key on a physical keyboard and a touch control holds it until both sources release it. Tab, Backtab and Escape stay discrete. Ordinary key readers receive one key per press. Focus loss clears held actions.

## Read two canvas positions

Export `multiTouch` only for an app that handles finger input across its whole canvas. Without this grant, single-finger taps and drags continue through the regular pointer reader. A physical mouse and the key row work in either mode.

```js
export const multiTouch = true

// Call once inside the app, then run the returned cleanup in a finally block.
function connectPads(ui, update) {
  const pads = new Map()
  return ui.services.touch?.subscribe(({id, phase, col, row}) => {
    if (phase === 'down' || phase === 'move') pads.set(id, {col, row})
    else pads.delete(id)
    update(pads)
  })
}
```

Each contact has a stable slot, 0 or 1, and zero-based terminal coordinates. A third contact is ignored until a new press starts with a free slot. A contact ends with `up` or `cancel`. Leaving the canvas, losing capture, hiding the page, losing focus or changing the grid cancels affected contacts. The preview may combine consecutive moves to the latest cell per finger. Treat cancellation as cleanup and avoid triggering an activation on it. Use the view's `invalidate()` when contact state changes.

A custom web host can pass `touchKeys` and `multiTouch` to `mount` from `@lowtolerance/taf/web`. Include a container marked `data-taf="keys"` for the row. Its original controls return on close. The optional service type is `TouchService` from the same module. Hosts without this service can use the same application through ordinary keys.

## Check both browser hosts

Run `node --test test/dev/touch.test.js test/action-map.test.js` for transitions and fallback. With Playwright Core installed in a separate directory and Chrome available, run `node scripts/check-touch.mjs /path/to/browser-tools`. Set `TAF_CHROMIUM` to use a particular Chromium executable. The check drives two contacts on an exported file and a disposable loopback preview.
