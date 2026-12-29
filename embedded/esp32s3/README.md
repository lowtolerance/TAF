# TAF on ESP32-S3

Hold **Next** for 0.9 seconds to open Apps. See [presets, remote controls and installed apps](CORE.md#e4--presets-and-storage).

See [the embedded core guide](CORE.md) to build a standalone app or port the device drivers.

**Standalone is the default.** After flashing, power the board and the pedalboard opens directly from flash. The C runtime handles audio, controls, state and rendering on the chip. No computer, network or serial connection is required. The default build needs external I²S converters for audio. Disable **Process stereo audio** in menuconfig for a controls-only panel.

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
| I²S BCLK and WS / LRCLK to both converters | 8, 13 |
| I²S DOUT to DAC data input | 21 |
| I²S DIN from ADC data output | 41 |
| I²S MCLK to converters that require it | 42 |
| Native USB, reserved | 19, 20 |

Connect each momentary switch between its input and ground. All inputs have internal pull-ups. Unused buttons can stay open. An optional mechanical encoder with four transitions per detent maps to down and up. Wire common to ground and swap A/B if direction is reversed. The default 1 kHz scan requires eight stable samples to press or release a button. Holding a button sends one tap. Rapid input beyond the queue capacity drops new taps (32 events locally, eight over USB).

## Stereo audio

Use an external stereo ADC and DAC, or a full-duplex codec already configured for this format. The ESP32-S3 drives the clocks. The converters must accept 3.3 V logic and run as clock slaves. The firmware does not program codec registers, control analog gain or power the converters. Check module supply requirements and the pinout of the specific board before wiring. With audio enabled, the firmware rejects overlapping pins, boot straps, GPIO 26–37, UART0 pins 43/44, native USB pins 19/20 and [potential 1.8 V pins 47/48](https://documentation.espressif.com/esp32-s3_datasheet_en.pdf#page=18). GPIO 41 and 42 overlap with external pin JTAG. If the converters generate their own master clock from BCLK, use `CONFIG_TAF_I2S_MCLK=-1` to release it.

- [Standard Philips I²S, full duplex](https://docs.espressif.com/projects/esp-idf/en/v5.5.2/esp32s3/api-reference/peripherals/i2s.html#full-duplex) uses 48 kHz LRCLK, 3.072 MHz BCLK and optional 12.288 MHz MCLK. Each frame has left and right 32-bit slots. The DSP uses the most significant 16 bits of each signed slot and zeros the lower output bits.
- Feed the ADC from a line source or a suitable high-impedance instrument preamp. A passive guitar needs an instrument input. Connect the DAC line output to an appropriate monitor or headphone amp. Keep monitor level low while testing and mute any parallel direct-monitor path. Never wire analog audio to these digital GPIOs.
- A mono guitar on the left input stays left through Boost and Echo. Reverb spreads reflections across both channels. To center a mono source, route it to both inputs upstream.

### Effects and bypass

The meters show pedal settings. **I2S / 48 kHz STEREO** identifies the audio build, without detecting whether converters are connected. The signal flows through these effects in order.

| Pedal | Level control | Signal behavior |
| --- | --- | --- |
| Boost | 0 to +12 dB in 2.4 dB steps | Soft limiting near full scale |
| Echo | Repeat volume | Separate 300 ms delays for left and right. At 100%, the first repeat is 60% of the input. Each following repeat is 40% of the previous one. |
| Reverb | Stereo return volume | Short all-pass diffusers feed four damped, cross-coupled delays with different lengths. |

Controls publish one atomic snapshot before the LCD redraw. The audio task checks it every 64 frames and ramps changes over 5 ms. Off and 0% both bypass the selected effect. Back fades to dry bypass and discards old tails once the fade completes. Bypass is digital and preserves the input's upper 16 bits once settled. Select resumes with the same settings. Back again restores defaults.

The DSP uses about 89 KiB of internal RAM for fixed state, including delay lines. It allocates nothing during processing. Task stacks, drivers and DMA use additional RAM. The audio task runs independently of LCD transfers with four DMA buffers per direction. Each 64-frame block spans 1.33 ms. End-to-end latency includes buffering and converter delays and needs measurement on hardware.

## Build and run

In an activated ESP-IDF 5.5.2 shell, start in the repository root and select the chip once. Running `set-target` reinitializes the build configuration. Use **TAF Embedded panel** in menuconfig to review pins, enable the encoder, choose color inversion, RGB/BGR order and orientation, and set the SPI clock. Keep **Run the pedalboard locally at power-on** and **Process stereo audio** enabled for offline effects (`CONFIG_TAF_STANDALONE=y`, `CONFIG_TAF_I2S=y`). Review new audio pins before flashing an existing installation.

```sh
cd embedded/esp32s3
idf.py set-target esp32s3
idf.py menuconfig
idf.py build
```

Flashing replaces the firmware on the selected board. For a dedicated test board, close other serial tools, identify its actual port and run `idf.py -p /dev/ttyACM0 flash` or `idf.py -p COM4 flash`. A successful flash restarts the board.

### Check the offline pedalboard

1. Disconnect the data cable and power the board from an appropriate independent supply. Without a saved preset, Boost should start off at 40%, Echo on at 80% and Reverb on at 60%.
2. Use Up/Down, Previous/Next or the optional dial to select a pedal. Select toggles it. Left and Right adjust its level in 20-point steps between 0% and 100%.
3. Press Back for the paused summary. Select returns to your current settings. Back again starts over.
4. Cycle power to verify that the last saved levels and switches return. Unsaved edits disappear. To save, pause, hold Next and choose Presets → Save for boot.

### Check the audio path on hardware

1. Use a low-level isolated pulse into one channel at a time. With Back engaged, capture the source and DAC output together to measure the actual round trip. Verify that the channels stay separate. Select resumes.
2. Enable just Boost. At 100%, a low-level signal should measure about 3.98 times the input amplitude. Reduce input level if the ADC clips.
3. Enable just Echo. Check the first repeat 300 ms after the dry pulse and the decay of the following repeats. Enable just Reverb and listen for a diffuse stereo tail.
4. Enable all three, adjust levels during playback and watch the UART log. A first timing report shows the peak block processing time so far. Later reports flag blocks exceeding 1,333 µs. A slow block can fit within the queued audio. A separate warning counts RX overruns, TX starvation, short transfers and stream restarts. Check for zero restarts and measure continuity during screen changes.
5. On startup or after an I/O gap, the driver primes the output with silence, mutes eight blocks and fades in over 256 frames. A restart clears old effect history. Investigate repeated warnings before using the pedalboard live.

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

Standalone firmware draws the first complete screen before enabling the display. The UI waits on the input queue and checks audio diagnostics once per second when enabled. The GPIO sampler and audio task run separately. The native demo does not start the USB driver or compile the packet parser.

The USB client uses a 1,210-byte packet buffer and checks framing, CRC, sequence and every delta run before applying updates. Each span ends at a row boundary. The driver waits for DMA completion before reusing the scratch buffer and acknowledging the frame. A corrupt packet, out-of-sequence delta or partial packet idle for 250 ms requests a full refresh. USB transfer errors can lose key taps. Use the protocol only on a trusted local link.

## Test without a board

[Process a recording with the native effects](native/AUDIO.md) or [try the controls on Windows or Linux](native/README.md) with a C11 compiler. The desktop programs use the same application and DSP sources as the board.

From the repository root, `npm run check:embedded` exercises the native demo and USB client with Node and a C11 compiler. These host checks complement the ESP-IDF firmware build. Confirm pin assignments, colors, physical input and display timing on the intended board before deployment.
