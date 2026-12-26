import { coverageByte } from './blend.js';
import { surfaceFrame } from './layout.js';
import { checkSeed, isTransition, noise } from './transition-kind.js';
import { surfaceSpan } from './surface.js';

// Pure, caller-owned snapshots. Never retain a view, session or event handler.
export function composeTransition(outgoing, incoming, progress, {transition='wipe', mode='full', seed=0}={}) {
  if (!Number.isFinite(progress) || progress < 0 || progress > 1)
    throw RangeError('Expected transition progress between 0 and 1');
  if (!isTransition(transition) || !['full','reduced','off'].includes(mode))
    throw RangeError('Invalid transition or motion mode');
  checkSeed(seed);
  const {cols,rows} = surfaceFrame({frame:incoming, children:[]});
  const size = cols*rows;
  if (size > 262144) throw RangeError('Transition exceeds 262144 cells');
  const vertical = transition === 'wipeDown' || transition === 'slideDown';
  const length = vertical ? rows : cols;
  let split = length, dissolve = false;
  if (mode === 'full' && progress < 1) {
    surfaceFrame({frame:outgoing, children:[]});
    if (outgoing.cols === cols && outgoing.rows === rows) {
      split = transition === 'cut' ? 0 : Math.round(length*progress);
      dissolve = transition === 'dissolve';
    }
  }
  const slide = transition === 'slide' || transition === 'slideDown';
  const ch = new Array(size), fg = new Int32Array(size), bg = new Int32Array(size), at = new Uint8Array(size);
  const coverage = incoming.coverage!==undefined || ((dissolve || split<length) && outgoing?.coverage!==undefined)
    ? new Uint8Array(size) : undefined;
  function copy(frame,row,start,count,x,y) {
    surfaceSpan(frame,row,start,count,x,y,put);
    if (coverage) {
      const src = row*cols+start, dest = y*cols+x;
      for (let i=0;i<count;i++)
        coverage[dest+i] = frame.coverage===undefined ? 255 : coverageByte(frame.coverage[src+i]);
    }
  }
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
    if (dissolve) {
      // A pair in either scene must switch as a unit, even when wide
      // glyphs overlap by one cell. Copy adjacent runs from the same frame.
      let start = 0, source;
      for (let x=0; x<cols; x++) {
        const i = y*cols+x;
        if (x && (incoming.ch[i] === '' || outgoing.ch[i] === '')) continue;
        const next = noise(i,seed) < progress ? incoming : outgoing;
        if (source && source !== next) {
          copy(source,y,start,x-start,start,y);
          start = x;
        }
        source = next;
      }
      copy(source,y,start,cols-start,start,y);
      continue;
    }
    if (vertical) {
      const entered = y < split;
      const row = slide ? y - split + (entered ? rows : 0) : y;
      copy(entered ? incoming : outgoing,row,0,cols,0,y);
      continue;
    }
    if (split) copy(incoming,y,slide ? cols-split : 0,split,0,y);
    if (split < cols) copy(outgoing,y,slide ? 0 : split,cols-split,split,y);
  }
  return {cols,rows,ch,fg,bg,at,...(coverage && {coverage})};
}
