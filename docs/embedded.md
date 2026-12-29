# TAF Embedded

Run a TAF app on a computer and use a small device for its screen and controls. The experimental branch includes seven Studio profiles, a simulated pedalboard and firmware for **one physical target**, an ESP32-S3 with a landscape ST7789 SPI display. The other six displays are simulator presets. Standalone execution of arbitrary JavaScript on the microcontroller is outside this implementation.

## Try it without hardware

In a checkout of `experimental/taf-embedded`, use Node 24 and run the following.

```sh
npm ci --ignore-scripts
npm run studio:web
```

Open the loopback URL printed by the command. Press **X** in the sample gallery to open Control Panel. Use Up and Down to select Boost, Echo or Reverb. Enter toggles the selected pedal. On panels with Left and Right, those buttons change its level. The sample models the controls only and produces no audio.

- **D** from Studio runs the current app in Devices. Local project execution requires the existing `--trust-project` grant. Use this only for projects you trust.
- **1–7** or **[** and **]** select a display. Each switch starts a fresh app with that device's capabilities. **R** restarts it.
- **+** and **−** turn the simulated dial. **Backspace** sends Back to the app. **Esc** returns to Studio.
- Use **H J K L** to pan a clipped display. The minimum Studio window is 40×12. Use 110×35 to see the largest display with the side panel.

| Key | ID | Pixels | Grid | Presentation | Ceiling |
| --- | --- | --- | --- | --- | --- |
| 1 | esp32s3 | 320×240 | 40×15 | 16 colors, buttons and dial | 20 fps |
| 2 | oled | 128×64 | 21×8 | Mono, four buttons | 10 fps |
| 3 | square | 240×240 | 30×15 | 16 colors, pointer | 20 fps |
| 4 | tft | 480×320 | 60×20 | 16 colors, pointer | 30 fps |
| 5 | eink | 296×128 | 37×8 | Light background, four buttons | 1 fps |
| 6 | linux | 640×480 | 80×30 | UTF-8, RGB, pointer | 60 fps |
| 7 | lcd | 80×16 active dots | 16×2 | ASCII, four buttons | 5 fps |

The simulator enforces grid size, palette, controls and frame limits. It uses Studio's own cell font. It cannot measure physical refresh time, ghosting, power or RAM usage. Grid estimates exclude working memory, font and transfer buffers. Very small screens require layouts designed for them. Apps that require a larger grid may show their resize message.

## Use a device profile in a host

```js
import {openPreviewSession} from '@lowtolerance/taf/dev';
import {deviceProfile,deviceKey,simulateFrame} from '@lowtolerance/taf/embedded';

const panel = deviceProfile('esp32s3');
const {cols,rows,display,reducedMotion} = panel;
const session = await openPreviewSession({
  entry:'examples/panel/app.js', cols, rows, display, reducedMotion,
  onFrame({frame}) {
    const snapshot = simulateFrame(frame,panel);
    console.log(snapshot.ch.join('').slice(0,cols*3));
  },
});
session.key(deviceKey('select'));
await session.close();
```

Import `deviceProfiles` for the frozen preset list. A display callback can return a promise. While it is pending the worker coalesces redraws. The LCD pages through one pedal at a time, with a fixed glyph palette. The OLED and e-paper displays use a 16-color app view with reduced motion and a final contrast pass. In packed modes the host maps unsupported glyphs to CP437 fallbacks, preserves wide-cell positions, folds bold into bright foreground, applies reverse video, renders the caret and drops other text attributes.

## Connect the ESP32-S3

The development host and firmware are in the [repository checkout](https://github.com/lowtolerance/TAF/tree/experimental/taf-embedded/embedded). See the [board guide](../embedded/esp32s3/README.md) for pins, toolchain, configuration and flashing. Run `npm run embedded -- --port COM4` on Windows or `npm run embedded -- --port /dev/ttyACM0` on Linux, substituting the actual device port. This requires Python 3.8+ with pyserial 3.5. Pass a trusted app path after the port to replace the built-in demo. Close any monitor using that port first.

Use `node embedded/panel.mjs --stdio` for a binary duplex pipe with a custom bridge. Keep diagnostic text off both data streams. This protocol assumes a trusted local cable. It has no authentication or network listener.

### Panel protocol v1

All 16-bit fields are little-endian. A packet contains ASCII TF, version 1 and type (one byte each), sequence and payload length (two bytes each), at most 1,200 payload bytes, then CRC-16/CCITT-FALSE over header and payload. The CRC starts at 0xffff with polynomial 0x1021, no reflection and no final XOR.

| Type | Direction | Payload |
| --- | --- | --- |
| 1 FULL | To panel | 600 cells in row-major order. Each pair contains CP437 glyph, then background in the high nibble and foreground in the low nibble. |
| 2 DELTA | To panel | Sorted, disjoint runs with 16-bit start cell, 16-bit count and pairs. Only the successor sequence modulo 65,536 is valid. |
| 3 ACK | To host | Empty. Echo the displayed sequence after painting. |
| 4 RESYNC | To host | Empty. Request a complete redraw on boot or lost state. |
| 5 KEY | To host | One byte, 0–7 for up, down, left, right, Enter, Escape, Tab and Shift+Tab. Sequence identifies the visible screen. |

The host only compares against the latest acknowledged grid. It skips identical updates, falls back to a full frame when cheaper and sends at most one outstanding frame. On timeout it retries with a full frame up to three times. On a USB disconnect restart the host once the port is available again.

## Verify the checkout

Run `npm run check:embedded` with Node and a C11 compiler (cc on Linux, gcc on Windows, or set CC to the executable). On Linux, run `python3 embedded/check-serial.py` with pyserial installed to exercise the real bridge on an isolated virtual serial port. The npm command checks Studio, CLI round trips, the generated font and compatibility between JavaScript and the portable C decoder. Building for the chip and testing physical input, display wiring and latency are separate checks.
