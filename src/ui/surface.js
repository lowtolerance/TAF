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
