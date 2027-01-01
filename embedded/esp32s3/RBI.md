# Sending RBI from the board

RBI (render by instruction) lets a board drive a full-motion picture it never holds. The firmware sends tiles, maps, sprites, shapes and tones. [Relay's experimental client](https://github.com/lowtolerance/Relay/tree/experimental/rbi) keeps the artwork and draws each frame. Terminals without RBI get the same app as text cells.

The same service runs in the desktop demo, on an emulated ESP32-S3 and in the Wi-Fi firmware. **It has not run on a physical board.**

## Try it on a computer

From the repository root, with Node and a C11 compiler, run `npm run rbi`. In Relay choose **Raw TCP**, **127.0.0.1**, port **4766** and **TAF Auto**. Use the arrows, Enter and Esc. Connect any other raw TCP terminal to see the text version. Pass another port with `npm run rbi -- 5000`. The demo accepts one caller from this computer only.

## Build it for the board

`sdkconfig.rbi` adds the service to either radio profile. It is off everywhere else. With ESP-IDF 5.5.2 in this directory, for the separate services panel:

```sh
idf.py -B build-rbi -DIDF_TARGET=esp32s3 -DSDKCONFIG=sdkconfig.rbi.local -DSDKCONFIG_DEFAULTS="sdkconfig.defaults;sdkconfig.services;sdkconfig.rbi" build
```

For A2, use `"sdkconfig.defaults;sdkconfig.a2;sdkconfig.radio;sdkconfig.rbi"` and read [the radio notes](A2.md#optional-radio-build) first.

1. Hold **Next** to open Apps. Join **TAF-Panel** with the password shown there.
2. In Relay choose **Raw TCP**, **192.168.4.1**, port **4766** and **TAF Auto**.
3. Go back to the pedalboard. Arrows and Enter work while it is open and active. Pause and bypass stay with the pedal, like the other remote controls.

One caller draws at a time. A caller that vanishes or stops reading loses its place after its network buffers fill. The service accepts only the access point's own network, never a home network the board has joined.

The service adds 18 KB of flash, 9 KB of static RAM and a 5 KB task stack. **Memory is tight on A2.** With audio, both radios and RBI linked in, about 63 KB of internal RAM is left for the heap, and Wi-Fi and Bluetooth take their buffers from it at startup. The services panel has about 158 KB. Try that one first, and check free heap before trusting the A2 build.

## Check a board

With the RBI checkout described below, run `node embedded/check-rbi-board.mjs 192.168.4.1` from the repository root with the pedalboard open. It measures frame pacing, toggles the focused pedal twice, forces a recovery, tries a plain terminal and sends garbage. Listen for audio dropouts while it runs, and watch the UART log for blocks over 1,333 µs.

## Run the firmware without a board

`emulator/` boots the same shell and service with QEMU's network card in place of Wi-Fi, the LCD and the switches. Install Espressif's QEMU with `idf_tools.py install qemu-xtensa`, then from `emulator/`:

```sh
idf.py -DIDF_TARGET=esp32s3 build
cd build
python -m esptool --chip esp32s3 merge_bin --fill-flash-size 4MB -o flash.bin @flash_args
qemu-system-xtensa -M esp32s3 -nographic -drive file=flash.bin,if=mtd,format=raw -nic user,model=open_eth,hostfwd=tcp:127.0.0.1:4766-:4766
```

Connect Relay or the board check to 127.0.0.1. The emulator runs at the computer's speed, so its timing says nothing about a real chip.

## Use it in an app

`main/taf_rbi.h` is the whole interface. `main/pedal_scene.c` is a complete example. Keep one zeroed `taf_rbi` in static storage per connection.

1. Call `taf_rbi_open` with `rbi_profile` and two hooks, one that writes bytes in order and one that takes keys. The write hook may block to slow the app down.
2. Pass received bytes to `taf_rbi_feed` and call `taf_rbi_tick` at least every 50 ms. The state settles on LIVE or TEXT.
3. In LIVE, call `taf_rbi_begin`, make any edits, draw the list, then call `taf_rbi_commit`. When `taf_rbi_fresh` is true the client has nothing, so send all artwork again. This also happens after the client asks to recover.
4. In TEXT, run the ordinary cell view through `taf_ansi_span`.

Repeat the whole drawing list every frame. Only the numbers that changed are sent. An argument outside the profile's limits ends the scene and falls back to text, because a client would reject that frame.

## RBI Micro

`embedded/rbi.mjs` defines the profile and writes `main/rbi_profile.h`. Run it after changing the profile.

| Resource | Limit |
| --- | --- |
| Picture | 320×240 |
| Tiles | 256, 8×8 with 4 colors |
| Maps | 2 pages of 64×32 |
| Sprites | 16 |
| Operations per frame | 24 |
| Sound | 4 voices, square or triangle |

Packets are sent without compression, which RBI allows. The sender uses no heap. In a 32-bit Arm build it takes about 8 KB of code and 6.6 KB of RAM per connection. An Xtensa build will differ.

## Check it

Clone [RBI](https://github.com/lowtolerance/RBI) next to this checkout, or set `TAF_RBI_ROOT`, and run `npm run check:rbi`. It compares 600 random frames with the reference encoder byte for byte, draws them with the reference engine, covers negotiation and recovery, and plays the demo over TCP. Set `TAF_RELAY_ROOT` to a checkout of Relay's `experimental/rbi` branch to draw every frame with its bounded engine too.

In the demo the setup message is 1,375 bytes and the first frame 12,301. After that a typical packet is 40 bytes, or 81 bytes on average with terminal framing and control changes. At 60 frames per second that is about 40 kbit/s.

Raw TCP has no password or encryption. Keep it on loopback or a private access point.
