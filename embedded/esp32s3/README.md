# TAF on ESP32-S3

**Standalone is the default.** After flashing, power the board and the pedalboard opens directly from flash. The C runtime handles controls, state and rendering on the chip. No computer, network or serial connection is needed to play with the demo. Boost, Echo and Reverb simulate pedal settings. They do not process audio.

The optional **USB client** build displays apps running on a computer. Both builds draw a 40 × 15 grid of CP437 cells with a local 8 × 16 font in 16 colors.

## Reference wiring

Use an ESP32-S3 board and a 240 × 320 ST7789 SPI display in landscape orientation. Check the board schematic, [ESP32-S3 pin restrictions](https://docs.espressif.com/projects/esp-idf/en/v5.5.2/esp32s3/api-reference/peripherals/gpio.html) and the panel's supply, backlight and [SPI clock requirements](https://docs.espressif.com/projects/esp-idf/en/v5.5.2/esp32s3/api-reference/peripherals/lcd/spi_lcd.html) first. Use a common ground. Power the display and backlight according to the module's own instructions. The firmware does not switch the backlight.

| Function | Default GPIO |
| --- | --- |
| SPI MOSI, clock, chip select | 11, 12, 10 |
| LCD D/C, reset | 9, 14 |
| Up, down, left, right | 4, 5, 6, 7 |
| Select (Enter), back (Escape) | 15, 16 |
| Next (Tab), previous (Shift+Tab) | 1, 2 |
| Optional encoder A, B | 17, 18 |
| Native USB, reserved | 19, 20 |

Connect each momentary switch between its input and ground. All inputs have internal pull-ups. Unused buttons can stay open. An optional mechanical encoder with four transitions per detent maps to down and up. Wire common to ground and swap A/B if direction is reversed. The default 1 kHz scan requires eight stable samples to press or release a button. Holding a button sends one tap. Rapid input beyond the queue capacity drops new taps (32 events locally, eight over USB).

## Build and run

In an activated ESP-IDF 5.5.2 shell, start in the repository root and select the chip once. Running `set-target` reinitializes the build configuration. Use **TAF Embedded panel** in menuconfig to review pins, enable the encoder, choose color inversion, RGB/BGR order and orientation, and set the SPI clock. Keep **Run the pedalboard locally at power-on** enabled for offline use (`CONFIG_TAF_STANDALONE=y`).

```sh
cd embedded/esp32s3
idf.py set-target esp32s3
idf.py menuconfig
idf.py build
```

Flashing replaces the firmware on the selected board. For a dedicated test board, close other serial tools, identify its actual port and run `idf.py -p /dev/ttyACM0 flash` or `idf.py -p COM4 flash`. A successful flash restarts the board.

### Check the offline pedalboard

1. Disconnect the data cable and power the board from an appropriate independent supply. Boost should start off at 40%, Echo on at 80% and Reverb on at 60%.
2. Use Up/Down, Previous/Next or the optional dial to select a pedal. Select toggles it. Left and Right adjust its level in 20-point steps between 0% and 100%.
3. Press Back for the paused summary. Select returns to your current settings. Back again starts over.
4. Cycle power to verify that the initial settings return. Changes live in RAM and never write flash.

### Use the optional USB client

Disable **Run the pedalboard locally at power-on** in `idf.py menuconfig`, keep the UART console active and secondary USB console disabled, then rebuild and flash. This build uses the **native USB Serial/JTAG port** for panel data. A separate USB-to-UART bridge carries console output only. Check the data port again after reboot. The display starts blank until the first complete frame. Do not open a serial monitor on the data port.

In another shell at the repository root, install host dependencies and run the bundled Control Panel.

```sh
npm ci --ignore-scripts
python3 -m pip install pyserial==3.5
npm run embedded -- --port /dev/ttyACM0
```

On Windows use `python -m pip install pyserial==3.5` and `npm run embedded -- --port COM4`. Pass `--python PATH` to select a specific interpreter. An optional positional argument selects another trusted TAF app.

The pedalboard demo uses up/down to move, left/right to adjust the level, Enter to toggle and Escape to exit. Test repeated presses, check that unchanged labels remain steady, and restart the client to confirm a complete screen arrives again. If the port disappears on reset, restart the host after USB re-enumerates.

## Rendering and recovery

Each grid is 1,200 bytes. The native runtime keeps two grids (current and next) and the USB client keeps one. Both use a 10,240-byte RGB565 DMA scratch buffer. These sizes exclude RTOS tasks and driver state. The checked-in font and palette are constants. A full LCD repaint transfers 153,600 bytes over SPI. The default 20 MHz clock needs at least 61.44 ms of pixel time for a full repaint. Small changes only repaint the affected spans.

Standalone firmware draws the first complete screen before enabling the display. The app task then sleeps on the input queue. Only the GPIO sampler runs periodically. The native demo does not start the USB driver or compile the packet parser.

The USB client uses a 1,210-byte packet buffer and checks framing, CRC, sequence and every delta run before applying updates. Each span ends at a row boundary. The driver waits for DMA completion before reusing the scratch buffer and acknowledging the frame. A corrupt packet, out-of-sequence delta or partial packet idle for 250 ms requests a full refresh. USB transfer errors can lose key taps. Use the protocol only on a trusted local link.

## Test without a board

[Run the native pedalboard on Windows or Linux](native/README.md) with a C11 compiler. The desktop program uses the same application and runtime code as the board.

From the repository root, `npm run check:embedded` exercises the native demo and USB client with Node and a C11 compiler. These host checks complement the ESP-IDF firmware build. Confirm pin assignments, colors, physical input and display timing on the intended board before deployment.
