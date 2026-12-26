import { measure } from '../term/measure.js';
import { checkStyle } from './theme.js';
import { validateSequence } from './frames.js';
import { checkSeed, noise } from './transition-kind.js';

function checkGlyph(value) {
  const runs = typeof value === 'string' && value.length <= 32
    ? measure(value,{width:'grapheme',encoding:'utf8'}) : [];
  if (runs.length !== 1 || runs[0].display !== value || runs[0].cells !== 1)
    throw TypeError('Expected one printable particle cell');
}

function wrap(n, length) {
  return ((n % length) + length) % length;
}

// Run trusted code at construction only, never during presentation or when
// decoding an asset. A point can produce at most one cell per step.
export function particleFrames({
  cols, rows, count=24, steps=12, stepMs=100, seed=0, glyph='·', fg=15, bg=-1, dx=0, dy=1,
}, plot) {
  if (!Number.isInteger(count) || count < 1 || count > 1024 ||
      !Number.isInteger(steps) || steps < 1 || steps > 127 || count*steps > 65536)
    throw RangeError('Particle or plot budget exceeded');
  if (![dx,dy].every(v => Number.isInteger(v) && Math.abs(v) <= 1024))
    throw RangeError('Invalid particle velocity');
  if (plot !== undefined && typeof plot !== 'function') throw TypeError('Expected a plot function');
  checkSeed(seed);
  checkStyle(fg,bg,0);
  checkGlyph(glyph);
  const durationsMs = new Array(steps).fill(stepMs);
  const durationMs = validateSequence(cols,rows,durationsMs);
  const size = cols*rows;
  const frames = durationsMs.map((_,step) => {
    const ch = new Array(size).fill(' '), colors = new Int32Array(size).fill(fg);
    for (let index=0; index<count; index++) {
      let x = wrap(Math.floor(noise(index*2,seed)*cols)+step*dx,cols);
      let y = wrap(Math.floor(noise(index*2+1,seed)*rows)+step*dy,rows);
      let cell = glyph, color = fg;
      if (plot) {
        const point = plot({index,step,atMs:step*stepMs,x,y});
        if (point === null) continue;
        if (typeof point?.then === 'function') {
          Promise.resolve(point).catch(() => {});
          throw TypeError('Particle plots must be synchronous');
        }
        ({x,y,glyph:cell=glyph,fg:color=fg} = point);
        if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y))
          throw RangeError('Expected integer particle coordinates');
        if (cell !== glyph) checkGlyph(cell);
        checkStyle(color,bg,0);
        if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
      }
      ch[y*cols+x] = cell;
      colors[y*cols+x] = color;
    }
    return {cols,rows,ch,fg:colors,bg:new Int32Array(size).fill(bg),at:new Uint8Array(size)};
  });
  return Object.freeze({cols,rows,frames:Object.freeze(frames),durationsMs:Object.freeze(durationsMs),durationMs});
}
