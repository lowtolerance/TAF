// A view is data: boxes, text with {bindings}, and lists. It contains no code,
// so a client can draw it from its own copy of the state. The host draws the
// same view for a caller whose terminal cannot.
//
//   {k:'col'|'row', in:[node], size, gap, wide}
//   {k:'text', t:'… {room.topic}', fg, bg, at, fill}     or spans:[span]
//   {k:'line'}      {k:'rule'}                            horizontal, vertical
//   {k:'list', of:'room.log', item:[span], follow:true}
//   {k:'field', of:'me.draft', cursor:'me.pos', prompt, fg, bg}
//   span {t, w, right, fg, at, when}
//
// size is in cells along the parent. Without one, a node shares what is left.
// wide hides a node on a narrower screen. In a list the last span wraps.
import {BOLD, DIM, ITALIC, UNDERLINE, hex} from '../term/screen.js';
import {strWidth, charWidth} from '../term/width.js';
import {copy} from '../game/game-data.js';

const KINDS = new Set(['col','row','text','line','rule','list','field']);
const ATTR = {b:BOLD,d:DIM,i:ITALIC,u:UNDERLINE};
const PATH = /\{([\w.-]+)(?:\|(count|time))?\}/g;
const good = ok => { if (!ok) throw TypeError('Invalid store view'); };

export function checkView(definition) {
  const view = copy(definition,65536);
  let nodes = 0;
  const color = c => c === undefined || /^#[0-9a-f]{6}$/i.test(c) ||
    (c && typeof c === 'object' && typeof c.by === 'string' && Array.isArray(c.of) && c.of.length > 0 && c.of.every(v => /^#[0-9a-f]{6}$/i.test(v)));
  const size = n => n === undefined || (Number.isInteger(n) && n >= 0 && n <= 1000);
  const spans = list => {
    good(Array.isArray(list) && list.length > 0 && list.length <= 32);
    for (const s of list) good(s && typeof s.t === 'string' && size(s.w) && color(s.fg) && (s.at === undefined || typeof s.at === 'string') && (s.when === undefined || typeof s.when === 'string'));
  };
  (function walk(n,depth) {
    good(n && typeof n === 'object' && KINDS.has(n.k) && depth <= 16 && ++nodes <= 512);
    good(size(n.size) && size(n.gap) && size(n.wide) && color(n.fg) && color(n.bg));
    if (n.k === 'col' || n.k === 'row') { good(Array.isArray(n.in)); n.in.forEach(c => walk(c,depth+1)); }
    if (n.k === 'text') n.spans ? spans(n.spans) : good(typeof n.t === 'string');
    if (n.k === 'list') { good(typeof n.of === 'string'); spans(n.item); }
    if (n.k === 'field') good(typeof n.of === 'string');
  })(view,0);
  return view;
}

/** Two 32-bit halves. A view is only ever taken from the host that named it. */
export function viewHash(view) {
  const text = JSON.stringify(view);
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a^c,0x01000193);
    b = Math.imul(b^c,0x5bd1e995)^b>>>15;
  }
  return (a>>>0).toString(16).padStart(8,'0')+(b>>>0).toString(16).padStart(8,'0');
}

// Rows in a store are frozen and replaced, never edited, so a row that reads
// nothing but itself needs laying out once per width.
const layouts = new WeakMap();
const alone = item => item.every(s => !/\{[\w-]+\./.test(s.t) && !s.when?.includes('.') && !s.fg?.by?.includes('.'));
function layoutCache(item) {
  let cache = layouts.get(item);
  if (cache === undefined) layouts.set(item,cache = alone(item) ? new WeakMap() : null);
  return cache;
}

const two = n => String(n).padStart(2,'0');
function lookup(path,read,row) {
  const dot = path.indexOf('.');
  if (dot < 0) return row && Object.hasOwn(row,path) ? row[path] : undefined;
  const scope = read(path.slice(0,dot)), field = path.slice(dot+1);
  return scope?.has(field) ? scope.get(field) : undefined;
}
function text(template,read,row,zone) {
  return template.replace(PATH,(_,path,filter) => {
    const v = lookup(path,read,row);
    if (filter === 'count') return String(Array.isArray(v) ? v.length : v == null ? 0 : 1);
    if (filter === 'time') {
      if (!Number.isFinite(v)) return '';
      const d = new Date(v+zone*60000);
      return two(d.getUTCHours())+':'+two(d.getUTCMinutes());
    }
    return v == null || typeof v === 'object' ? '' : String(v);
  }).replace(/[\x00-\x1f\x7f-\x9f]/g,'');
}
function cut(s,w) {
  let out = '', n = 0;
  for (const ch of s) { const c = charWidth(ch); if (n+c > w) break; out += ch; n += c; }
  return out;
}
function wrap(s,w) {
  const out = [];
  let line = '';
  for (let word of s.split(' ')) {
    if (line && strWidth(line)+1+strWidth(word) <= w) { line += ' '+word; continue; }
    if (line) out.push(line);
    while (strWidth(word) > w) { const part = cut(word,w) || [...word][0]; out.push(part); word = word.slice(part.length); }
    line = word;
  }
  out.push(line);
  return out;
}

export function drawStoreView(screen,view,read,{zone = 0} = {}) {
  const color = (c,row) => {
    if (c === undefined) return -1;
    if (typeof c === 'string') return hex(c);
    let n = 0;
    for (const ch of String(lookup(c.by,read,row) ?? '').toLowerCase()) n = (n*31+ch.charCodeAt(0))>>>0;
    return hex(c.of[n%c.of.length]);
  };
  const attr = s => { let at = 0; for (const c of s ?? '') at |= ATTR[c] ?? 0; return at; };

  // One row of spans, or several when the last one wraps.
  function lay(list,row,width,wrapping) {
    const parts = list.filter(s => s.when === undefined || !!lookup(s.when,read,row));
    const lines = [[]];
    let x = 0;
    parts.forEach((s,i) => {
      const style = {fg:color(s.fg,row),at:attr(s.at)};
      let t = text(s.t,read,row,zone);
      if (wrapping && i === parts.length-1 && width-x > 0) {
        const left = x;
        wrap(t,width-x).forEach((part,j) => (lines[j] ??= []).push([left,part,style]));
        return;
      }
      if (s.w) {
        t = cut(t,s.w);
        lines[0].push([s.right ? x+s.w-strWidth(t) : x,t,style]);
        x += s.w;
      } else { t = cut(t,Math.max(0,width-x)); lines[0].push([x,t,style]); x += strWidth(t); }
    });
    return lines;
  }
  const put = (line,x,y,bg) => { for (const [dx,t,style] of line) screen.put(x+dx,y,t,{...style,bg}); };

  function draw(n,x,y,w,h) {
    if (w <= 0 || h <= 0) return;
    const bg = color(n.bg);
    if (n.bg !== undefined) screen.fill(x,y,w,h,' ',{bg});
    if (n.k === 'line') return screen.fill(x,y,w,1,'─',{fg:color(n.fg),bg});
    if (n.k === 'rule') return screen.fill(x,y,1,h,'│',{fg:color(n.fg),bg});
    if (n.k === 'text') {
      const list = n.spans ?? [{t:n.t,fg:n.fg,at:n.at}];
      return put(lay(list,undefined,w,false)[0],x,y,bg);
    }
    if (n.k === 'field') {
      const prompt = n.prompt ?? '', chars = [...String(lookup(n.of,read) ?? '')];
      const room = w-strWidth(prompt)-1;
      const pos = Math.max(0,Math.min(chars.length,n.cursor ? lookup(n.cursor,read) ?? chars.length : chars.length));
      let from = 0;
      while (from < pos && strWidth(chars.slice(from,pos).join('')) >= room) from++;
      const start = screen.put(x,y,prompt,{fg:color(n.fg),bg,at:BOLD});
      screen.put(start,y,cut(chars.slice(from).join(''),room),{fg:color(n.fg),bg});
      screen.showCursor(start+strWidth(chars.slice(from,pos).join('')),y);
      return;
    }
    if (n.k === 'list') {
      const rows = lookup(n.of,read);
      if (!Array.isArray(rows)) return;
      const cache = layoutCache(n.item);
      const rowLines = row => {
        if (!cache) return lay(n.item,row,w,true);
        let hit = cache.get(row);
        if (hit?.w !== w || hit.zone !== zone) cache.set(row,hit = {w,zone,lines:lay(n.item,row,w,true)});
        return hit.lines;
      };
      // Only lay out what can be seen.
      let lines = [];
      if (n.follow) for (let i = rows.length-1; i >= 0 && lines.length < h; i--) lines = [...rowLines(rows[i]),...lines];
      else for (let i = 0; i < rows.length && lines.length < h; i++) lines.push(...rowLines(rows[i]));
      lines = n.follow ? lines.slice(-h) : lines.slice(0,h);
      const top = n.follow ? y+h-lines.length : y;
      lines.forEach((line,i) => put(line,x,top+i,bg));
      return;
    }
    const across = n.k === 'row', gap = n.gap ?? 0;
    const shown = n.in.filter(c => c.wide === undefined || screen.cols >= c.wide);
    let left = (across ? w : h)-gap*Math.max(0,shown.length-1);
    for (const c of shown) left -= c.size ?? 0;
    let open = shown.filter(c => c.size === undefined).length, at = 0;
    left = Math.max(0,left);
    const end = across ? w : h;
    for (const c of shown) {
      let size = c.size;
      if (size === undefined) { size = Math.ceil(left/open--); left -= size; }
      size = Math.min(size,end-at);
      across ? draw(c,x+at,y,size,h) : draw(c,x,y+at,w,size);
      at += size+gap;
    }
  }
  screen.clear();
  screen.hideCursor();
  draw(view,0,0,screen.cols,screen.rows);
}
