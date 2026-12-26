import { coverageByte } from './blend.js';
import { glyphWidth } from '../term/cell.js';
import { checkStyle } from './theme.js';

// A clip can split a pair at either edge. Check the adjoining source cell
// before replacing the visible half with a styled blank. Never cross a row.
export function surfaceSpan(frame, y, start, count, x, destY, put) {
  const {cols, ch, fg, bg, at} = frame;
  const end = start+count;
  for (let col = start; col < end; col++, x++) {
    const i = y*cols+col, g = ch[i], f = fg[i], b = bg[i], a = at[i];
    checkStyle(f,b,a);
    const w = glyphWidth(g,col+1<cols && ch[i+1]==='');
    if (w === 1) {
      put(x,destY,g,f,b,a,1);
      continue;
    }
    const tail = g === '' && col === start && col > 0 && glyphWidth(ch[i-1],true) === 2;
    const head = w === 2 && col+1 < cols && ch[i+1] === '';
    if (!tail && !head) throw TypeError('Invalid surface glyph or wide pair');
    const other = tail ? i-1 : i+1;
    if (fg[other] !== f || bg[other] !== b || at[other] !== a)
      throw TypeError('Mismatched wide glyph styles');
    if (tail || col+1 === end) put(x,destY,' ',f,b,a,1);
    else {
      put(x,destY,g,f,b,a,2);
      col++;
      x++;
    }
  }
}

// An opt-in immutable copy of frequently reused art. Validate the actual
// copy rather than trusting the source to remain unchanged between paints.
const narrow = new WeakSet();
export function prepareFrame({cols,rows,ch,fg,bg,at,coverage}) {
  const size = cols*rows;
  if (![cols,rows].every(n=>Number.isSafeInteger(n) && n>0) || size>262144 ||
      ![ch,fg,bg,at].every(a=>(Array.isArray(a) || ArrayBuffer.isView(a)) && a.length===size))
    throw RangeError('Invalid prepared frame size');
  function copy(source) {
    const cells = new Array(size);
    for (let i=0;i<size;i++) cells[i] = source[i];
    return Object.freeze(cells);
  }
  if (coverage!==undefined && coverage?.length!==size) throw RangeError('Invalid coverage size');
  const frame = Object.freeze({cols,rows,ch:copy(ch),fg:copy(fg),bg:copy(bg),at:copy(at),
    ...(coverage!==undefined && {coverage:Object.freeze(Array.from({length:size},(_,i)=>coverageByte(coverage[i])))})});
  let single = true;
  const check = (x,y,g,f,b,a,w)=>{ if (w===2) single=false; };
  for (let y=0;y<rows;y++) surfaceSpan(frame,y,0,cols,0,y,check);
  if (single) narrow.add(frame);
  return frame;
}

export function preparedNarrow(frame) { return narrow.has(frame); }
