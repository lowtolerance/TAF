# TAF Embedded

See [native Studio, Pico 2, STM32 and diagnostics](../embedded/STUDIO.md) for the local firmware workflow.

TAF Embedded includes a standalone C runtime for the ESP32-S3, a USB client and seven Studio display profiles. The physical target uses a landscape ST7789 SPI display at 320×240. The other six displays are simulator presets.

## Portable JSX apps

Start with `npm run portable -- checklist` or `npm run portable -- scorekeeper`.
Try `npm run portable -- setlist` for [lists, state hooks and asynchronous countdowns](../embedded/STUDIO.md#e12--dynamic-lists-hooks-and-async-handlers).
Try `npm run portable -- tempo` with the [local companion and Promise guide](../embedded/STUDIO.md#e13--local-requests-and-promises).
Run `npm run portable -- watch` for the [HTTPS and JSON example](../embedded/STUDIO.md#e14--https-and-json).
Run `npm run portable -- forecast` for [JSON strings, decimals, arrays and objects](../embedded/STUDIO.md#e15--json-documents-in-jsx).
Run `npm run portable -- delay` for [decimal arithmetic and string manipulation](../embedded/STUDIO.md#e16--decimal-arithmetic-and-strings).
Run `npm run portable -- notes` for [Unicode and longer strings](../embedded/STUDIO.md#e17--unicode-and-longer-strings).
The [portable compiler guide](../embedded/STUDIO.md#e11--portable-jsx-apps) covers shared state, controls, layout and installing another app in the firmware launcher.

## One pedalboard for desktop and A2

Edit [examples/panel/app.jsx](../examples/panel/app.jsx). From a source checkout
run `npm run pedalboard` to compile and launch it in a desktop terminal.
Run `npm run studio -- --embedded build a2` in the ESP-IDF environment for
the A2 firmware. The [compiler guide](../embedded/STUDIO.md#e10--shared-jsx-pedalboard)
describes the supported JSX and the differences between targets.

## Run the pedalboard offline

A fresh firmware build boots into the native pedalboard. The default build processes stereo audio through an external I²S ADC and DAC at 48 kHz. For a display and buttons alone, disable **Process stereo audio** in menuconfig. Use the [board guide](../embedded/esp32s3/README.md) to check the wiring, configure ESP-IDF and build or flash a dedicated test board. For an existing build check that **Run the pedalboard locally at power-on** is enabled in menuconfig.

Select Boost, Echo or Reverb with Up and Down. Press Select to toggle it and adjust its level with Left and Right. The signal passes through Boost, Echo and Reverb in order. Back fades to dry bypass. Select resumes, while a second Back resets the pedals. Changes stay in RAM until you pause and use [Presets → Save for boot](../embedded/esp32s3/CORE.md). Hold Next for the launcher. See [audio connections and controls](../embedded/esp32s3/README.md#stereo-audio) for the converter format and bench checks.

On Windows or Linux, [process a recording](../embedded/esp32s3/native/AUDIO.md) through the same C effects or [run the controls-only desktop demo](../embedded/esp32s3/native/README.md). Both programs work offline after compilation.

### How a native app works

The [runtime API](../embedded/esp32s3/main/taf_native.h) is a C subset for this 40×15 panel. Applications supply their own C state, input handler and renderer. The [pedalboard](../embedded/esp32s3/main/pedalboard.c) implements the same interaction as the [Studio sample](../examples/panel/app.js). Other JavaScript or JSX apps still need a host.

1. Allocate the runtime and app state in static storage. Call `taf_start` with the callbacks and an LCD span writer. It draws the initial screen immediately.
2. Feed one debounced tap or encoder detent to `taf_dispatch`. The app updates state and returns whether its view needs another render.
3. Render with `taf_text`, `taf_center`, `taf_fill`, `taf_button` and `taf_meter`. Each cell stores a CP437 byte and a packed foreground/background pair. TAF sends only contiguous changes within each row. `taf_refresh(runtime, true)` restores the full display after a panel reset.

Two fixed grids use 2,400 bytes total. The runtime and demo allocate no heap memory. Driver, filesystem, NVS, radio, FreeRTOS and DMA storage are separate. Render and input callbacks run on a single app task. The span writer must finish consuming its cells before returning.

## Draw on a remote screen

A native app can also [send RBI](../embedded/esp32s3/RBI.md), so Relay draws a full-motion view from a few bytes per frame. Run `npm run rbi` for the desktop demo.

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

## Connect the optional USB client

For this mode, disable **Run the pedalboard locally at power-on** in menuconfig, rebuild and flash. The host sends screen updates to this firmware. The standalone firmware ignores host packets.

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

Run `npm run check:embedded` with Node and a C11 compiler (cc on Linux, gcc on Windows, or set CC to the executable). On Linux, run `python3 embedded/check-serial.py` with pyserial installed to exercise the real bridge on an isolated virtual serial port. The npm command checks native startup, sparse RGB565 redraws, desktop controls, parity with the JavaScript demo, Studio, the font and the USB protocol. It also runs the native DSP signal tests, a 64-frame host benchmark and streaming PCM checks. Run just the audio tests with `node embedded/check-audio.mjs`. Building for the chip and testing physical input, display wiring and latency are separate checks.
