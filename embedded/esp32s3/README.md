# TAF panel for ESP32-S3

This is a USB display and input client. The TAF application runs on the connected computer. The panel keeps 40 × 15 CP437 cells, draws a local 8 × 16 font in 16 colors and returns physical key taps. It uses the ESP32-S3's **native USB Serial/JTAG port**. A board's separate USB-to-UART bridge carries console output only.

## Reference wiring

Use an ESP32-S3 board with native USB and a 240 × 320 ST7789 SPI display in landscape orientation. Check the board schematic, [ESP32-S3 pin restrictions](https://docs.espressif.com/projects/esp-idf/en/v5.5.2/esp32s3/api-reference/peripherals/gpio.html) and the panel's supply, backlight and [SPI clock requirements](https://docs.espressif.com/projects/esp-idf/en/v5.5.2/esp32s3/api-reference/peripherals/lcd/spi_lcd.html) first. Use a common ground. Power the display and backlight according to the module's own instructions. The firmware does not switch the backlight.

| Function | Default GPIO |
| --- | --- |
| SPI MOSI, clock, chip select | 11, 12, 10 |
| LCD D/C, reset | 9, 14 |
| Up, down, left, right | 4, 5, 6, 7 |
| Select (Enter), back (Escape) | 15, 16 |
| Next (Tab), previous (Shift+Tab) | 1, 2 |
| Optional encoder A, B | 17, 18 |
| Native USB, reserved | 19, 20 |

Connect each momentary switch between its input and ground. All inputs have internal pull-ups. Unused buttons can stay open. An optional mechanical encoder with four transitions per detent maps to down and up. Wire common to ground and swap A/B if direction is reversed. The 1 kHz scan requires eight stable samples to press or release a button. Holding a button sends one tap. Rapid input can exceed the eight-event queue.

## Build and run

In an activated ESP-IDF 5.5.2 shell, start in the repository root and select the chip once. Running `set-target` reinitializes the build configuration. Use **TAF Embedded panel** in menuconfig to review pins, enable the encoder, choose color inversion, RGB/BGR order and orientation, and set the SPI clock. Leave the UART console active and secondary USB console disabled.

```sh
cd embedded/esp32s3
idf.py set-target esp32s3
idf.py menuconfig
idf.py build
```

Flashing replaces the firmware on the selected board. For a dedicated test board, close other serial tools, identify its actual port and run `idf.py -p /dev/ttyACM0 flash` or `idf.py -p COM4 flash`. Check the port again after reboot. The display starts blank until the first complete frame. Do not open a serial monitor on the data port.

In another shell at the repository root, install host dependencies and run the bundled Control Panel.

```sh
npm ci --ignore-scripts
python3 -m pip install pyserial==3.5
npm run embedded -- --port /dev/ttyACM0
```

On Windows use `python -m pip install pyserial==3.5` and `npm run embedded -- --port COM4`. Pass `--python PATH` to select a specific interpreter. An optional positional argument selects another trusted TAF app.

The pedalboard demo uses up/down to move, left/right to adjust the level, Enter to toggle and Escape to exit. Test repeated presses, check that unchanged labels remain steady, and restart the client to confirm a complete screen arrives again. If the port disappears on reset, restart the host after USB re-enumerates.

## Rendering and recovery

The retained grid is 1,200 bytes, the bounded packet buffer is 1,210 bytes and the RGB565 DMA scratch buffer is 10,240 bytes. These sizes exclude the USB driver's buffers, RTOS tasks and other driver state. The checked-in font and palette are constants. A full LCD repaint transfers 153,600 bytes over SPI. The default 20 MHz clock needs at least 61.44 ms of pixel time for a full repaint. The host frame limit is a ceiling. Small changes only repaint the affected spans.

The client checks packet framing, CRC, sequence and every delta run before applying updates. Each span ends at a row boundary. The driver waits for DMA completion before reusing the scratch buffer and acknowledging the frame. A corrupt packet, out-of-sequence delta or partial packet idle for 250 ms requests a full refresh. USB transfer errors can lose key taps. Use the protocol only on a trusted local link.

## Test without a board

From the repository root, `node embedded/check-native.mjs` builds the portable parser, rasterizer and controls tests with a C11 compiler. It then sends actual JavaScript host packets through the C harness, including a sequence wrap, damage and recovery. This checks host compatibility independently of the ESP-IDF firmware build. Confirm pin assignments, colors, physical input and display timing on the intended board before deployment.
