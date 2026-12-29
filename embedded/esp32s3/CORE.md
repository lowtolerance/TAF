# Building a standalone TAF app

## E1 · Device interface

Supply a taf_hal from main/taf_core.h. The required draw callback consumes
one row span synchronously, with two bytes per cell (CP437 and color).
The clock returns monotonic milliseconds modulo 2^32. The optional input hook
waits up to the supplied timeout for one key. Without it, step polls.
The display uses the existing context-free panel sink. Other hooks share context.

On ESP32-S3, taf_bind_nvs installs optional exact-size blob reads and committed
writes under the taf namespace. Use keys up to 15 bytes. Handle false on
missing keys, size changes or flash failures. Initialization never erases flash.
Keep flash operations out of audio callbacks. A2 saves only on explicit request through Presets.
The optional audio hook copies control changes before LCD transfers. The
separate I2S task owns the DSP, DMA and relay handling.

## E2 · Views

Include taf_ui.h. Build an ordered array of taf_node values in the view and call
taf_layout(canvas, nodes, count). Labels and bars begin at x,y. Centered text
and buttons use the whole row. A meter takes width and filled value in cells.
Nodes clip to 40 by 15 and later nodes overlay earlier ones. Strings need only
survive the layout call. See pedalboard_view in main/pedalboard.c.

## E3 · Running the app

Allocate a static zero-initialized taf_core, state and optional byte arena.
For the existing pedal, after initializing the drivers, use

```c
static taf_core core;
static pedalboard state;
if (!taf_open(&core, &pedal_app, &hal, &state, NULL, 0)) return;
while (running()) taf_step(&core, 1000);
taf_close(&core);
```

Mount runs before first paint. Unmount also runs on failed mount, so tolerate
partial setup. State and arena belong to the caller. taf_alloc returns aligned,
zeroed storage until close, or NULL on exhaustion. There is no individual free.
Use one UI task for all operations. Forward interrupts through a driver queue.

Each step handles one key, a snapshot of up to 16 FIFO messages and up to
eight timers. Check taf_post for overflow. A true event result requests redraw.
Use taf_schedule(core, slot, delay_ms, period_ms) with a zero period for
one-shot delivery. Scheduling replaces that slot. Cancel with taf_cancel.
Keep delays, periods and service gaps within INT32_MAX milliseconds.
Late periodic ticks coalesce and preserve phase. Timer id is the slot and
value is lateness in milliseconds. Recursive stepping and closing are ignored.

Run npm run check:embedded from the repository root. native/core_test.c
includes a second app with a mock clock and a regression trace for A2.

## E4 · Presets and storage

Boot reads a versioned 12-byte pedal_v1 record from NVS. Missing data, an
unknown version, invalid effect ranges or a bad CRC restore factory defaults.
Only levels and enabled flags persist. Focus and bypass stay under local control.
Press Back once on the active pedal to pause, then hold Next for about
0.9 seconds. Select Presets and choose Save for boot or Recall saved.
Back twice returns to the pedal. Select resumes. A second Back on the paused
pedal resets live controls. Save again to make that reset persistent.

On the services panel, insert a FAT card before power-up. SPI3 uses MOSI 38,
MISO 39, SCLK 40 and CS 21. This profile is for a separate controls-only
panel with an SD interface. A2 uses these pins for audio and switching.
The firmware mounts /sd without formatting. Power off before removal.
Export to SD alternates TAFPED0.BIN and TAFPED1.BIN in the root and verifies
each write. Reserve both names for this app. Import from SD chooses the newest
valid copy. Save for boot separately to keep imported settings. File helpers
also accept a trusted directory on a host filesystem. SD failure leaves
the internal settings available.

## E5 · Optional local controls

Default A2 and normal builds leave both radios off. For A2 with radios see [the optional profile](A2.md#optional-radio-build). To build the separate services
profile from this directory with ESP-IDF 5.5.2, use a fresh build directory.

```sh
idf.py -B build-services -DIDF_TARGET=esp32s3 -DSDKCONFIG=sdkconfig.services.local -DSDKCONFIG_DEFAULTS="sdkconfig.defaults;sdkconfig.services" build
```

The services profile needs a 4 MB or larger S3 panel and uses a large app
partition. Its partition layout differs from A2. Keep it on separate hardware.
The launcher shows the current boot's access point password and BLE passkey.
Only share these with the controller. Use one transport at a time.

* Join TAF-Panel using WPA2. Send one ASCII digit per UDP datagram to
  192.168.4.1 port 4765. Any device admitted to this private AP can control
  the foreground app. There is no Internet dependency or delivery guarantee.
* Alternatively connect to TAF-Panel using a BLE central, pair using the
  displayed passkey and write one ASCII digit with response to characteristic
  54414631-827f-4913-8154-61c41ba40002 in service
  54414631-827f-4913-8154-61c41ba40001. Writes require authentication and encryption.

| ASCII | Control |
| --- | --- |
| 0 | Up |
| 1 | Down |
| 2 | Left |
| 3 | Right |
| 4 | Select |

For example, after joining the AP with the active pedal visible, this sends Right.

```python
import socket
with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as panel:
    panel.sendto(b"3", ("192.168.4.1", 4765))
```

The UI checks the current page before applying input. Only the active
pedal and Tempo light accept remote keys. Local keys take priority.
A busy one-entry remote queue drops excess requests. There are no remote
storage, launcher, bypass or application installation commands.

## E6 · Installed apps

Hold Next to open Apps. The original short press still takes effect immediately
so the pedal focus may move once. Use Up and Down to pick an app, Select to
open and Back to return. The A2 footswitch toggles bypass and returns to
the pedal from any screen. The audio task stays alive across app switches.

Pedalboard retains its live controls. Tempo light flashes a four-beat visual
pulse at 30 to 240 BPM. Arrows adjust tempo and Select restarts the bar.
Presets handles explicit save and recall. Apps are compiled into firmware.
The shell closes the outgoing core, releases timers and queued events,
then mounts the selected descriptor on the same screen storage.
