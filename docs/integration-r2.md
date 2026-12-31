# TAF 1.7 integration R2

R2 brings techniques from the later games and Quake renderer into the shared bitmap paths and the earlier applications. It builds on [R1](integration-r1.md).

## Artwork at each tier

Start with legible ANSI 16 art at the smallest useful size. Classic terminals have sixteen foreground inks and eight background colors. Paint two samples together so either one can use bright ink.

```js
import {blockPair, interfaceTheme} from '@lowtolerance/taf/ui/progressive';

const {ch,fg,bg} = blockPair(4,14);
screen.set(x,y,ch,fg,bg);
const theme = interfaceTheme(ui.capabilities, 'ocean');
```

The cell above has a dark blue upper half and a bright cyan lower half. Equal samples use a solid block. If both halves are bright and different, the lower sample uses its dark counterpart. Supply an authored shadow as the third argument, e.g. `blockPair(15,11,1)` for white over a red shadow. Inputs are native color indices. A scene may keep its own swatches and lighting.

Use `presentationTiers` to offer renderers. Use `interfaceTier(ui.capabilities)` to index a local set of four **interface palettes** on each redraw. It returns 0 for classic, 1 for indexed, 2 for RGB and 3 for enhanced truecolor terminal accents with an active Kitty or Sixel grant. An indexed client with pixels still gets palette 1. A truecolor web canvas keeps palette 2 for labels. Neither helper grants a protocol. The presets in `interfaceTheme` adapt control colors without changing the global theme.

## Where to look

| Example | Inspect |
| --- | --- |
| Horizon | Switch scenes, pause and hide the labels. Compare authored sky and water ramps, the silhouette and the pixel plane. |
| Night Harbor | Switch between night and dawn. Watch the tug, lighthouse and reflections, then try 20×8. |
| Light Table | Compare the ridge, trail, summit marker and controls at dawn and night. |
| Charts and Harbor Office | Check the waveform and the selected port at compact widths. |
| Office and Studio | Check selected cards and tabs. In Studio switch the simulated profile independently of the real terminal. |
| Animation, Catalog, Stepdeck, Reader and Workbench | Move focus across controls and verify both the text and its background. |
| Bitmap Plasma and Lantern Run | Compare shade coverage and vertical detail with the original RGB565 pixels, then withdraw the grant. |

The two bitmap paths share footprint sampling, pitch handling and native projection. Shrinking a gradient may use VGA shades. A coherent vertical edge can use left and right blocks. On reduced native half cells a small color change stays anchored until the source moves away from the prior sample. The anchor belongs to the individual display or component and is reset when its grid or palette changes. Full-resolution samples bypass temporal filtering. Existing surfaces, text, original pixel data and app-owned game state are independent of that filter. A resize retires the pending frame for the old grid before a blocked writer can deliver it.

## Review and reproduction

After `npm ci --ignore-scripts` and `npm run pretest`, run `npm run check:r2` on Windows or Linux. The matrix visits the 28 audited examples at 80×25, 40×14 and 20×8 in plain text, ANSI 16, indexed 256, RGB, web graphics and indexed web graphics. It checks raw palettes, decoded CP437 output and withdrawal where an opening frame actually contains pixels. An example may start in text by design, and a resize prompt only proves that the prompt was delivered. Application tests cover switching, navigation, focus and state separately.

Run `npm run bench:r2` for a synthetic checkerboard and a moving stripe with a text HUD in fallback mode. It prints 60 measured calls per case after ten warmups. Timings include projection or encoding and local presentation. Byte totals count accepted packets. They exclude network transit, real client drawing and user response. Kitty sends complete frames. Use a separate visual review for readability, contrast, motion and physical terminal behavior.
