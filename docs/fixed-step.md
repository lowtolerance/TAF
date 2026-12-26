# Fixed-step timing experiment for 1.6

This internal clock has no package export yet. Create one per simulation. Call
advance(performance.now()) from the host scheduler independently of drawing.
The first call establishes the time origin and requests a frame. Subsequent
calls run update(stepMs, tick) synchronously for each due step, starting at
tick 1. Treat an update exception as fatal to the simulation.

Keep the last two states for interpolation using alpha. When render is true,
request at most one redraw of the latest state. A busy writer can skip this
request without delaying the next advance. maxFPS sets a target cadence,
not a minimum interval between two jittery wakeups.

Defaults are 60 ticks per second, 30 frames per second and eight updates per
advance. After longer stalls, dropped reports discarded whole steps. The tick
counter counts executed updates only. Hosts that require lockstep must handle
a drop explicitly. Call pause and resume between advances. The first wake
after resume resets elapsed time while keeping partial step progress.

Next, connect wakeups to the view lifecycle, route the existing input reader
to tick boundaries, and test a blocked output writer and disconnect cleanup
before exposing a public API.
