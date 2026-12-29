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
Keep flash operations out of audio callbacks. A2 settings remain volatile.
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
