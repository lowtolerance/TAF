# 1.3 motion effects

Use a shared timeline description for declarative or imperative animation. A reveal can replace a surface or uncover a panel over a background. Keep status text, focus and actions available at their destination on the first frame.

```js
import {createReveal, createPulse} from '@lowtolerance/taf/ui/effects'

function arrival(motion) {
  motion.play(createReveal({
    id:'enter', targets:['map'], transition:'slideDown', durationMs:320
  }, motion))
  return motion.play(createPulse({
    id:'highlight', targets:['notice'], base:7, accent:14
  }, motion))
}
```

Pass the same spec to a Timeline wrapper with a fresh revision to restart a declarative effect. Use the [consumer](consumer.ts) for a typed example. Both factories return immutable specs. Each view owns a separate player. Use distinct IDs for simultaneously active effects.

## Rendering policy

- A slide moves existing rows or columns while a wipe replaces them in place. Downward transitions enter from the top. Manual composition accepts both slideDown and wipeDown. Surface replacements use a detached outgoingFrame. Always keep the incoming frame as the static fallback.
- Pass the owning motion controller or an explicit mode and fps profile to the factories. At five frames per second or less, slides become wipes on the same axis. Off, reduced or too short for even one intermediate sample gives an immediate destination or base color. Profile selection happens at creation. Rebuild on the next action after a capability change. Explicit custom timeline tracks retain their selected transition.
- A pulse highlights the fg or bg channel, then restores the supplied base color. Palette colors step through the accent at the midpoint. RGB colors interpolate. Never put required information in an accent.
- Set motion.maxCompositeCells to cap replacement work below a visible viewport. A value of zero cuts all replacement snapshots. It leaves ordinary tracks and markers alone. One additional equal allowance bounds interruption history. motion.stats() reports the last draw's composed cells and cuts. A resize mismatch or budget cut stays settled for that target until its timeline is replaced. The playhead and markers continue, so a decorative cut cannot skip a cue.
- Set continueTransition on a public, non-sensitive surface to restart from its last composite even when several play calls arrive before a redraw. Remove the flag to discard previous history. Use a new identity across users or content authority changes.

## Checks

```sh
node --test test/ui/effects.test.js test/ui/motion-vertical.test.js test/ui/motion-budget.test.js test/ui/motion-load.test.js
node node_modules/typescript/bin/tsc --noEmit --strict --module NodeNext --target ES2022 planning/1.3/motion-effects/consumer.ts
```

The load test runs 200 concurrent 80×25 in-memory sessions under a deterministic clock. It checks isolation, input order, backpressure, static mode and teardown. It does not measure physical network throughput, caller capacity or real-time latency. Transport byte limits, CPU qualification and the approved live runtime remain separate release checks.
