# Animation in TAF 1.4

## Take the night watch

After `npm ci` in a checkout, try `npm run harbor:web` for the JSX preview, `npm run harbor` for a terminal or `npm run harbor -- --plain` for a keyboard-only transcript. [Night Harbor](../examples/harbor/app.jsx) runs at 40×14 or larger. A tug crosses a bay under a moving beam. The water, cabin lights, wake and seek bar follow a single 12-second loop. Enable **Sound** to hear the optional effect as the tug passes the point at six seconds.

| Action | Keys or pointer |
| --- | --- |
| Play or pause | P |
| Inspect one quarter second at a time | Left and Right |
| Seek and pause | Click the bar or drag and release |
| Restart the crossing | R |
| Switch between moonlight and dawn | D, including during a dissolve |
| Change the motion preference | M, within the host's limits |
| Navigate and activate | Tab, Shift+Tab and Enter |
| Leave | Q or Escape |

Resizing restarts the crossing and preserves the chosen sky. A motion-limited session presents a still and leaves the scene switch usable. The reader describes the action independently of each frame. In a plain terminal, Ctrl+L repeats the page.

## What the existing APIs already do

TAF 1.3 supplies the [timeline player and view scheduler](widgets.md#timelines-and-transitions). `createTimeline` samples numeric positions, colors, sprite indices, wipes and slides. A view already owns the clock, focus, clipping, input wake, output pacing, transition snapshots, interruption and child suspension. Existing flat specs, `createReveal`, `createPulse`, `motion.play`, `<Timeline>`, the [Friends example](../examples/animation/app.jsx) and stateless `draw` retain those entry points.

W9b compiles nested descriptions into those same tracks. It adds timed art, deterministic effects, per-segment easing, audio bindings and tools. No component needs a timer or a second reader. The only required runtime dependency is Node.

## Compose a scene

```jsx
import { Animate, Sprite, TimelineControls, decodeFrames, frameTrack, runView } from '@lowtolerance/taf'

const boat = decodeFrames({
  version: 1, kind: 'ansi', cols: 3, rows: 1,
  frames: [
    { durationMs: 400, data: '\x1b[96m~> ' },
    { durationMs: 600, data: '\x1b[93m=> ' }
  ]
})

const steps = [
  frameTrack('boat', boat),
  { target: 'boat', property: 'x', durationMs: 1000, keyframes: [
    { atMs: 0, value: 0, easing: 'easeOutCubic' },
    { atMs: 600, value: 8, easing: 'hold' },
    { atMs: 1000, value: 10 }
  ] }
]

export default function channel(ui) {
  return runView(ui, ({motion}) =>
    <column>
      <Animate id="crossing" steps={steps} loop labels={{dock:600}}
        markers={[{name:'arrive',label:'dock'}]} audio={ui.services?.audio}
        cues={[{name:'arrive',asset:'hat'}]}>
        <Sprite id="boat" w={14} h={1} sequence={boat} autoplay={false}
          describe={() => 'A boat arrives at the dock.'} />
      </Animate>
      <TimelineControls id="controls" motion={motion} timeline="crossing" />
    </column>,
    {pointer:true,onKey({key},{exit}) { if (key.name === 'escape') exit() }})
}
```

`Animate` takes a timeline id and an array of steps. Each step can be a track, a nested group with `children`, or a reusable single-pass flat spec. `composeTimeline({id, children:steps, ...})` returns the same flat specification for `<Timeline spec={spec}>`, `motion.play(spec, options)` and `createTimeline(spec)`. Store or memoize a compiled specification when reusing a large scene. Give every target a unique id inside the owning subtree. Separate timelines can move and recolor the same target if they use different channels.

A group starts all children together by default. A child's start adds its local label time, signed `atMs` offset and zero-based index times the parent's `staggerMs` to the group's start. The result must stay within the parent time span starting at zero. Markers use local labels and offsets without stagger. A sequence of three delayed entrances can be written as follows.

```js
const entrance = {
  labels: {ready:120}, staggerMs:80,
  children: ['east','south','west'].map(target => ({
    label:'ready', target, transition:'wipe', durationMs:240
  }))
}
```

Use `loop` or a finite `repeat` on the root only. Up to eight levels including the root, 64 groups, 64 tracks, 256 labels and 256 markers are allowed. Groups may share a description but cannot form cycles. Timings use integer milliseconds with a maximum end of 2,147,483,647 ms in one pass. Tracks on the same channel cannot overlap.

Keyframes cover zero through the track duration in strictly increasing order. A curve on a key affects the segment **leaving** that key. The track curve applies elsewhere. Use `linear`, `easeIn`, `easeOut`, `easeInOut`, `easeInCubic`, `easeOutCubic`, `easeInOutCubic`, `easeInOutSine` or `hold`. Sample any preset with `ease(name, progress)` for progress in [0, 1]. RGB channels interpolate, indexed colors step and positions land on whole cells.

## Frame data and effects

Decode once before changing the active scene. A verified [local package](packages.md) can supply UTF-8 JSON bytes with `decodeFrames(store.readFile(id, sha256, 'art/boat.json'))`. Check the result before replacing a mounted revision. Installing or rolling back a package does not automatically replace a running view. The same decoder accepts a JSON string or a plain record.

| Version 1 field | Meaning and limits |
| --- | --- |
| `version`, `kind` | `1` and either `sprite` or `ansi` |
| `cols`, `rows` | Positive whole cells, at most 1,024 × 512, with 262,144 cells across the entire sequence |
| `frames` | 1–127 records. Each needs positive integer `durationMs` and string `data`. At most 600,000 ms in total |
| Sprite styles | Optional per-frame `fg` and `bg` from −1 for default through 15 |
| Encoded size | 1 MiB for JSON input or combined UTF-8 frame text in a supplied record |

Rows use LF or CRLF. Short rows receive spaces. Overlong rows, malformed wide glyphs, unsupported controls, unknown fields and duplicate JSON keys fail validation. Timed ANSI uses a fresh style per frame. It accepts only SGR reset (empty or 0), bold (1, 22), foreground (30–37, 39, 90–97) and background (40–47, 49, 100–107). A command has at most eight parameters of up to three digits each. Each frame permits at most four commands per cell plus 16. Graphemes are limited to 32 UTF-16 units. Assets never execute code, send cursor commands or write escapes to the transport. The cell renderer handles color mapping, clipping, wide pairs, CP437 fallback and last-cell avoidance.

- `Sprite` plays a decoded sequence in a loop by default. Its timeline id defaults to `sprite:` plus the surface id. Set `loop={false}` for one pass, `still={i}` for a zero-based fallback, or `autoplay={false}` to use the parent's `frameTrack(target, sequence, {atMs})`. The final frame keeps its full duration. Reserve space for movement in a flow layout or place the sprite in a box.
- A space normally covers the layer below it. Set `transparentSpaces` on a sprite or surface to leave spaces clear. Pointer hit bounds remain rectangular. `prepareFrame(screen)` makes a detached, validated, immutable background for repeated paints. Custom writers, wide cells and masked layers keep the regular clipping path.
- A track with `transition:'dissolve'` and an optional unsigned 32-bit `seed` switches cells deterministically between `outgoingFrame` and `frame`. Set `continueTransition` to start an interruption from the last composite. Mismatched sizes and insufficient snapshot budgets cut immediately. A target without an outgoing surface gets a clipped reveal. The pure `composeTransition` helper also accepts the seed.
- `particleFrames({cols:30,rows:5,count:20,steps:12,stepMs:100,seed:42,dx:1,dy:1})` precomputes a wrapping field for a sprite. An optional trusted synchronous second argument receives `{index,step,atMs,x,y}` and returns `{x,y,glyph?,fg?}` or null. Plots clip at the edges. Glyphs occupy one cell. The same frame limits apply, with at most 1,024 particles, 65,536 plots and 1,024 cells of movement per axis per step. Keep procedural code in the host or app.

## Ownership, sound and accessibility

Use `motion.get(id)` after mount to pause, resume, reverse, change rate, seek or cancel. The player reports single-pass `durationMs`, aggregate `totalMs` and current `positionMs`. A stable id and revision keep the same playhead across redraws. Change the revision when replacing tracks, frame timing or cue mappings. Await `finished` outside the input handler. An input handler waiting for its own view to advance would stall the clock.

The view delivers `onMarker(name)` and timestamped `onCue({name,atMs,positionMs})` after painting. The scheduled timestamp counts passes. The observed position includes overshoot even when the visual playhead stops at the end. Forward crossings deliver at most 16 markers per turn. Seeking and reverse travel do not replay cues. Use a new revision for a full replay.

For [optional audio](audio.md), pass the granted `audio` service and `cues` on a timeline or in `motion.play` options. Each unique marker name maps to an asset, channel (default `effects`) and optional `maxLateMs` between 0 and 1,000 (default 120). The view skips blocked or stale requests and never waits for a device. Pausing, seeking, changing direction or rate, hiding, replacing, suspending or disposing stops the binding's voices. A final on-time accent remains owned until it ends or the owner leaves. Long sounds do not restart at a new offset. Muting, missing grants and adapter failure leave the visual clock alone.

The existing view scheduler caps CP437 output at five frames per second and cell snapshots by area. A blocked link resumes at the current phase on drain. Hidden timelines sleep and child apps freeze the parent. Reduced and off modes settle to static content. Returning to full motion needs a fresh revision to replay. Plain output always keeps motion off. The browser preview reads the operating system's reduced-motion preference when opening a session. Supply a stable description and equivalent keyboard action for anything important. Mark purely decorative layers with `decorative`.

## Inspect and qualify

Use `taf dev path/to/app.jsx --inspect --reader` on loopback. Select a live timeline in the JSX inspector, pause it, drag the playhead or step one negotiated frame. The panel shows anonymous timeline slots, per-channel sampling time, skipped cadence intervals, skipped markers and maximum accepted cue lag. A channel measures track selection and interpolation only. Revisions retire old controls. The inspector cannot restart settled or hidden players. Use the app's replay action for a new pass.

For a manual view, set `motion:{profile:true}` and read `view.motion.inspect()`. Sampling costs are off by default. The existing `motion.stats()` continues to report compositor cells and cuts. Neither diagnostic includes asset, target or input text.

In a checkout, use `npm run verify` for regression, a short 200-session teardown check and offline package tests. Run `npm run bench:animation` and repeat with `-- --still` for a live-clock comparison, then `node scripts/bench-mixed.js --seed 42 --cycles 10` for a paced mixed workload. Each Harbor run uses 100 CP437, 50 UTF-8 and 50 cell sessions. Twenty-five sessions are plain and 40 deliberately withhold drains. The script separates writable input-to-flush time from withheld drains. Timings depend on host contention.

After `npm run audio:setup`, `npm run bench:animation:audio` measures 32 scheduled effects per adapter. Native measurements end at the first detectable PCM in a stand-in child process. Preview measurements end at the host send. Cold process creation, queueing and output buffers can add latency beyond the timeline's dispatch estimate. These tests do not measure speaker output, physical terminals or production capacity.
