# Bake a camera move for Cutscene

Use `bakeCameraSequence` for a short, repeatable shot in a cell viewport. It samples a [TAF-3D scene](scene3d.md) synchronously and returns a `FrameSequence` for the existing [animation timeline](animation.md). Bake once for each layout, palette and scene revision you need. Avoid baking in a redraw callback.

## A two-second approach

The camera moves toward an exit for two seconds. The last frame holds for another half second. The timeline supplies the playback clock and uses the last frame as its default poster.

```js
import {Cutscene} from '@lowtolerance/taf/ui/game';
import {createScene, bakeCameraSequence} from '@lowtolerance/taf/3d';

const hall = createScene({ambient: .8, background: 0x111126});
hall.box(0, 1.5, 6, 2, 3, .2, 0x347373);
hall.box(0, 2.5, 5.8, 1.7, .4, .1, 0x182336);

const sequence = bakeCameraSequence(hall, [
  {t: 0,    x: -.8, y: 1.6, z: 0},
  {t: 2000, x: 0,   y: 1.6, z: 3},
], {
  tier: 'ansi16', cols: 80, rows: 25,
  durationsMs: [...Array(20).fill(100), 500],
  labels: [{x: 0, y: 2.5, z: 5.7, text: 'EXIT', color: 11}],
});

const shot = Cutscene({
  id: 'hall', sequence, accessibleLabel: 'The camera approaches a marked exit.',
});
```

## Timing and size

Use milliseconds for each camera key's `t`. The first sample is at zero. Each duration advances to the next sample. For example, `[100, 150, 400]` samples the camera at 0, 100 and 250 ms, then finishes at 650 ms. To show the exact final pose, give that pose its own hold. Set `smooth: false` for linear interpolation.

Pass optional `labels` and `sprites` just as you would for a [cell viewport](scene3d.md#cell-sprites). The default grid is 80 × 25 with `ansi16` colors. You can also use `indexed256` or `truecolor`. For a live graphics viewport, sample the camera in your normal drawing loop and send the resulting pixels through the host's granted bitmap path.

A sequence accepts 1–127 frames, at most 1,024 columns and 512 rows, and at most 262,144 cells **across all frames**. Each hold is a positive integer in milliseconds. Total playback is limited to 600,000 ms. Each frame owns a detached copy of its cells and coverage. Treat the frame contents as read-only when sharing a sequence among callers.
