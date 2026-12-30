# Spatial sound and silent play

Use one listener per caller. Start with a caption that fits an ANSI 16 HUD
and a reader description. For a listener facing north, a switch opening
three metres east and four metres north produces **Gate NE 5m**.

```js
import {spatialCue} from '@lowtolerance/taf/game/spatial'

const listener = {position:{x:1,y:6}}
const gate = {position:{x:4,y:2},label:'Gate',range:20,priority:5}
const cue = spatialCue(listener,gate)
if (cue.caption) showOnHUD(cue.caption)
```

This entry point has no device, engine or Node dependency. Keep gameplay
decisions on the simulation clock. [AI perception](game-perception.md) can
supply the game rules for guards. Audio availability, voice allocation and
speaker volume should never decide who detected a player.

## Hearing the same event from two places

- Positions use metres and velocities use metres per second. Omit Z for
  an XY map. Forward defaults to negative Y and up defaults to positive Z.
  Right is the cross product of up and forward. For a Y-up world facing
  positive Z, supply `up:{x:0,y:1,z:0}` and `forward:{x:0,y:0,z:1}`.
- Compass directions are listener-relative. N means ahead. Steep sources
  use UP or DOWN. Coincident points use HERE. A source without a position
  plays centrally with just its label. Labels take 1–48 printable ASCII
  characters. Use the returned fields to localize a longer reader description.
- Range defaults to 32 metres, or 12 on the voice bus. Gain stays constant
  through the first metre or half the range, whichever is smaller. Beyond
  that point it falls with inverse distance and a linear fade to zero at
  the boundary. Equal-power pan distributes the result between speakers.
- Supply a pure `occlusion(from,to)` function returning a number from 0 to 1.
  The endpoints are frozen world positions. A partial obstruction lowers
  gain, filters high frequencies and adds a muffled caption. A gain of zero
  produces an empty caption. No obstruction test runs outside hearing range.
- The default speed of sound is 343 m/s. A new voice waits for the nearest
  whole sample of propagation delay. Later motion changes pitch by the
  ratio of listener and source speeds along their line of sight. The mixer
  limits the multiplier to 0.5–2 and interpolates between samples. It
  schedules propagation once at emission.

`spatialCue` reports the geometric result, including distance even when
inaudible. Share only authorized events and fields with each player. Use
`bus:'voice'` with a position for an already authorized speech clip. The
host owns microphone consent, group membership, capture and transport.
Filter proximity on the server before forwarding any private audio.

## Mix a listener's output

```js
import {createSpatialMixer} from '@lowtolerance/taf/game/spatial'

const mix = createSpatialMixer({
  sampleRate:16000, maxVoices:8, listener,
  occlusion:(from,to)=>wallBetween(from,to) ? .6 : 0,
  zones:[{id:'tunnel',min:{x:0,y:3},max:{x:12,y:8},reverb:.4}],
})
const stream = ui.services.audio?.stream?.({channel:'effects'})

function openGate(samples) {
  const {id,cue} = mix.play(gate,samples)
  if (cue.caption) showOnHUD(cue.caption)
  return id
}

function tick(player) {
  mix.listen({position:player.position,velocity:player.velocity})
  // 20 ticks per second at 16 kHz. Advance even if the device is muted.
  const block = mix.renderPCM(800)
  if (stream?.active) stream.push(block,mix.sampleRate)
}

function close() {
  stream?.stop()
  mix.clear()
}
```

Use normalized mono Float32Array samples at the mixer rate. Playback copies
the data. Omit the samples for a caption-only event. The `cue` is available
even when muted or out of voices. A null ID means no playback slot was
allocated. `move(id,position,velocity)` updates a sounding source, and
`stop(id)` retires it. `cues()` lists currently audible emissions including
ones awaiting propagation. Keep short captions visible long enough to read.

`render(n)` advances by n stereo frames and returns interleaved normalized
floats. `renderPCM(n)` advances by the same amount and returns signed 16-bit
samples suitable for an optional [TAF audio stream](audio.md). Call one per
block. Pull small blocks on the host clock. Discard stale output and clear
voices on disconnect or loss of permission. A local stream uses one host
channel for its whole mix. Respect separate host permissions by excluding
unauthorized inputs or using separate streams. Remote and silent terminals
can use just `spatialCue` without allocating a mixer.

## Buses, ambience and budgets

Use `setBus(name,level)` for effects, ambience, voice, music or master.
Levels and source gains use the interval 0–1. The final output clips to
the normalized range. Leave headroom for overlapping events. A muted bus
advances normally. `clear()` discards all pending audio and reflections.

A listener can occupy one of up to 64 rectangular zones. Lower bounds are
inclusive and upper bounds exclusive. Omit Z on both corners to include
all heights. Higher priority wins, then earlier declaration order. Outside
every zone, `mix.zone` is null. Two coupled delay lines add decaying stereo
reflections to effects and ambience independently. Reverb ranges from 0 to 1.
A zone change clears existing reflections. Voice and music stay dry.

```js
mix.play({label:'Vent',bus:'ambience',zone:'tunnel',loop:true},ventSamples)
mix.setBus('ambience',.4)
```

A zone loop occupies one slot and keeps time even outside its zone.
The mixer admits 1–32 simultaneous voices, default 16. A full pool
replaces its oldest lowest-priority voice if the incoming priority is
at least as high. Priorities are integers from 0 to 255. Each clip holds
up to 262,144 mono samples. Render 1–65,536 frames per call at an integer
rate from 8,000 through 96,000 Hz. The default is 48,000 Hz.

## Adaptive track control

```js
import {createMusicDirector} from '@lowtolerance/taf/game/spatial'

const director = createMusicDirector({
  layers:[{id:'quiet',threshold:0},{id:'alert',threshold:.6}],
  fadeTicks:10, hysteresis:.1,
})
const {track,levels} = director.step(threat)
for (const {id,gain} of levels) handles.get(id)?.adjust({gain})
```

Start the host's own tracks with the appropriate initial gains. Supply
intensity from 0 to 1 once per game tick. The example selects alert at
0.6 and returns to quiet below 0.5. A new transition during a crossfade
starts at the current levels. Zero intensity always selects the first
layer. The director returns control data only. Supply 1–32 unique IDs
with increasing thresholds starting at zero. IDs for tracks and zones
use 1–64 letters, digits, dots, underscores or hyphens.
