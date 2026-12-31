import {graphicsMode} from '../term/graphics-mode.js';
import {presentation} from './presentation.js';
import {audioState} from '../services/audio-state.js';

export function viewCapabilities(ui) {
  const output = presentation.get(ui);
  if (!output) throw TypeError('Expected a TAF session or app view');
  const pixels = output.cellPixels?.();
  return Object.freeze({
    cols:ui.cols,rows:ui.rows,encoding:output.encoding,color:output.color,
    linkQuality:output.quality(),maxFPS:output.blocked() || output.plain ? 0 : output.fps(),
    audio:audioState(output.plain ? undefined : ui.services?.audio),
    plain:output.plain,reducedMotion:!!output.reduced,pointer:!!output.mouse,
    // A presentation hint only. The output layer rechecks each grant at flush.
    graphicsMode:pixels ? 'web' : !output.plain && !output.cells && !output.blocked() && output.bitmapBudget?.() > 0
      ? graphicsMode(output.graphics?.(), 'auto') : 'text',
    ...(pixels && {cellPixels:Object.freeze({...pixels})}),
    drag:!!output.dragCapable,
    keyPhases:!!output.keyPhases,cells:output.cells,
  });
}
