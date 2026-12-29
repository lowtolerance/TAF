import {measure} from './measure.js';
import {checkStyle} from '../ui/theme.js';

// Bits point out of the cell. A lone endpoint looks like a full stroke
// on CP437, but retains its direction for the next rule in this paint.
const north=1, east=2, south=4, west=8;
const borders = ' │─└││┌├─┘─┴┐┤┬┼';
const ascii = ' |-+||++-+-+++++';

export function lettering(target, caps={}) {
  const {cols,rows} = target;
  if (![cols,rows].every(n=>Number.isSafeInteger(n) && n>0) || cols*rows>262144 ||
      target.ch?.length!==cols*rows || typeof target.set!=='function')
    throw RangeError('Expected a writable grid of at most 262144 cells');
  const profile = {encoding:caps.encoding ?? 'cp437', width:'grapheme'};
  const plain = !!caps.plain, glyphs = plain ? ascii : borders;
  const strokes = new Uint8Array(cols*rows);

  function pen({fg=-1,bg=-1,at=0}, ...coords) {
    if (cols!==target.cols || rows!==target.rows) throw RangeError('Recreate lettering after resize');
    if (!coords.every(Number.isSafeInteger)) throw RangeError('Expected integer lettering coordinates');
    checkStyle(fg,bg,at);
    return plain ? {fg:-1,bg:-1,at:0} : {fg,bg,at};
  }

  // Shrink a clipped row to exclude any straddling destination pair. A
  // vertical stroke, for example, must never erase a neighboring column.
  function limits(y,left,right) {
    left = Math.max(0,left);
    right = Math.min(cols,right);
    const offset = y*cols;
    if (target.ch[offset+left]==='') left++;
    if (right<cols && target.ch[offset+right]==='') right--;
    return [left,right];
  }

  function line(x0,y0,x1,y1,{fg,bg,at}) {
    const across = y0===y1;
    if (!across && x0!==x1) throw RangeError('Expected a horizontal or vertical rule');
    const first = Math.min(x0,x1), last = Math.max(x0,x1);
    const top = Math.min(y0,y1), bottom = Math.max(y0,y1);
    if (first>=cols || last<0) return;
    for (let y=Math.max(0,top); y<=Math.min(rows-1,bottom); y++) {
      const [left,right] = limits(y,first,last+1);
      for (let x=left; x<right; x++) {
        const i = y*cols+x;
        const old = glyphs[strokes[i]]===target.ch[i] ? strokes[i] : 0;
        const mask = across ? (x>first ? west : 0) | (x<last ? east : 0)
                            : (y>top ? north : 0) | (y<bottom ? south : 0);
        strokes[i] = old | (mask || (east|west));
        target.set(x,y,glyphs[strokes[i]],fg,bg,at);
      }
    }
  }

  const api = {
    rule(x0,y0,x1,y1,style={}) {
      line(x0,y0,x1,y1,pen(style,x0,y0,x1,y1));
      return api;
    },
    box(x,y,w,h,style={}) {
      const ink = pen(style,x,y,w,h,x+w,y+h);
      if (w<0 || h<0) throw RangeError('Expected nonnegative box dimensions');
      if (!w || !h) return api;
      const right=x+w-1, bottom=y+h-1;
      if (w===1 || h===1) line(x,y,right,bottom,ink);
      else {
        line(x,y,right,y,ink);
        line(x,bottom,right,bottom,ink);
        line(x,y,x,bottom,ink);
        line(right,y,right,bottom,ink);
      }
      return api;
    },
    label(x,y,width,text,style={}) {
      const {fg,bg,at} = pen(style,x,y,width,x+width);
      const {align='left'} = style;
      if (width<0 || !['left','center','right'].includes(align))
        throw RangeError('Invalid label width or alignment');
      if (!width || y<0 || y>=rows || x>=cols || x+width<=0) return api;
      const runs = measure(text,profile);
      let used=0;
      for (const {cells} of runs) {
        if (used+cells>width) break;
        used+=cells;
      }
      const gap = width-used;
      let col = x + (align==='left' ? 0 : align==='right' ? gap : Math.floor(gap/2));
      const [left,right] = limits(y,x,x+width);
      for (const {display,cells} of runs) {
        if (col+cells>right || cells>used) break;
        if (col>=left) {
          target.set(col,y,display,fg,bg,at);
          // Keycaps and flags can start with a narrow code point.
          if (cells===2) target.set(col+1,y,'',fg,bg,at);
          strokes.fill(0,y*cols+col,y*cols+col+cells);
        }
        col+=cells;
        used-=cells;
      }
      return api;
    },
  };
  return Object.freeze(api);
}
