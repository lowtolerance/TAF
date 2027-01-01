// Lay blocks out as lines of cells and paint them. A line knows the characters
// it shows, so a click, an arrow key and the painter agree on every position.
import { charWidth, strWidth } from '@lowtolerance/taf/term/width';
import { BOLD as B, ITALIC as I } from '@lowtolerance/taf/term/screen';
import { BOLD, CODE, ITALIC, STRIKE, linkOf, lists, numbers, textOf, verbatim } from './markdown.js';
import { bigHeight, bigWidth, drawable, putBig } from './bigtext.js';
import { drawChart, parseChart } from './charts.js';
import { carryDrawings } from '@lowtolerance/taf/term/drawing';

/** Break at spaces. Spaces that do not fit hang past the edge. */
export function breakLines(chars, width, size = charWidth) {
  const lines = [];
  let from = 0, w = 0, gap = -1, gapWidth = 0, full = 0;
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] === '\n') {
      lines.push({from,to:i,w});
      from = i+1;
      w = full = 0;
      gap = -1;
      continue;
    }
    const n = size(chars[i]), blank = chars[i] === ' ';
    if (!blank && w+n > width && i > from) {
      if (gap >= from) {
        lines.push({from,to:gap+1,w:gapWidth,soft:true});
        from = gap+1;
        w -= full;
      } else {
        lines.push({from,to:i,w,soft:true});
        from = i;
        w = 0;
      }
      gap = -1;
    }
    if (blank) {
      if (i === from || chars[i-1] !== ' ') gapWidth = w;
      gap = i;
      full = w+n;
    }
    w += n;
  }
  lines.push({from,to:chars.length,w});
  return lines;
}

function tableRows(b) {
  const rows = textOf(b).split('\n').map(line => line.trim());
  if (rows.length < 2 || !rows.every(row => row.startsWith('|')) || !/^\|[\s:|-]+\|?$/.test(rows[1])) return;
  const cells = rows.map(row => row.replace(/^\||\|$/g,'').split(/(?<!\\)\|/).map(cell => cell.trim().replaceAll('\\|','|').replace(/[*_`~]{1,2}(.+?)[*_`~]{1,2}/g,'$1')));
  const align = cells[1].map(cell => cell.endsWith(':') ? cell.startsWith(':') ? 'center' : 'end' : 'start');
  return {rows:[cells[0],...cells.slice(2)],align};
}

export function drawTable({rows,align}, width, colors, Screen) {
  const cols = Math.max(...rows.map(row => row.length));
  const widths = Array.from({length:cols},(_,c) => Math.max(1,...rows.map(row => strWidth(row[c] ?? ''))));
  const room = width-(cols-1)*3;
  if (room < cols) return;
  // Shrink the widest column first.
  while (widths.reduce((a,b) => a+b,0) > room) widths[widths.indexOf(Math.max(...widths))]--;
  const total = widths.reduce((a,b) => a+b,0)+(cols-1)*3;
  const frame = new Screen(total,rows.length+1);
  frame.clear({bg:colors.paper});
  rows.forEach((row,r) => {
    let x = 0;
    for (let c = 0; c < cols; c++) {
      const value = row[c] ?? '', fit = strWidth(value) > widths[c] ? cut(value,widths[c]) : value;
      const free = widths[c]-strWidth(fit);
      const at = align[c] === 'end' ? free : align[c] === 'center' ? Math.floor(free/2) : 0;
      frame.put(x+at,r ? r+1 : 0,fit,r ? {fg:colors.ink,bg:colors.paper} : {fg:colors.head,bg:colors.paper,at:B});
      x += widths[c]+3;
    }
  });
  frame.put(0,1,'─'.repeat(total),{fg:colors.rule,bg:colors.paper});
  return frame;
}
export function cut(text, width) {
  let out = '', w = 0;
  for (const ch of text) {
    if (w+charWidth(ch) > width-1) return width > 0 ? out+'…' : '';
    out += ch;
    w += charWidth(ch);
  }
  return out;
}

// A table or chart shows its picture until the caret enters it.
function picture(b, width, colors, Screen, encoding) {
  if (b.type === 'code' && b.lang === 'chart') {
    const spec = parseChart(textOf(b));
    return spec && width >= 24 ? drawChart(spec,Math.min(width,colors.chartHeight ? 110 : 72),colors.chartHeight ?? 12,colors,encoding) : undefined;
  }
  const table = b.type === 'raw' && tableRows(b);
  return table ? drawTable(table,width,colors,Screen) : undefined;
}

const cache = new WeakMap(), wrapped = new WeakMap();

/**
 * Lay out blocks from the top. `heading(b)` may return {big, after} for a level.
 * Returns lines with x, y, w and the range of characters each one shows.
 */
export function flow(blocks, width, {colors, active = -1, Screen, encoding = 'utf8', big = () => false, gap = () => 1, align = 'start', x:left = 0, y:top = 0, first = 0}) {
  const lines = [], order = numbers(blocks);
  const classic = encoding === 'cp437', bullets = classic ? ['∙','-','+'] : ['•','◦','▪'];
  const task = classic ? ['[ ] ','[x] '] : ['□ ','■ '];
  let y = top;
  blocks.forEach((b,index) => {
    const i = index+first;
    if (index) y += gap(blocks[index-1],b);
    const inset = lists.has(b.type) ? 2*(b.indent ?? 0) : b.type === 'quote' ? 2 : verbatim.has(b.type) ? 1 : 0;
    const lead = b.type === 'ul' ? bullets[(b.indent ?? 0)%3]+' ' : b.type === 'ol' ? order[index]+'. ' :
      b.type === 'todo' ? task[b.checked ? 1 : 0] : '';
    const x = inset+strWidth(lead), room = Math.max(4,width-x-(verbatim.has(b.type) ? 1 : 0));
    if (b.type === 'hr') {
      lines.push({b:i,from:0,to:0,x:left,y,w:0,h:1,room:width,rule:true,block:b});
      y++;
      return;
    }
    const drawn = i === active ? undefined : (() => {
      const known = cache.get(b);
      if (known?.width === width && known.colors === colors && known.encoding === encoding) return known.frame;
      const frame = picture(b,width,colors,Screen,encoding);
      cache.set(b,{width,colors,encoding,frame});
      return frame;
    })();
    if (drawn) {
      const at = align === 'center' ? Math.floor((width-drawn.cols)/2) : 0;
      for (let row = 0; row < drawn.rows; row++)
        lines.push({b:i,from:0,to:0,x:left+at,y:y++,w:drawn.cols,h:1,room:width,frame:drawn,row,block:b});
      return;
    }
    const large = big(b) && drawable(b.chars);
    const h = large ? bigHeight : 1;
    let broken = wrapped.get(b);
    if (broken?.room !== room || broken.large !== large)
      wrapped.set(b,broken = {room,large,parts:breakLines(b.chars,room,large ? bigWidth : charWidth)});
    broken.parts.forEach((line,k) => {
      const w = large ? Math.max(0,line.w-1) : line.w;
      const shift = align === 'center' && !verbatim.has(b.type) ? Math.max(0,Math.floor((width-x-w)/2)) : 0;
      lines.push({...line,b:i,x:left+x+shift,y,w,h,room,big:large,lead:k ? '' : lead,leadX:left+inset+shift,block:b,inset,edge:left,width,centered:align === 'center'});
      y += h+(large ? 1 : 0);
    });
    if (large) y--;
  });
  return Object.assign(lines,{height:y-top,bottom:y});
}

export function lineAt(lines, caret) {
  let hit;
  for (const line of lines) if (line.b === caret.b && line.from <= caret.o) hit = line;
  return hit ?? lines.find(line => line.b === caret.b) ?? lines[0];
}
const cell = (line, ch) => line.big ? bigWidth(ch) : charWidth(ch);
export function columnOf(line, o) {
  let x = line.x;
  for (let i = line.from; i < o && i < line.to; i++) x += cell(line,line.block.chars[i]);
  return x;
}
export function offsetAt(line, x) {
  let at = line.x, o = line.from;
  // A soft break keeps its hanging space on the line above.
  const end = line.soft ? line.to-1 : line.to;
  while (o < end) {
    const n = cell(line,line.block.chars[o]);
    if (at+Math.ceil(n/2) > x) break;
    at += n;
    o++;
  }
  return o;
}
/** The text position nearest to a cell. */
export function hitTest(lines, x, y) {
  let best, score = Infinity;
  for (const line of lines) {
    const dy = y < line.y ? line.y-y : y >= line.y+line.h ? y-line.y-line.h+1 : 0;
    const from = line.edge ?? line.x, to = from+(line.width ?? line.room);
    const dx = x < from ? from-x : x >= to ? x-to+1 : 0;
    const d = dy*4+dx;
    if (d < score) { score = d; best = line; }
  }
  return best && {line:best, caret:{b:best.b,o:offsetAt(best,x)}};
}
export function vertical(lines, caret, by, goal) {
  const line = lineAt(lines,caret);
  let index = lines.indexOf(line)+by;
  // Cross a picture in one step.
  while (lines[index]?.frame && lines[index].frame === line?.frame) index += Math.sign(by);
  const next = lines[Math.max(0,Math.min(lines.length-1,index))];
  if (index < 0) return {b:next.b,o:next.from};
  if (index >= lines.length) return {b:next.b,o:next.to};
  return {b:next.b,o:offsetAt(next,goal)};
}

/** Paint laid out lines, shifted up by `scroll`, into a clipped region. */
export function paintFlow(screen, lines, {colors, scroll = 0, x:dx = 0, y:dy = 0, h, range, caret, found, current}) {
  let cursor;
  for (const line of lines) {
    const y = line.y-scroll;
    if (y+line.h <= 0 || y >= h) continue;
    const b = line.block, put = (x,row,text,style) => {
      if (row >= 0 && row < h) screen.put(x+dx,row+dy,text,{bg:colors.paper,...style});
    };
    const holds = caret && caret.b === line.b && lineAt(lines,caret) === line;
    if (line.frame) {
      for (let x = 0; x < line.frame.cols; x++) {
        const c = line.frame.get(x,line.row);
        if (c.ch !== '') put(line.x+x,y,c.ch,{fg:c.fg,bg:c.bg,at:c.at});
      }
      carryDrawings(line.frame,screen,line.x+dx,y-line.row+dy);
      continue;
    }
    if (line.rule) {
      put(line.x,y,'─'.repeat(line.room),{fg:holds ? colors.accent : colors.rule});
      if (holds) cursor = {x:line.x+dx,y:y+dy,w:1,h:1};
      continue;
    }
    if (verbatim.has(b.type)) {
      const fill = colors.code;
      for (let x = 0; x < line.width; x++) put(line.edge+x,y,' ',{bg:fill});
      if (!line.from && b.lang) put(line.edge+line.width-strWidth(b.lang)-1,y,b.lang,{bg:fill,fg:colors.dim});
    }
    if (b.type === 'quote' && !line.centered) put(line.edge,y,'▌',{fg:colors.accent});
    if (line.lead) {
      const marker = b.type === 'todo' && !b.checked ? colors.dim : colors.accent;
      put(line.leadX,y,line.lead,{fg:marker});
    }
    let x = line.x;
    const heading = b.type === 'h', done = b.type === 'todo' && b.checked;
    for (let i = line.from; i <= line.to; i++) {
      const ch = b.chars[i], mark = b.marks[i] ?? 0, at = {b:line.b,o:i};
      const picked = range && !(at.b < range.from.b || (at.b === range.from.b && at.o < range.from.o)) &&
        (at.b < range.to.b || (at.b === range.to.b && at.o < range.to.o));
      const match = found?.findIndex(f => f.b === line.b && i >= f.o && i < f.o+f.n) ?? -1;
      const isEnd = i === line.to;
      if (isEnd && (line.soft || !picked)) {
        if (holds && caret.o === i) cursor = {x:x+dx,y:y+dy,w:1,h:line.h};
        break;
      }
      let fg = heading ? colors.head : b.type === 'quote' ? colors.soft : done ? colors.dim : colors.ink;
      let bg = verbatim.has(b.type) ? colors.code : colors.paper, attr = heading && !line.big ? B : 0;
      if (mark & BOLD) { attr |= B; fg = colors.strong; }
      if (mark & ITALIC) attr |= I;
      if (mark & STRIKE) fg = colors.dim;
      if (mark & CODE) { bg = colors.code; fg = colors.codeInk; }
      if (linkOf(mark)) { fg = colors.link; attr |= 8; }
      if (match >= 0) { bg = match === current ? colors.accent : colors.find; fg = match === current ? colors.onAccent : colors.ink; }
      if (picked) { bg = colors.select; fg = colors.onSelect; }
      const n = isEnd ? 1 : cell(line,ch);
      if (holds && caret.o === i) cursor = {x:x+dx,y:y+dy,w:line.big ? n-1 : Math.max(1,n),h:line.h};
      if (line.big) {
        if (y >= 0 && y+line.h <= h) {
          if (bg !== colors.paper) screen.fill(x+dx,y+dy,n,line.h,' ',{bg});
          if (!isEnd) putBig(screen,x+dx,y+dy,ch,mark & BOLD ? colors.accent : fg,bg);
        }
      } else put(x,y,isEnd || ch === '\n' ? ' ' : ch,{fg,bg,at:attr});
      x += n;
    }
  }
  return cursor;
}
