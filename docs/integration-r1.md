# TAF 1.7 integration R1

R1 starts from Game Studio G11 (`6536c4e`). It brings the released screen and motion fixes, Quake's area sampling, live presentation choices, the web startup fixes and focused qualification tools into one experimental runtime. It does not merge the separate IDX1 transport, modular packaging or AI work.

## Keep a usable text frame

Start with an ANSI 16 design and visible controls. On each redraw, ask which renderers the current host can use. Keep the user's preferred tier separate from the active one. A host can withdraw pixels, change its palette or resize without restarting an app.

```js
import {presentationTier, presentationTiers} from '@lowtolerance/taf';

function displayFor(ui, preferred = 'ansi16') {
  const caps = ui.capabilities;
  const choices = presentationTiers(caps, caps.graphicsMode);
  const active = choices.includes(preferred) ? preferred : presentationTier(caps);
  return {active, choices};
}
```

A 256-color host with a pixel grant gets ANSI 16, indexed 256 and graphics. RGB stays out of the cycle. Offer graphics only when the app implements the negotiated protocol. A web-only renderer passes `'text'` for a terminal protocol. Plain readers need descriptions of the task and its controls.

Use the [host display](bitmap.md#w104-adaptive-fullscreen-output) for fullscreen RGB565 output. It rechecks the grant and retires its own image before restoring cells. A full writer defers that cell diff until drain. For a web canvas, a queued frame is checked again on delivery. Supply usable fallback cells beneath the image.

## Reproduce the checks

Use a clean checkout with Node 24 or newer. Run `npm ci --ignore-scripts`, `npm run pretest`, then `npm run check:r1`. The same commands work on Windows and Linux. Use `npm run bench:graphics` to measure moving art on an idle host. Compare encoded bytes and paint times separately. The standalone ANSI consumer must fit 17,000 bytes before compression and 8,000 bytes with gzip.

| Check | What must survive |
| --- | --- |
| Kitty and Sixel | Withdrawal, cleanup with a blocked writer, another viewer, authorization to resume and CP437 veto |
| ANSI 16 | Bright lower half on an eight-background client and no extra bytes on a phase-shifted checkerboard |
| Physics Lab, six games and Game Studio | Live tier choices, usable HUD and controls on first fallback, paused stepping and regrant |
| Harbor Office | F2 opens Ports on 40×14 and 20×8 grids. Selecting North Pier returns focus to the filter |
| Star Ferry | Same position, cargo, goal, controls and exit throughout a voyage, including loss of pixels with two stars aboard |
| Horizon and Lantern Run | Plain scene descriptions, pause and navigation across resize, replay progress across a grant change |
| Web exports | First paint and input with restricted browser APIs, plus cancellation of late callbacks |

For new apps, import `assertProgressiveApp` from `@lowtolerance/taf/testing`. The helper compares controls, focus, semantic content within each size and exit values on 80×25, 40×14 and 20×8 grids. Set `requirePixels: true` and choose `withdrawAfter` at a step with a visible image. The test fails if only a startup splash used pixels. See [the qualification tests](../test/testing/progressive.test.js) for positive and negative cases.

Where different sizes expose a command through different panes, test the path to the command. Where tier names differ, compare the actual task state separately. The [task tests](../test/r1-tasks.test.js) show both patterns. Manual review of artwork, physical terminals, assistive technology and real mobile browsers remains separate from automated checks.
