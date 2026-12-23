import { surfaceFrame } from './layout.js';
import { surfaceSpan } from './surface.js';

// Pure, caller-owned snapshots. Never retain a view, session or event handler.
export function composeTransition(outgoing, incoming, progress, {transition='wipe', mode='full'}={}) {
  if (!Number.isFinite(progress) || progress < 0 || progress > 1)
    throw RangeError('Expected transition progress between 0 and 1');
  if (!['wipe','slide','cut'].includes(transition) || !['full','reduced','off'].includes(mode))
    throw RangeError('Invalid transition or motion mode');
  const {cols,rows} = surfaceFrame({frame:incoming, children:[]});
  const size = cols*rows;
  if (size > 262144) throw RangeError('Transition exceeds 262144 cells');
  let split = cols;
  if (mode === 'full' && progress < 1) {
    surfaceFrame({frame:outgoing, children:[]});
    if (outgoing.cols === cols && outgoing.rows === rows)
      split = transition === 'cut' ? 0 : Math.round(cols*progress);
  }
  const slide = transition === 'slide';
  const ch = new Array(size), fg = new Int32Array(size), bg = new Int32Array(size), at = new Uint8Array(size);
  function put(x,y,g,f,b,a,w) {
    const i = y*cols+x;
    ch[i] = g;
    fg[i] = f;
    bg[i] = b;
    at[i] = a;
    if (w === 2) {
      ch[i+1] = '';
      fg[i+1] = f;
      bg[i+1] = b;
      at[i+1] = a;
    }
  }
  for (let y = 0; y < rows; y++) {
    if (split) surfaceSpan(incoming,y,slide ? cols-split : 0,split,0,y,put);
    if (split < cols) surfaceSpan(outgoing,y,slide ? 0 : split,cols-split,split,y,put);
  }
  return {cols,rows,ch,fg,bg,at};
}
