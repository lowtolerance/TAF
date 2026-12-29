import {createSurface} from '../ui/composite.js';
import {validateSequence} from '../ui/frames.js';
import {sampleCamera} from './scene.js';
import {createViewport3D} from './viewport.js';

// Sample the start of each hold. The existing timeline owns all playback,
// including the final hold, poster, cue dispatch and reduced-motion policy.
export function bakeCameraSequence(scene,keys,{
  cols=80,rows=25,tier='ansi16',durationsMs,labels=[],sprites=[],smooth=true,
}={}) {
  const durationMs = validateSequence(cols,rows,durationsMs);
  if (!['ansi16','indexed256','truecolor'].includes(tier))
    throw RangeError('Camera sequences require a cell tier');
  if (!Array.isArray(labels)) throw TypeError('Expected an array of cell labels');
  const holds = Object.freeze(durationsMs.slice());
  const view = createViewport3D({cols,rows,tier});
  const surface = createSurface(cols,rows);
  let time = 0;
  const frames = holds.map(ms=>{
    const camera = sampleCamera(keys,time,{smooth});
    view.render(scene,camera,labels,sprites).paint(surface);
    time += ms;
    // Both the viewport and the drawing surface reuse their backing arrays.
    return surface.snapshot();
  });
  return Object.freeze({cols,rows,frames:Object.freeze(frames),durationsMs:holds,durationMs});
}
