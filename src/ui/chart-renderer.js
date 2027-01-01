// Text-mode charts. Columns and bars use eighth blocks, lines use braille dots.
import { strWidth } from '@lowtolerance/taf/term/width';
import { BOLD, Screen } from '@lowtolerance/taf/term/screen';
import { attachDrawing } from '@lowtolerance/taf/term/drawing';

export const chartTypes = Object.freeze(['column','bar','line']);
export const maxSeries = 8;
const up = [' ','▁','▂','▃','▄','▅','▆','▇','█'], right = [' ','▏','▎','▍','▌','▋','▊','▉','█'];

export function ticks(min, max, count) {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min>max) return [0,1];
  if (min === max) {
    const delta = Math.max(1,Math.abs(min)*0.01);
    if (Number.isFinite(max+delta)) max += delta;
    else min -= delta;
  }
  const rough = (max-min)/Math.max(1,count), power = 10**Math.floor(Math.log10(rough));
  const step = [1,2,2.5,5,10].map(n => n*power).find(n => n >= rough*0.999);
  if (!step || !Number.isFinite(step) || !Number.isSafeInteger(Math.floor(min/step))) return [min,max];
  const out = [];
  for (let i = Math.floor(min/step+1e-9); out.length<512; i++) {
    out.push(Number((i*step).toPrecision(12)));
    if (i*step >= max-step*1e-9) break;
  }
  return out.length>1 && out.at(-1)>out[0] && Number.isFinite(out.at(-1)) ? out : [min,max];
}
export function short(value) {
  const a = Math.abs(value);
  for (const [size,suffix] of [[1e12,'T'],[1e9,'B'],[1e6,'M'],[1e4,'k']])
    if (a >= size) return String(Number((value/(suffix === 'k' ? 1e3 : size)).toPrecision(3)))+suffix;
  return String(Number(value.toPrecision(a >= 100 ? 5 : 3)));
}
const trim = (text, width) => {
  if (strWidth(text) <= width) return text;
  let out = '';
  for (const ch of text) { if (strWidth(out+ch) > width-1) break; out += ch; }
  return width > 1 ? out+'…' : out;
};

export function drawChart(spec, cols, rows, colors, encoding='utf8') {
  const screen = new Screen(cols,rows), bg = colors.paper;
  screen.clear({bg});
  const classic = encoding==='cp437';
  const glyph = ch => {
    if (!classic) return ch;
    if (up.includes(ch) && ch!==' ') return up.indexOf(ch)<=4 ? '▄' : '█';
    if (right.includes(ch) && ch!==' ') return right.indexOf(ch)<=4 ? '▌' : '█';
    return ch==='▔' ? '─' : ch==='●' ? '■' : ch;
  };
  const put = (x,y,text,fg,at = 0) => screen.put(x,y,classic ? Array.from(text,glyph).join('') : text,{fg,bg,at});
  const series = spec.series.slice(0,maxSeries), many = series.length > 1;
  const values = series.flatMap(s => s.values).filter(v => v !== undefined);
  let top = 0;
  const say = text => put(Math.max(0,Math.floor((cols-strWidth(text))/2)),Math.floor(rows/2),text,colors.dim);
  if (spec.title) put(0,top++,trim(spec.title,cols),colors.head,BOLD);
  if (values.some(v=>!Number.isFinite(v) || Math.abs(v)>1e100 || (v!==0 && Math.abs(v)<1e-100))) { say('Value out of range'); return screen; }
  if (!values.length) { say('No numbers to chart'); return screen; }
  if (many) {
    let x = 0;
    series.forEach((s,i) => {
      const name = trim(s.name || `Series ${i+1}`,Math.max(4,Math.floor(cols/2)));
      if (x && x+strWidth(name)+2 > cols) { x = 0; top++; }
      put(x,top,'■',colors.series[i]);
      x = put(x+2,top,name,colors.soft)+2;
    });
    top++;
  }
  if (spec.title || many) top++;
  const height = rows-top;
  if (height < 4 || cols < 16) { screen.clear({bg}); say('Too small for a chart'); return screen; }
  const low = Math.min(0,...values), high = Math.max(0,...values), n = spec.labels.length;

  if (spec.type === 'bar') {
    const each = series.length, gap = n*(each+1)-1 <= height ? 1 : 0;
    const shown = Math.min(n,Math.max(1,Math.floor((height+gap)/(each+gap))));
    const names = Math.min(Math.floor(cols/3),Math.max(1,...spec.labels.map(strWidth)));
    const tags = Math.max(...values.map(v => short(v).length))+1;
    const room = Math.max(4,cols-names-2-tags-(low < 0 ? tags : 0)), unit = room/(high-low || 1);
    const zero = names+2+(low < 0 ? tags : 0)+Math.round(-low*unit);
    const more = n > shown;
    for (let i = 0; i < shown; i++) {
      const y = top+i*(each+gap);
      if (more && i === shown-1) { put(0,y,`${n-shown+1} more`,colors.dim); break; }
      const label = trim(spec.labels[i],names);
      put(names-strWidth(label),y+Math.floor((each-1)/2),label,colors.soft);
      series.forEach((s,k) => {
        const v = s.values[i];
        if (v === undefined) return;
        const size = Math.round(Math.abs(v)*unit*8), full = size >> 3, color = colors.series[k];
        if (v < 0) {
          for (let c = 1; c <= Math.round(size/8); c++) put(zero-c,y+k,'█',color);
          put(zero-Math.round(size/8)-short(v).length-1,y+k,short(v),colors.soft);
        } else {
          for (let c = 0; c < full; c++) put(zero+c,y+k,'█',color);
          if (size%8) put(zero+full,y+k,right[size%8],color);
          put(zero+full+(size%8 ? 1 : 0)+1,y+k,short(v),colors.soft);
        }
      });
    }
    for (let y = top; y < rows; y++) if (screen.get(zero,y).ch === ' ') put(zero,y,'▏',colors.rule);
    return screen;
  }

  // A line does not need to start at zero. A column does.
  const from = spec.type === 'line' ? Math.min(...values) : low, to = spec.type === 'line' ? Math.max(...values) : high;
  // Leave a row above the tallest column for its number.
  if (spec.type === 'column' && !many) top++;
  const plot = rows-top-2, marks = ticks(from,to,Math.max(1,Math.floor(plot/3)));
  const min = marks[0], max = marks.at(-1), labels = marks.map(short);
  const axis = Math.max(...labels.map(text => text.length))+1, width = cols-axis-1;
  if (width<2) { screen.clear({bg}); say('Too small for a chart'); return screen; }
  const rowOf = v => top+plot-Math.round((v-min)/(max-min)*plot);
  marks.forEach((v,i) => {
    const y = rowOf(v);
    put(axis-1-labels[i].length,y,labels[i],colors.dim);
    put(axis,y,(v === 0 && spec.type === 'column' && low === 0 ? '▔' : '─').repeat(width),v === 0 || (!i && min > 0) ? colors.axis : colors.rule);
  });
  if (spec.type === 'column') {
    const slot = Math.floor(width/n), each = Math.min(8,Math.floor((slot-1)/series.length));
    if (each < 1) { screen.clear({bg}); say('Too many columns. Try a line or bar chart.'); return screen; }
    // The baseline shares its row with the axis, so bars stand on the row above.
    const zero = rowOf(0), scale = plot*8/(max-min);
    for (let i = 0; i < n; i++) {
      const start = axis+i*slot+Math.floor((slot-each*series.length)/2);
      series.forEach((s,k) => {
        const v = s.values[i];
        if (v === undefined) return;
        const size = Math.round(Math.abs(v)*scale), full = size >> 3, x = start+k*each, w = Math.max(1,each-(many && each > 2 ? 1 : 0));
        const color = colors.series[k];
        for (let r = 1; r <= full+1; r++) {
          const part = r <= full ? 8 : size%8, y = v < 0 ? zero+r : zero-r;
          if (!part || y < top || y >= rows) continue;
          for (let c = 0; c < w; c++) {
            if (v < 0 && part < 8) screen.set(x+c,y,glyph(up[8-part]),bg,color);
            else screen.set(x+c,y,glyph(up[part]),color,bg);
          }
        }
        const tag = short(v), y = v < 0 ? zero+full+1+(size%8 ? 1 : 0) : zero-full-1-(size%8 ? 1 : 0);
        if (!many && tag.length <= slot-1 && y >= top-1 && y < rows-1) put(x+Math.floor((w-tag.length)/2),y,tag,colors.soft);
      });
    }
    axisLabels(i => axis+i*slot+Math.floor(slot/2),slot-1);
  } else {
    const dots = new Map(), w = width*2-1, h = plot*4;
    const px = i => n === 1 ? Math.floor(w/2) : Math.round(i/(n-1)*w);
    const py = v => Math.round((max-v)/(max-min)*h)+2;
    const bits = [[1,8],[2,16],[4,32],[64,128]];
    const dot = (x,y,k) => {
      const key = `${x>>1},${y>>2}`, cell = dots.get(key) ?? {bits:0};
      dots.set(key,{bits:cell.bits | bits[y&3][x&1],k});
    };
    series.forEach((s,k) => {
      let last;
      s.values.forEach((v,i) => {
        if (v === undefined) { last = undefined; return; }
        const x = px(i), y = py(v), start = last ?? {x,y}, steps = Math.max(1,Math.abs(x-start.x),Math.abs(y-start.y));
        for (let t = 0; t <= steps; t++) dot(Math.round(start.x+(x-start.x)*t/steps),Math.round(start.y+(y-start.y)*t/steps),k);
        last = {x,y};
      });
    });
    // The same chart without its dots, for a client that can draw the lines.
    const base = classic ? undefined : new Screen(cols,rows);
    base?.restore(screen.snapshot());
    for (const [key,{bits:pattern,k}] of dots) {
      const [x,y] = key.split(',').map(Number);
      if (top+y < rows-1) put(axis+x,top+y,classic ? ((pattern&27) && (pattern&228) ? '█' : pattern&27 ? '▀' : '▄') : String.fromCharCode(0x2800+pattern),colors.series[k]);
    }
    const marked = n <= width/6;
    if (marked) series.forEach((s,k) => s.values.forEach((v,i) => {
      if (v !== undefined) put(axis+(px(i)>>1),top+(py(v)>>2),'●',colors.series[k]);
    }));
    axisLabels(i => axis+(px(i)>>1),Math.max(3,Math.floor(width/n)-1));
    if (base) {
      for (let x = 0; x < cols; x++) { const c = screen.get(x,rows-1); base.set(x,rows-1,c.ch || ' ',c.fg,c.bg,c.at); }
      const lines = [], points = [];
      const X = i => axis+((n === 1 ? w/2 : i/(n-1)*w)+.5)/2, Y = v => top+((max-v)/(max-min)*h+2)/4;
      series.forEach((s,k) => s.values.forEach((v,i) => {
        if (v === undefined) return;
        const last = i ? s.values[i-1] : undefined, color = colors.series[k];
        if (last !== undefined) lines.push(['line',X(i-1),Y(last),X(i),Y(v),color,2]);
        if (marked || (last === undefined && s.values[i+1] === undefined)) points.push(['disc',X(i),Y(v),3,color]);
      }));
      if (lines.length+points.length <= 4096) attachDrawing(screen,{base,ops:[...lines,...points]});
    }
  }
  return screen;

  function axisLabels(at, room) {
    // Thin the labels until they fit, and always start with the first.
    const wide = Math.min(12,Math.max(...spec.labels.map(strWidth)));
    const every = room >= wide ? 1 : Math.ceil((wide+1)/(room+1)), space = every*(room+1)-1;
    for (let i = 0; i < n; i += every) {
      const label = trim(spec.labels[i],space);
      put(Math.max(axis,Math.min(cols-strWidth(label),at(i)-Math.floor(strWidth(label)/2))),rows-1,label,colors.dim);
    }
  }
}

/** One character per value, for a cell or a sentence. */
export function sparkline(values,encoding='utf8') {
  const scale = encoding==='cp437' ? ' .:-=+*#█' : up;
  const known = values.filter(v => Number.isFinite(v)), min = Math.min(...known), max = Math.max(...known);
  return values.map(v => Number.isFinite(v) ? scale[1+Math.round((max === min ? 0.5 : (v-min)/(max-min))*7)] : ' ').join('');
}
