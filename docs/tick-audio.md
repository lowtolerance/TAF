# Optional tick audio in TAF 1.6 M2

Use [fixed-step updates](fixed-step.md) to request short sounds from the
caller's [audio service](audio.md). Rendering and keyboard input work with
no service, no device and no browser. Keep all essential feedback visible.
This example uses the Soundcheck bank's existing test effect.

```js
import {createElement as h,runView} from '@lowtolerance/taf';

export default function counter(ui) {
  let hits=0;
  return runView(ui,()=>h('text',{},'Enter tests · Esc exits · Hits '+hits),{
    simulation:{
      tickRate:20, audio:ui.services.audio, maxVoices:2,
      cues:[{name:'hit',asset:'test',channel:'effects',maxLateMs:120}],
      update(dt,tick,actions,ctx) {
        for (const action of actions) if (action==='hit') {
          hits++;
          ctx.simulation.audio.cue('hit');
        }
      },
    },
    onKey({key},ctx) {
      if (key.name==='escape') ctx.exit();
      if (key.name==='enter') ctx.simulation.enqueue('hit');
    },
  });
}
```

## Delivery and budgets

- Supplying `simulation.cues` creates `ctx.simulation.audio`. Reuse timeline
  cue mappings, up to 256 unique names. The channel defaults to `effects`.
  Pass only the service granted for this caller. The host still owns asset
  authorization, channels, consent, volume, the overall voice cap and disposal.
- Call `cue(name)` inside a synchronous update. A true result means queued
  for this wake. Avoid branching gameplay on delivery. Unknown names and
  calls outside updates return false. No queue survives a wake.
- `maxVoices` bounds both pending requests and live voices per view. It
  defaults to 4 and accepts integers from 1 through 16. A full queue drops
  its oldest request. A full voice pool drops the new request. The optional
  engine treats tick sounds as transient so they cannot steal other voices
  or restart when a grant, volume or mute state changes.
- After the update burst, the loop adds the elapsed ticks since each request,
  discarded tick debt, fractional remainder, processing time and the adapter's
  current `latencyMs` estimate. It drops a cue over `maxLateMs` (default 120,
  integer range 0–1000). No extra timer advances simulation time.
- Adapters and engine sinks may expose a finite nonnegative `latencyMs`
  and a `blocked` flag. Missing latency contributes zero. The local adapter
  reports its 60 ms mixer lead. In-page playback uses the browser's reported
  base and output latencies. A remote batch awaiting drain blocks new hits.
  A cold browser asset loads for future hits without replaying the old one.
  Network transit and physical output timing remain unmeasured.
- Plain sessions, unavailable grants, muted services, invalid latency,
  blocked audio or display output and adapter failures drop requests.
  No audio bytes enter the terminal stream. `stats()` reports accepted
  active handles in `started`, skipped requests in `dropped` and the
  greatest projected delay among accepted handles in `maxLagMs`. A
  started handle cannot confirm physical playback.

## Schedule after a tick

Set `delayMs:7` on a mapping or use `ctx.simulation.audio.cue('hit', {delayMs:7})`
to override one request. Zero is immediate. Finite values through 1000 ms
are accepted, including fractions. Invalid mappings are rejected before play.
An invalid override returns false without affecting other pending requests.

The offset starts at the tick, so a wake 5 ms after that tick leaves 2 ms
to schedule. A wake 10 ms after it is already 3 ms late. The loop adds
estimated output latency to the lateness, compares it with `maxLateMs` and
forwards remaining lead and late budget to the audio service. A reserved
voice counts against `maxVoices` and is stopped on reset. The simulation
keeps no extra timer or cross-wake queue. The [audio guide](audio.md)
describes worklet timing and the limits of timer and network delivery.

## Ownership and replay

Pausing the simulation, suspending the view for a child, pausing Studio,
aborting, exiting or failing an update stops this view's owned voices and
discards its pending requests. Resume accepts fresh ticks. Studio manual
steps stay silent. For an app-managed seek, call `ctx.simulation.audio.reset()`
when restoring state. For replay, call `mute()` before replaying inputs
and `mute(false)` before returning to live updates. The local `muted` flag
does not change the host service. Use the existing track controls for
persistent music and the normal service lifetime for other sounds.

## Reproduce

After `npm ci --ignore-scripts` and `npm run audio:setup`, run
`node --test test/tick-audio.test.js test/dev/playback-clock.test.js packages/audio/test/tick.test.js packages/audio/test/soundcheck.test.js packages/audio/test/web.test.js`.
The fixtures exercise CP437, UTF-8, cells, plain text, synthetic browser
grants and the Soundcheck bank. Qualify physical speakers separately.
