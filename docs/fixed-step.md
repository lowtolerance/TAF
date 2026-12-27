# Fixed-step views in TAF 1.6 M1

Pass simulation to runView. Keep rendering side-effect free. The view owns one
simulation timer and reuses the session clock, input reader and invalidation path.
The internal accumulator remains private. Existing tickMs views are unchanged.
Choose one scheduling option per view.

```js
import {createElement as h,runView} from '@lowtolerance/taf';

export default function counter(ui) {
  let x=0;
  return runView(ui,()=>h('text',{},String(x)),{
    simulation:{
      tickRate:60,maxFPS:30,
      update(dtMs,tick,actions) {
        for (const action of actions) x+=action==='left' ? -1 : 1;
      }
    },
    onKey({key},ctx) {
      if (key.name==='escape') return ctx.exit();
      if (key.name==='left' || key.name==='right') {
        if (!ctx.simulation.enqueue(key.name)) ctx.exit('input busy');
      }
    }
  });
}
```

## W9 budgets and ownership

| Option | Default | Maximum |
| --- | ---: | ---: |
| tickRate | 60 | 240 |
| maxFPS | 30 | 120 |
| maxSteps per wake | 8 | 32 |
| maxActions queued | 64 | 256 |

All four settings are positive integers. These are cooperative limits for trusted
synchronous code. They cannot preempt a slow callback or enforce OS CPU or memory
isolation. Each wake runs bounded catch-up and requests at most one simulation
paint. The existing transport and screen size limits cap scheduled paints
without slowing ticks. Input, resize, manual Studio steps and independent UI
invalidations can still draw. A blocked writer retains one request for the
latest frame on drain while ticks continue. Controllers expose the
executed tick, interpolation alpha, cumulative dropped whole steps, pending and
rejected action counts, and paused flag. Lockstep applications must handle
drops explicitly. Timer errors reject the view. Child handoff suspends the
parent even if application code calls resume. An explicit application pause
survives the child's return. Both preserve queued actions and fractional progress.
Resume discards elapsed suspended time. Exit, error and abort release work.
Keep update synchronous and pause/resume between updates. Use the fourth
update argument for the view context, including exit.

## W2 input and W6 Studio

Use [action mappings](input-1.6.md) or map key and pointer commands directly.
Action names contain 1–64 ASCII letters,
digits, dots, underscores or hyphens. The next executed tick drains queued
actions in FIFO order as a frozen array. Actions submitted during an update
wait for the next tick. A full queue rejects the newest action and increments
rejected. Paused and retired controllers return false. Check the return value.
No key release is inferred from byte clients. Keep a keyboard alternative.
Studio's playback clock and test captures drive the same deadlines. The stats
panel shows simulation counters and omits action values. Native timers and
transport deadlines remain independent. A framework step can reach another
timer before the next simulation tick. An explicit Studio pause settles any
ticks already due under the view's catch-up limit before paused input arrives.
A direct step from playback still uses one catch-up budget. Pulse Lab uses
20 Hz and 20 FPS, so stepping 100 ms after pausing advances a ping by two ticks.

## Reproduce

Run npm ci --ignore-scripts and npm run audio:setup, then run
`node --test test/view-loop.test.js test/fixed-step.test.js test/reference/studio-interactive.test.js test/dev/playback-clock.test.js`.
Run `node scripts/check-m1-pulse.mjs` for 200 synthetic sessions across ANSI,
modern and web profiles with keyboard input, explicit exits and disconnects.
Use `node scripts/check-m1-soundings.mjs PATH` with a trusted checkout of
lowtolerance/Soundings at 7880585f19b65f1186fab2500a36e345702a4148.
The harness builds and runs the suite once with legacy timing and once with
a temporary 20 Hz simulation adapter. The adapter queues steering in real
time and preserves immediate turn-based input. Nine seeded runs compare
game state across three profiles and three wake intervals with a legacy
baseline. Both builds use this checkout's SDK. The source checkout and
its dependency pins stay untouched.


Run `node scripts/check-m1-retro.mjs PATH` with a trusted checkout of
lowtolerance/TAF-Retro at `694e328e3d938c157be699e21c1ceaafaabe2cc1`.
The fixture drives the CHIP-8 button-test cartridge through the same public
action map and simulation API. A tap becomes a 12-tick pulse in the adapter.
No release is inferred by the terminal decoder. The fixture compares a
reference pixel for all 240 ticks against direct core execution.

Run `npm run check:package` for installed JavaScript and strict TypeScript
consumers, seeded state hashes and replay. Run `npm run check:sdk` for a
two-caller preview reload. Compatible UI state can transfer between workers.
Each new worker starts its own simulation clock and action queue.
