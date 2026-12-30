# Character animation

`createAnimator` compiles the clip definitions once. Give each character an
independent cursor. Use the simulation tick to select a sprite, rotate a
rig and emit cues. A caller can skip draws or switch display tiers without
changing the character's timing.

## Start with cells

```js
import {createAnimator,loadGameAssets,packGameAssets} from '@lowtolerance/taf/game'

const assets = loadGameAssets(packGameAssets({
  version:1,
  sprites:{
    idle:{glyph:'@',fg:15},
    left:{glyph:'/',fg:11},
    right:{glyph:'\\',fg:11},
    slide:{glyph:'_',fg:14},
  },
  animations:{
    stride:{frames:[{ticks:6,sprite:'left'},{ticks:6,sprite:'right'}]},
  },
}))

const actor = createAnimator({
  initial:'idle', assets, fadeTicks:3,
  clips:{
    idle:{frames:[{ticks:1,sprite:'idle'}]},
    run:{
      animation:'stride',
      frames:[
        {ticks:6,pose:{thigh:.6},event:'step'},
        {ticks:6,pose:{thigh:-.6},event:'step'},
      ],
    },
    slide:{
      loop:false, next:'idle',
      frames:[{ticks:8,sprite:'slide',root:{x:.4},pose:{thigh:1.2}}],
      events:[{tick:2,name:'dust'}],
    },
  },
})

let cursor = actor.start()
const move = actor.step(cursor,{clip:'run'})
cursor = move.state
const cell = assets.cell(move.sprite) // ANSI 16
const preview = actor.sample(cursor)
```

A sprite ID selects the same [asset](game-assets.md) in any tier. Supply
`assets` to check sprite IDs while compiling. A clip can use one G3
`animation` instead of sprite IDs on its keys. The animator samples the G3
timeline at the clip's local tick, starting at zero on each wrap. Align the
two durations for a repeating gait. Rebuild the animator if a pack change
removes required IDs.

`sample` returns the current frame, including the first key before the first
step. It never advances time or emits events. A pose-only clip returns a
null sprite. Keep a readable cell or textual alternative for those clips.
For reduced motion, draw a stable symbol or pose and keep gameplay cues in
the description.

## Transitions, mixing and saves

- Use `actor.step(cursor,{clip:controller.state.motion})` with matching clip
  names for [locomotion](game-controller.md). Save the returned `state`.
  Requesting the same clip preserves its progress. Use `restart:true` to
  start it again. A different clip interrupts at the next step.
- Clips loop by default. With `loop:false`, the final key remains visible
  on completion and `finished` becomes true. On the following tick a
  configured `next` starts automatically. Without a successor, the last
  frame holds without further movement or markers. A new explicit clip
  takes precedence over the automatic successor.
- `fadeTicks` defaults to zero. Override it per step for the requested
  change. An automatic successor uses the animator default. Fades into
  one-shots last at most the destination duration. A fade freezes the
  previous mixed pose, then interpolates toward the advancing destination.
  Interruptions begin from the pose currently on screen.
- The returned `weight` is the destination fraction. For single-cell
  drawing, `sprite` switches to the destination at half weight. For a
  compositor, use `sourceSprite`, `targetSprite` and `weight` directly.
- Pass `pose` to the rig's `forward` or IK solver. Key angles are local
  radians from +X, interpolated along the shortest arc. The final key of
  a loop interpolates toward the first key. Set `rest` to provide bind
  angles for bones omitted from individual keys. Otherwise a bone used
  elsewhere in the clips defaults to zero. Bones absent from the entire
  animator use the rig's own defaults.
- Store `state` as an [ECS component](game-world.md). It carries the clip
  name, total tick count, elapsed clip ticks and any fade source. Resume
  with the same definitions and assets. Save the cursor after handling the
  tick's effects to avoid replaying them on load.

## Events and root motion

Frame `event` fires on the first tick of that key. Clip `events` add markers
at specific zero-based tick offsets, in declaration order after any frame
event. Each returned event contains `name`, `clip` and the absolute
zero-based simulation `tick` since this cursor started. Only the destination
emits events and motion during a fade.

The frame's `root` is the total displacement over the whole key. The animator
divides it evenly across ticks and sums the ticks consumed by each step.
For a simple unopposed update, `{ticks:4}` consumes four ticks, returns all
their events and samples the final pose. When a solver or state decision
runs per tick, advance each subsystem once per tick.

```js
// Enter the slide once. Continue subsequent ticks with actor.step(cursor).
const slide = actor.step(cursor,{clip:'slide'})
cursor = slide.state
controller.queue({root:slide.root})
physics.step()
const resolved = controller.sync()
```

For a [physics character](game-controller.md), convert motion to world
metres and rotate or mirror it for the facing direction before queuing.
The controller applies its speed cap and the solver handles gravity,
contacts and obstructions. Render from the resolved position. Pass
`root` only for clips intended to drive movement, since a zero vector
also overrides directional input.

## Bounds

Use 1–1,024 named clips. Each clip permits 1–4,096 keys of 1–65,535 ticks
and up to 4,096 extra markers. Across the library, keys and extra markers
together are capped at 65,536. At most 16 events can fire on one tick.
The union of bone names is limited to 256 and the number of authored angles
to 262,144. Absolute angles and displacements are bounded by one million.
A step accepts 1–4,096 ticks and a fade accepts 0–65,535 ticks.
