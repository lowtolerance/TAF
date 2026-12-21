import { demos } from './demos.js';
import { FPS, HEIGHT, WIDTH, renderFrame, wrapFrame } from './engine.js';

// A player is an ordinary TAF app. Only the active view reads keys or flushes.
export function createPlayer({ paint, source, clock = () => performance.now() }) {
  return async function player(ui) {
    let index = ui.services.index ?? 0;
    let f = 0, fps = FPS, paused = false;
    let frame, dirty = true;
    let deadline = clock() + 1000 / fps;

    for (;;) {
      const small = ui.cols < WIDTH + 2 || ui.rows < HEIGHT + 4;
      const playing = !small && !paused;
      if (playing) {
        // Advance from the previous deadline so drawing time doesn't accumulate.
        // Slow output samples every fourth frame of the same eight-second loop.
        const late = clock() - deadline;
        if (late >= 0) {
          const ticks = 1 + Math.floor(late / (1000 / fps));
          f = wrapFrame(f + ticks * (FPS / fps));
          deadline += ticks * (1000 / fps);
          dirty = true;
        }
      }

      const demo = demos[index];
      if (dirty) {
        frame = renderFrame(demo, f, frame);
        paint(ui, { demo, index, frame, f, paused, fps, small });
        ui.flush();
        dirty = false;
      }

      const wait = playing ? Math.max(1, Math.ceil(deadline - clock())) : undefined;
      const key = await ui.key(wait);
      if (!key) continue;
      const ch = key.ch?.toLowerCase();
      if (key.name === 'escape' || ch === 'q') return index;
      if (small && key.name !== 'resize') continue;
      if (ch === 's' && source) {
        await ui.push(source, { demo, f });
      } else if (ch === 'l') {
        fps = fps === FPS ? 5 : FPS;
      } else if (ch === 'r' || ch === 'n') {
        if (ch === 'n') index = (index + 1) % demos.length;
        paused = false;
        f = 0;
      } else if (ch === ' ' || key.name === 'space') {
        paused = !paused;
      } else if (key.name === 'left' || key.name === 'right') {
        f = wrapFrame(f + (key.name === 'right' ? 1 : -1));
        paused = true;
      } else if (key.name !== 'resize') continue;

      // Re-anchor to the displayed frame, including after a resize or a child.
      dirty = true;
      deadline = clock() + 1000 / fps;
    }
  };
}
