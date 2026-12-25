// Flows a styled document onto an endless sheet of terminal cells.
// Blocks, inline text, floats, lists, tables, flex rows and grids. The result is
// plain data: rows of cells plus the links and fields that sit on them.
import {measure as glyphs} from '@lowtolerance/taf/term/measure';
import {BOLD,DIM,ITALIC,UNDERLINE,BLINK} from '@lowtolerance/taf/term/screen';
import {cells,length,CELL_W,CELL_H} from './style.js';
import {split} from './css.js';
import {blend,luminance,pack,readable} from './color.js';
import {textContent,walk} from './html.js';
import {fitPicture} from './picture.js';

const CLEAR = -2;
const MAX_ROWS = 12000, MAX_COLS = 600;
const BLOCK = new Set(['block','list-item','table','flex','grid','table-row','table-row-group','table-header-group','table-footer-group','table-cell','table-caption','inline-flex','inline-grid','inline-table']);
const ROWS = new Set(['table-row-group','table-header-group','table-footer-group']);
// Rows are precious. Under 12 pixels disappears and anything more is one row.
const lines = (len,basis)=>Math.max(0,Math.min(1,Math.floor((len.px+len.pct*basis*CELL_W/100+4)/CELL_H)));

class Sheet {
  constructor(width) { this.width = width; this.rows = []; this.cols = width; this.full = false; }
  row(y,x = 0) {
    if (y < 0 || y >= MAX_ROWS) { this.full = true; return; }
    while (this.rows.length <= y) this.rows.push(this.blank(this.width));
    let row = this.rows[y];
    if (x >= row.fg.length) {
      if (x >= MAX_COLS) return;
      const wide = this.blank(Math.min(MAX_COLS,Math.max(x+1,row.fg.length*2)));
      for (let i = 0; i < row.ch.length; i++) wide.ch[i] = row.ch[i];
      for (const k of ['fg','bg','at','link']) wide[k].set(row[k]);
      row = this.rows[y] = wide;
    }
    if (x >= this.cols) this.cols = x+1;
    return row;
  }
  blank(n) {
    return {ch:new Array(n).fill(' '),fg:new Int32Array(n).fill(-1),bg:new Int32Array(n).fill(CLEAR),at:new Uint8Array(n),link:new Int32Array(n)};
  }
  put(x,y,ch,w,fg,bg,at,link) {
    if (x < 0) return;
    const row = this.row(y,x+w-1);
    if (!row) return;
    row.ch[x] = ch; row.fg[x] = fg; row.at[x] = at; row.link[x] = link;
    if (bg !== CLEAR) row.bg[x] = bg;
    if (w === 2) { row.ch[x+1] = ''; row.fg[x+1] = fg; row.at[x+1] = at; row.link[x+1] = link; row.bg[x+1] = row.bg[x]; }
  }
  // Children paint first, so a background only fills what they left open.
  fill(x,y,w,h,bg) {
    for (let j = y; j < y+h; j++) {
      const row = this.row(j,Math.min(MAX_COLS-1,Math.max(0,x+w-1)));
      if (!row) return;
      for (let i = Math.max(0,x); i < x+w && i < row.bg.length; i++) if (row.bg[i] === CLEAR) row.bg[i] = bg;
    }
  }
}

class Floats {
  constructor() { this.list = []; }
  range(y,left,right) {
    for (const f of this.list) if (y >= f.y && y < f.y+f.h) {
      if (f.side === 'left') left = Math.max(left,f.x+f.w); else right = Math.min(right,f.x);
    }
    return [left,right];
  }
  next(y) {
    let out = Infinity;
    for (const f of this.list) if (y >= f.y && y < f.y+f.h) out = Math.min(out,f.y+f.h);
    return out;
  }
  bottom(side) {
    return this.list.reduce((m,f)=>side === 'both' || side === f.side || side === undefined ? Math.max(m,f.y+f.h) : m,0);
  }
}

const roman = n=>{
  let out = '';
  for (const [v,s] of [[1000,'m'],[900,'cm'],[500,'d'],[400,'cd'],[100,'c'],[90,'xc'],[50,'l'],[40,'xl'],[10,'x'],[9,'ix'],[5,'v'],[4,'iv'],[1,'i']]) while (n >= v) { out += s; n -= v; }
  return out;
};
const alpha = n=>{ let out = ''; for (; n > 0; n = Math.floor((n-1)/26)) out = String.fromCharCode(97+(n-1)%26)+out; return out; };
function marker(type,n) {
  switch (type) {
    case 'none': return '';
    case 'disc': return '•'; case 'circle': return '○'; case 'square': return '■';
    case 'decimal': return n+'.'; case 'decimal-leading-zero': return String(n).padStart(2,'0')+'.';
    case 'lower-alpha': case 'lower-latin': return alpha(n)+'.'; case 'upper-alpha': case 'upper-latin': return alpha(n).toUpperCase()+'.';
    case 'lower-roman': return n > 0 && n < 4000 ? roman(n)+'.' : n+'.'; case 'upper-roman': return n > 0 && n < 4000 ? roman(n).toUpperCase()+'.' : n+'.';
    case 'lower-greek': return n+'.';
    default: return type.trim().slice(0,4);
  }
}

/** The picture address to load, or undefined. Prefers a size that suits a terminal. */
export function imageSource(node) {
  const a = node.attrs;
  let src = a.src;
  if (!src || src.startsWith('data:image/gif') || src.startsWith('data:image/svg')) src = a['data-src'] ?? a['data-original'] ?? a['data-lazy-src'] ?? src;
  const set = a.srcset ?? a['data-srcset'];
  if (set) {
    const list = set.split(/,\s+|,(?=https?:)/).map(s=>s.trim().split(/\s+/)).filter(p=>p[0]).map(([url,d])=>({url,w:d?.endsWith('w') ? parseInt(d) : 0}));
    const sized = list.filter(c=>c.w).sort((x,y)=>x.w-y.w);
    if (sized.length) src = (sized.find(c=>c.w >= 480) ?? sized.at(-1)).url;
    else src ||= list[0]?.url;
  }
  return src || undefined;
}

/** Paint a picture's cells, then any words drawn on it as real characters. */
export function stamp(put,{x,y,cw,ch,under,link},image,blocks,shape) {
  const cell = fitPicture(image,cw,ch,under,blocks);
  for (let j = 0, k = 0; j < ch; j++) for (let i = 0; i < cw; i++, k++) put(x+i,y+j,cell.ch[k],1,cell.fg[k],cell.bg[k],0,link);
  const rgb = v=>[v>>16&255,v>>8&255,v&255];
  for (const w of image.words ?? []) {
    const glyphs = shape(w.text), long = glyphs.reduce((n,g)=>n+g.w,0), row = Math.floor(w.y/image.height*ch);
    let at = Math.round(w.x/image.width*cw)-(w.align === 'center' ? long>>1 : w.align === 'right' ? long : 0);
    if (row < 0 || row >= ch) continue;
    for (const g of glyphs) {
      if (at >= 0 && at+g.w <= cw && g.ch !== ' ') {
        const k = row*cw+at, a = rgb(cell.fg[k]), b = rgb(cell.bg[k]), ground = cell.ch[k] === ' ' ? b : a.map((v,i)=>(v+b[i])>>1);
        put(x+at,y+row,g.ch,g.w,pack(readable([...w.color,1],[...ground,1],2)),pack(ground),w.size/image.height*ch > 1.4 ? BOLD : 0,link);
      }
      at += g.w;
    }
  }
}

export function layoutPage(doc,options) {
  const {width,images = new Map(),fields = new Map(),encoding = 'utf8',blocks = 'quadrant',theme,maxRows = 40,resolve = x=>x} = options;
  const env = options.env ?? {width:width*CELL_W,height:400};
  const profile = {encoding,width:'grapheme'};
  // One caller's page must not stall the rest. What fits in the budget is shown.
  const late = performance.now()+(options.budgetMs ?? 1500);
  let ticks = 0;
  const spent = ()=>{ if (!sheet.full && (++ticks&63) === 0 && performance.now() > late) sheet.full = true; return sheet.full; };
  const sheet = new Sheet(width), canvases = [], targets = [], anchors = new Map(), marks = [];
  const sizes = new Map(), kinds = new Map(), linkIds = new Map();
  let nested = 0;

  // Boxes sometimes stand in for a node with other margins. Targets keep the original.
  function target(kind,node,extra) {
    node = node.origin ?? node;
    const key = linkIds.get(node);
    if (key) return key;
    targets.push({kind,node,rects:[],...extra});
    linkIds.set(node,targets.length);
    return targets.length;
  }
  // Things that only a script makes clickable. A listener on a large area is
  // usually there for what is inside it, so only small, plain elements count.
  function acts(node) {
    if (!options.scripted || node.tag === 'body' || node.tag === 'html' || node.tag === 'label' || node.tag === 'form' || node.tag === 'canvas') return false;
    const a = node.attrs, sure = node.acts || a.onclick !== undefined || /^(button|link|tab|menuitem|option|switch|checkbox|treeitem)$/.test(a.role ?? '') || (node.tag === 'a' && a.href === undefined);
    if (!sure && !(node.style?.pointer && !node.parent?.style?.pointer)) return false;
    if (textContent(node).length > 300) return false;
    let inner = 0;
    walk(node,n=>{ if (n !== node && ((n.tag === 'a' && n.attrs.href !== undefined) || /^(button|input|select|textarea)$/.test(n.tag ?? '') || n.acts)) inner++; });
    return !inner;
  }
  function touch(id,x,y,w,h = 1) {
    if (id) targets[id-1].rects.push({x,y,w,h});
  }
  function anchor(node,y) {
    const {id,name} = node.attrs;
    if (id && !anchors.has(id)) anchors.set(id,y);
    if (name && node.tag === 'a' && !anchors.has(name)) anchors.set(name,y);
  }

  // A stripped page keeps the shape of the document and drops its paint.
  function ink(node,s,link) {
    if (theme) return s.size >= 18 && s.bold && !link ? theme.heading : link ? theme.link : node?.tag === 'code' || node?.tag === 'pre' ? theme.code : theme.fg;
    return pack(readable(s.color,s.under ?? [255,255,255,1]));
  }
  const paper = s=>theme || !s.bg || s.bg[3] < .02 ? CLEAR : pack(s.under);
  const attrs = s=>(s.bold ? BOLD : 0)|(s.italic ? ITALIC : 0)|(s.underline ? UNDERLINE : 0)|(s.strike ? DIM : 0)|(s.blink ? BLINK : 0);

  function isBlock(node) {
    if (node.text !== undefined) return false;
    let known = kinds.get(node);
    if (known !== undefined) return known;
    const s = node.style;
    if (!s || s.hidden) known = false;
    else if (s.float && !tight) known = false; // placed by the inline pass
    else if (BLOCK.has(s.display) && node.tag !== 'img') known = true;
    else if (s.display === 'inline-block' || replaced(node)) known = false;
    else known = node.children.some(isBlock);
    kinds.set(node,known);
    return known;
  }
  const tight = width < 50;
  const replaced = node=>['img','input','button','select','textarea','video','audio','iframe','canvas','frame','embed'].includes(node.tag);
  const kids = node=>node.before || node.after ? [...(node.before ? [node.before] : []),...node.children,...(node.after ? [node.after] : [])] : node.children;

  // ---- inline content -------------------------------------------------------

  function shape(text) {
    // Drop what a terminal must never see and glyphs that only icon fonts draw.
    if (/^[\x20-\x7e]*$/.test(text)) return Array.from(text,ch=>({ch,w:1}));
    const clean = text.normalize('NFC').replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\ue000-\uf8ff]|[\u{f0000}-\u{10ffff}]/gu,'').replace(/[\u2000-\u200a\u202f\u205f]/g,' ');
    return glyphs(clean,profile).map(r=>({ch:r.display,w:r.cells,cjk:r.cells === 2 && /[\u2e80-\u9fff\uac00-\ud7a3\uf900-\ufaff\uff00-\uffef]/.test(r.display)}));
  }
  function transform(text,how) {
    return how === 'uppercase' ? text.toUpperCase() : how === 'lowercase' ? text.toLowerCase()
      : how === 'capitalize' ? text.replace(/(^|\s)(\p{L})/gu,(_,a,b)=>a+b.toUpperCase()) : text;
  }

  // Flatten inline nodes into words, spaces, breaks and boxes.
  function collect(nodes,link,out,bg = CLEAR,parent) {
    for (const node of nodes) {
      if (node.text !== undefined) {
        const s = node.parent.style ?? parent?.style;
        if (s && s.visible && !s.hiddenText && s.size >= 2) words(node,s,link,bg,out);
        continue;
      }
      const s = node.style;
      if (!s || s.hidden) continue;
      if (node.attrs.id || (node.tag === 'a' && node.attrs.name)) out.push({type:'anchor',node});
      if (node.tag === 'br') { out.push({type:'break'}); continue; }
      if (node.tag === 'wbr') { out.push({type:'chance'}); continue; }
      if (node.tag === 'blink') s.blink = true;
      let here = link;
      if (node.tag === 'a' && node.attrs.href !== undefined) here = target('link',node,{href:node.attrs.href});
      else if (!link && node.tag !== 'summary' && !/^(button|input|select|textarea)$/.test(node.tag) && acts(node)) here = target('act',node);
      if (s.float && !tight) { out.push({type:'float',node,link:here}); continue; }
      const box = atom(node,here,out);
      if (box) { if (box !== true) out.push(box); continue; }
      const paint = paper(s) === CLEAR ? bg : paper(s);
      const pad = (len,color)=>{
        const n = len === 'auto' ? 0 : Math.min(8,Math.max(0,Math.round((len.px-.5)/CELL_W)));
        if (n) out.push({type:'pad',w:n,bg:color});
      };
      pad(s.margin[3],bg); pad(s.padding[3],paint);
      collect(kids(node),here,out,paint,node);
      pad(s.padding[1],paint); pad(s.margin[1],bg);
    }
    return out;
  }
  function words(node,s,link,bg,out) {
    const mode = s.ws, keep = mode.startsWith('pre') || mode === 'break-spaces', wrap = !(mode === 'nowrap' || mode === 'pre');
    const base = {fg:ink(node.parent,s,link),bg,at:attrs(s),link,wrap};
    const text = transform(node.text,s.transform);
    const re = keep ? /\n|[ \t]+|[^ \t\n]+/g : /[ \t\n\f]+|[^ \t\n\f]+/g;
    for (const [piece] of text.matchAll(re)) {
      if (keep && piece === '\n') {
        if (mode === 'pre-line' || keep) out.push({type:'break',soft:true});
      } else if (/^[ \t\n\f]/.test(piece)) {
        if (keep && mode !== 'pre-line') out.push({type:'space',text:piece,keep:true,...base});
        else out.push({type:'space',w:1,...base});
      } else {
        const g = shape(piece);
        if (!g.length) continue;
        let w = 0;
        for (const {w:n} of g) w += n;
        out.push({type:'word',g,w,...base,breakAll:s.breakAll});
      }
    }
  }

  function atom(node,link,out) {
    const s = node.style, {tag,attrs:a} = node;
    if (!s.visible && tag !== 'span') return undefined;
    switch (tag) {
      case 'img': return picture(node,link);
      case 'input': case 'select': case 'textarea': case 'button': return control(node,out);
      case 'iframe': case 'frame': case 'video': case 'audio': case 'embed': {
        const src = a.src ?? node.children.find(n=>n.tag === 'source')?.attrs.src;
        if (!src || src === 'about:blank' || (s.height && !s.height.pct && s.height.px <= 2)) return true;
        const name = {video:'► Video',audio:'♪ Audio',embed:'▣ Embed'}[tag] ?? '▣ Frame';
        const id = target('link',node,{href:src});
        words({text:'['+name+(a.title || a.name ? ': '+(a.title || a.name) : '')+']',parent:node},s,id,CLEAR,out);
        return true;
      }
      case 'canvas': return options.canvases?.get(node.id) ? picture(node,link || target('canvas',node),options.canvases.get(node.id)) : true;
    }
    if (s.display === 'inline-block' || s.display.startsWith('inline-')) {
      const sized = s.width && s.width !== 'fit';
      if (!sized && !node.children.some(isBlock)) return;
      return {type:'atom',link,node,size:w=>Math.max(1,Math.min(w,outer(node,w))),min:()=>Math.min(size(node).min,width),max:()=>size(node).max,
        draw(x,y,w) { const cur = {y,margin:0}; box(node,x,w,cur,new Floats(),link,true); return cur.y-y; }};
    }
  }

  function picture(node,link,drawn) {
    const {attrs:a,style:s} = node, src = drawn ? undefined : imageSource(node), image = drawn ?? (src && images.get(resolve(src)));
    const alt = (a.alt ?? a.title ?? '').replace(/\s+/g,' ').trim();
    let w = s.width && s.width !== 'fit' ? s.width : undefined, h = s.height && s.height !== 'fit' && !s.height.pct ? s.height : undefined;
    const known = image?.width ? image : a.width && a.height && +a.width && +a.height ? {width:+a.width,height:+a.height} : undefined;
    const ratio = known ? known.height/known.width : w && h && !w.pct && w.px ? h.px/w.px : undefined;
    const label = text=>{ const out = []; words({text,parent:node},{...s,ws:'normal',underline:!!link},link,CLEAR,out); return out; };
    if (w && !w.pct && w.px <= 2 || h && h.px <= 2) return true;
    const natural = w && !w.pct ? w.px : h && ratio ? h.px/ratio : known?.width;
    if (!image || image.error || !image.width || (!drawn && natural !== undefined && natural < 21)) {
      if (image?.pending && ratio && natural >= 64) {
        // Hold the space so text does not jump when the picture arrives.
      } else {
        const text = alt ? '['+alt.slice(0,80)+']' : a.alt === undefined && !(natural < 21) && src ? '[image]' : '';
        return text ? {type:'group',items:label(text)} : true;
      }
    }
    const measureTo = avail=>{
      let cw = w ? cells(w,avail) : h && ratio ? Math.round(h.px/ratio/CELL_W) : Math.round((known?.width ?? 64)/CELL_W);
      if (s.maxWidth && s.maxWidth !== 'fit') cw = Math.min(cw,Math.max(1,cells(s.maxWidth,avail)));
      cw = Math.max(2,Math.min(cw,avail));
      const wanted = h && w && !w.pct && cw === cells(w,avail) ? h.px/CELL_H : cw*CELL_W*(ratio ?? 1)/CELL_H;
      let ch = Math.max(1,Math.round(wanted));
      if (ch > maxRows) { cw = Math.max(2,Math.round(cw*maxRows/ch)); ch = maxRows; }
      return [cw,ch];
    };
    return {type:'atom',link,node,size:avail=>measureTo(avail)[0],min:()=>Math.min(8,measureTo(width)[0]),max:()=>measureTo(width)[0],
      draw(x,y,avail) {
        const [cw,ch] = measureTo(avail), under = theme ? undefined : s.under ?? [255,255,255,1];
        if (image.pending) {
          for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) sheet.put(x+i,y+j,'░',1,theme ? theme.dim : pack(readable([170,170,170,1],under,1.4)),CLEAR,0,link);
          if (alt && cw > 6) text(x+1,y+(ch>>1),alt.slice(0,cw-2),ink(node,s,link),link);
        } else {
          const spot = {id:node.id,x,y,cw,ch,under:under ?? theme.paper,link,width:image.width,height:image.height};
          if (drawn) canvases.push(spot);
          stamp((...v)=>sheet.put(...v),spot,image,blocks,shape);
        }
        touch(link,x,y,cw,ch);
        return ch;
      }};
  }
  function text(x,y,value,fg,link = 0,bg = CLEAR,at = 0,max = Infinity) {
    let n = 0;
    for (const {ch,w} of shape(value)) {
      if (n+w > max) break;
      sheet.put(x+n,y,ch,w,fg,bg,at,link);
      n += w;
    }
    return n;
  }

  // ---- form controls --------------------------------------------------------

  function control(node,out) {
    const {tag,attrs:a,style:s} = node;
    const type = tag === 'input' ? (a.type ?? 'text').toLowerCase() : tag;
    if (type === 'hidden') return true;
    const under = theme ? theme.paper : s.under ?? [255,255,255,1], light = luminance(under) > .4;
    const well = pack(light ? [222,226,235] : [48,53,66]), key = pack(light ? [196,202,216] : [78,86,106]), fg = pack(light ? [16,18,24] : [236,240,248]), faint = pack(light ? [104,110,124] : [148,156,172]);
    const state = fields.get(node) ?? {}, off = a.disabled !== undefined;
    const label = {submit:'Submit',reset:'Reset',image:a.alt || 'Submit',file:'Choose file'}[type] ?? '';
    const simple = (str,bg,style = 0,color = fg)=>{
      const id = off ? 0 : target('field',node,{type});
      const w = shape(str).reduce((n,g)=>n+g.w,0);
      return {type:'atom',link:id,node,size:()=>w,min:()=>w,max:()=>w,draw(x,y) { text(x,y,str,off ? faint : color,id,bg,style); touch(id,x,y,w); return 1; }};
    };
    if (type === 'checkbox' || type === 'radio') {
      const on = state.checked ?? a.checked !== undefined;
      return simple(type === 'radio' ? (on ? '(•)' : '( )') : on ? '[x]' : '[ ]',CLEAR,BOLD);
    }
    if (tag === 'button' || label || type === 'button') {
      const name = (tag === 'button' ? [node.before,...node.children,node.after].filter(Boolean).map(textContent).join('') || a['aria-label'] || a.title || a.value : a.value ?? label) ?? '';
      const clean = name.replace(/\s+/g,' ').trim().slice(0,60);
      if (!clean) return true;
      const own = !theme && s.bg && s.bg[3] > .5 && !off;
      return own ? simple('  '+clean+'  ',pack(s.under),BOLD,ink(node,s)) : simple('[ '+clean+' ]',key);
    }
    if (tag === 'select') {
      const list = selectOptions(node), at = state.value ?? list.findIndex(o=>o.node.attrs.selected !== undefined);
      const longest = Math.min(40,Math.max(4,...list.map(o=>o.label.length)));
      return simple(' '+(list[Math.max(0,at)]?.label ?? '').slice(0,longest).padEnd(longest)+' ▼ ',well);
    }
    const tall = tag === 'textarea' ? Math.max(2,Math.min(20,parseInt(a.rows) || 3)) : 1;
    const want = avail=>Math.max(4,Math.min(avail,s.width && s.width !== 'fit' ? cells(s.width,avail) : Math.min(200,parseInt(tag === 'textarea' ? a.cols : a.size) || (tag === 'textarea' ? 40 : 22))));
    const id = off ? 0 : target('field',node,{type});
    return {type:'atom',link:id,node,size:want,min:()=>Math.min(12,want(width)),max:()=>want(width),draw(x,y,avail) {
      const w = want(avail), value = state.value ?? (tag === 'textarea' ? textContent(node) : a.value ?? '');
      for (let j = 0; j < tall; j++) for (let i = 0; i < w; i++) sheet.put(x+i,y+j,' ',1,fg,well,0,id);
      const shown = type === 'password' ? '•'.repeat(value.length) : value;
      if (shown) shown.split('\n').slice(0,tall).forEach((l,j)=>text(x+1,y+j,l,fg,id,well,0,w-2));
      else if (a.placeholder) text(x+1,y,a.placeholder,faint,id,well,0,w-2);
      touch(id,x,y,w,tall);
      return tall;
    }};
  }

  // ---- line breaking --------------------------------------------------------

  function expand(items) {
    return items.some(i=>i.type === 'group') ? items.flatMap(i=>i.type === 'group' ? i.items : [i]) : items;
  }
  function inline(nodes,x,w,cur,floats,link,parent,first = 0) {
    const s = parent.style;
    const items = expand(collect(nodes,link,[],CLEAR,parent));
    if (!items.some(i=>i.type !== 'space' || i.keep)) return;
    const align = s.align === '-center' ? 'center' : s.align;
    let line = [], used = 0, group = [], groupW = 0, any = false, waiting = [];
    let [left,right] = [x,x+w];

    function begin() {
      [left,right] = floats.range(cur.y,x,x+w);
      left += first;
      first = 0;
    }
    const start = ()=>{ if (!any) { commit(cur); any = true; begin(); } };
    function flush(force) {
      while (line.length && line.at(-1).type === 'space' && !line.at(-1).keep) used -= line.pop().w;
      if (line.length || force) {
        const free = right-left-used;
        let at = left+(align === 'center' ? Math.max(0,free>>1) : align === 'end' ? Math.max(0,free) : 0), tall = 1;
        const spots = [];
        for (const item of line) {
          if (item.type === 'atom') tall = Math.max(tall,item.draw(at,cur.y,item.w));
          else if (item.type === 'anchor') anchor(item.node,cur.y);
          else spots.push([item,at]);
          at += item.w ?? 0;
        }
        const y = cur.y+tall-1;
        let run;
        for (const [item,col] of spots) {
          let c = col;
          if (item.type === 'pad') { if (item.bg !== CLEAR) for (let i = 0; i < item.w; i++) sheet.put(c+i,y,' ',1,-1,item.bg,0,0); continue; }
          if (item.type === 'space') { for (let i = 0; i < item.w; i++) sheet.put(c+i,y,' ',1,item.fg,item.bg,item.at,item.link); }
          else for (const g of item.g) { sheet.put(c,y,g.ch,g.w,item.fg,item.bg,item.at,item.link); c += g.w; }
          if (item.link) {
            if (run && run.link === item.link && run.x+run.w === col) run.w += item.w;
            else { if (run) touch(run.link,run.x,y,run.w); run = {link:item.link,x:col,w:item.w}; }
          } else if (run) { touch(run.link,run.x,y,run.w); run = undefined; }
        }
        if (run) touch(run.link,run.x,y,run.w);
        cur.y += tall;
        if (cur.y >= MAX_ROWS) sheet.full = true;
      }
      line = []; used = 0;
      for (const f of waiting.splice(0)) place(f);
      begin();
    }
    function settle() {
      if (!group.length) return;
      start();
      if (used && left+used+groupW > right && group.some(i=>i.wrap !== false)) flush();
      // Nothing on this line and still no room: step below the floats.
      while (!used && groupW > right-left && right-left < w) {
        const next = floats.next(cur.y);
        if (next === Infinity || (right-left >= 16 && groupW > w)) break;
        cur.y = next;
        begin();
      }
      for (const item of group) {
        if (item.type === 'word' && item.wrap !== false && left+used+item.w > right) { chop(item); continue; }
        line.push(item);
        used += item.w ?? 0;
      }
      group = []; groupW = 0;
    }
    function chop(item) {
      let part = [], n = 0;
      const push = ()=>{ if (part.length) { line.push({...item,g:part,w:n}); used += n; part = []; n = 0; } };
      for (const g of item.g) {
        if (left+used+n+g.w > right && used+n > 0) { push(); flush(); }
        part.push(g);
        n += g.w;
      }
      push();
    }
    function place(item) {
      const node = item.node, fs = node.style;
      let fw = Math.max(1,Math.min(w,outer(node,w)));
      if (fw > w*.62 && w-fw < 18) fw = w;
      let y = cur.y;
      if (fs.clear) y = Math.max(y,floats.bottom(fs.clear));
      for (;;) {
        const [l,r] = floats.range(y,x,x+w);
        if (r-l >= fw || (l === x && r === x+w)) {
          const fx = fs.float === 'left' ? l : r-fw, own = {y,margin:0};
          const inner = replaced(node) ? atom(node,item.link,[]) : undefined;
          if (inner?.draw) own.y += inner.draw(fx,y,inner.size(fw)); else if (!inner) box(node,fx,fw,own,new Floats(),item.link,true);
          const gap = fw < w ? 1 : 0;
          if (own.y > y) floats.list.push({side:fs.float,x:fs.float === 'left' ? fx : fx-gap,w:fw+gap,y,h:own.y-y});
          break;
        }
        const next = floats.next(y);
        if (next === Infinity) break;
        y = next;
      }
    }

    for (const item of items) {
      if (spent()) return;
      switch (item.type) {
        case 'break':
          settle(); start();
          flush(true);
          break;
        case 'chance': settle(); break;
        case 'float':
          settle();
          if (used) waiting.push(item);
          else { if (!any) { commit(cur); } place(item); begin(); any ||= false; }
          break;
        case 'space':
          if (item.keep) {
            let n = 0;
            for (const c of item.text) n += c === '\t' ? 8-(used+groupW+n)%8 : 1;
            item.w = n;
            if (item.wrap) { settle(); start(); if (left+used+n <= right) { line.push(item); used += n; } } else { group.push(item); groupW += n; }
          } else if (item.wrap === false) {
            const last = group.at(-1) ?? line.at(-1);
            if (last && last.type !== 'space' && last.type !== 'anchor') { group.push(item); groupW += 1; }
          } else {
            settle();
            const last = line.findLast(i=>i.type !== 'anchor');
            if (last && last.type !== 'space' && left+used < right) { line.push(item); used++; }
          }
          break;
        case 'word': {
          if (item.wrap !== false && (item.breakAll || item.g.some(g=>g.cjk))) {
            settle();
            for (const g of item.g) { group.push({...item,g:[g],w:g.w}); groupW = g.w; settle(); }
            break;
          }
          group.push(item);
          groupW += item.w;
          break;
        }
        case 'atom': {
          settle(); start();
          item.w = item.size(right-left);
          if (used && item.w > right-left-used) { flush(); item.w = item.size(right-left); }
          group.push(item);
          groupW += item.w;
          settle();
          break;
        }
        case 'pad': case 'anchor':
          group.push(item);
          groupW += item.w ?? 0;
          if (item.type === 'anchor' && !any && !item.done) anchor(item.node,cur.y+cur.margin);
      }
    }
    // A break at the very end of a block adds no empty line.
    settle();
    if (line.length) flush();
    else for (const f of waiting) place(f);
  }

  // ---- intrinsic sizes ------------------------------------------------------

  function inlineSize(nodes,parent) {
    let min = 0, max = 0, lineW = 0, group = 0, pending = 0;
    const before = targets.length;
    for (const item of expand(collect(nodes,0,[],CLEAR,parent))) {
      if (item.type === 'break') { max = Math.max(max,lineW); lineW = group = pending = 0; }
      else if (item.type === 'space') {
        const n = item.keep ? item.text.length : 1;
        if (item.wrap === false) { if (lineW) { pending = n; group += n; } } else { group = 0; pending = lineW || item.keep ? n : 0; }
        if (item.keep) { lineW += n; pending = 0; }
      } else if (item.type === 'float') { const f = size(item.node); max = Math.max(max,lineW+f.max); lineW += f.max+1; min = Math.max(min,Math.min(f.min,width)); }
      else {
        const w = item.type === 'atom' ? item.max() : item.w ?? 0;
        lineW += pending+w; pending = 0;
        if (item.type === 'atom') { min = Math.max(min,item.min()); group = 0; }
        else { group += w; min = Math.max(min,item.wrap === false ? group : item.g?.some(g=>g.cjk) ? 2 : Math.min(group,24)); }
      }
    }
    void before;
    return {min,max:Math.max(max,lineW)};
  }
  function edges(s,basis) {
    const side = i=>(s.padding[i].px || s.padding[i].pct ? Math.max(0,Math.round((s.padding[i].px-.5)/CELL_W+s.padding[i].pct*basis/100)) : 0)+(rule(s,i) ? 1 : 0);
    return [side(3),side(1)];
  }
  // Boxes cost rows and columns, so only borders that carry meaning are drawn.
  function rule(s,i) {
    const b = s.border[i];
    if (theme && i !== 3) return false;
    if (!b || !b.style || b.style === 'none' || b.width < 1 || (b.color && b.color[3] < .1)) return false;
    if (s.display === 'table-cell') return false;
    if (i === 3 || i === 1) return s.border[i].width >= 2 || boxed(s);
    return true;
  }
  const boxed = s=>[0,1,2,3].every(i=>s.border[i] && s.border[i].style && s.border[i].style !== 'none' && s.border[i].width >= 1);

  function size(node) {
    const known = sizes.get(node);
    if (known) return known;
    let out = {min:0,max:0};
    sizes.set(node,out);
    if (spent()) return out;
    const s = node.style;
    if (!s || s.hidden) return out;
    if (node.tag === 'img' || replaced(node)) {
      const a = atom(node,0,[]);
      out = a?.max ? {min:a.min(),max:a.max()} : a?.items ? inlineSize([node],node) : out;
    } else {
      const [l,r] = edges(s,width);
      if (s.display === 'table' || s.display === 'inline-table') {
        const t = table(node);
        out = {min:sum(t.min)+t.gap*Math.max(0,t.cols-1)+t.frame*2,max:sum(t.max)+t.gap*Math.max(0,t.cols-1)+t.frame*2};
      } else {
        const flex = s.display.endsWith('flex') && !(s.flexDir ?? 'row').startsWith('column');
        const list = flex ? children(node) : undefined;
        if (flex) {
          const gap = Math.max(s.colGap ? cells(s.colGap,width) : 0,list.length > 1 && list.every(n=>!n.style?.bg) ? 1 : 0);
          for (const item of list) {
            const z = itemSize(item);
            out = {min:s.flexWrap ? Math.max(out.min,z.min) : out.min+z.min+gap,max:out.max+z.max+gap};
          }
          if (out.max) out.max -= gap;
        } else {
          let run = [];
          const close = ()=>{ if (run.length) { const z = inlineSize(run,node); out = {min:Math.max(out.min,z.min),max:Math.max(out.max,z.max)}; run = []; } };
          for (const kid of kids(node)) {
            if (isBlock(kid)) { close(); const z = itemSize(kid); out = {min:Math.max(out.min,z.min),max:Math.max(out.max,z.max)}; }
            else run.push(kid);
          }
          close();
        }
      }
      out = {min:out.min+l+r,max:out.max+l+r};
      const fixed = s.width && s.width !== 'fit' && !s.width.pct ? Math.max(1,cells(s.width,0)) : undefined;
      if (fixed && s.display !== 'table') out = {min:Math.min(Math.max(out.min,Math.min(fixed,width)),width),max:Math.max(fixed,Math.min(out.min,width))};
      if (s.maxWidth && s.maxWidth !== 'fit' && !s.maxWidth.pct) out.max = Math.min(out.max,Math.max(out.min,cells(s.maxWidth,0)));
      if (s.minWidth && s.minWidth !== 'fit' && !s.minWidth.pct) out.max = Math.max(out.max,Math.min(width,cells(s.minWidth,0)));
    }
    sizes.set(node,out);
    return out;
  }
  const sum = list=>list.reduce((a,b)=>a+b,0);
  const side = m=>m === 'auto' ? 0 : Math.round(m.px/CELL_W);
  function itemSize(node) {
    if (node.nodes) return inlineSize(node.nodes,node.parent);
    const z = size(node), m = node.style ? Math.max(0,side(node.style.margin[1]))+Math.max(0,side(node.style.margin[3])) : 0;
    return {min:z.min+m,max:z.max+m};
  }
  // Shrink to fit, for floats and inline blocks.
  function outer(node,avail) {
    const s = node.style;
    if (s.width && s.width !== 'fit') return Math.max(1,cells(s.width,avail)+Math.max(0,side(s.margin[1]))+Math.max(0,side(s.margin[3])));
    const z = itemSize(node);
    return Math.max(Math.min(z.min,avail),Math.min(z.max,avail));
  }

  // ---- blocks ---------------------------------------------------------------

  function commit(cur) {
    cur.y += cur.margin;
    cur.margin = 0;
  }
  function flow(node,x,w,cur,floats,link) {
    let run = [];
    const close = ()=>{ if (run.length) { inline(run,x,w,cur,floats,link,node); run = []; } };
    const shut = node.tag === 'details' && node.attrs.open === undefined;
    let number = parseInt(node.attrs.start) || 1;
    if (node.attrs.reversed !== undefined && !node.attrs.start) number = node.children.filter(n=>n.tag === 'li').length;
    for (const kid of kids(node)) {
      if (sheet.full) return;
      if (shut && kid.tag !== 'summary') continue;
      // A box and its label belong on one line, however the page positions them.
      const tick = kid.tag === 'label' && run.some(n=>n.tag) && run.every(n=>n.text !== undefined ? !/\S/.test(n.text) : n.style?.checkable && n.style.hidden === false);
      if (tick && !kid.children.some(isBlock)) { run.push({text:' ',parent:node},kid); close(); continue; }
      if (!isBlock(kid)) { run.push(kid); continue; }
      close();
      if (kid.style.clear) {
        const below = floats.bottom(kid.style.clear);
        if (below > cur.y+cur.margin) { cur.y = below; cur.margin = 0; }
      }
      if (kid.style.display === 'list-item') {
        if (kid.tag === 'li' && kid.attrs.value) number = parseInt(kid.attrs.value) || number;
        box(kid,x,w,cur,floats,link,false,number);
        number += node.attrs.reversed !== undefined ? -1 : 1;
      } else box(kid,x,w,cur,floats,link);
    }
    close();
  }

  function box(node,x,w,cur,floats,link,shrunk = false,number) {
    const s = node.style, {tag} = node;
    if (s.hidden || spent()) return;
    if (tag === 'a' && node.attrs.href !== undefined) link = target('link',node,{href:node.attrs.href});
    else if (!link && acts(node)) link = target('act',node);
    if (tag === 'summary') link = target('summary',node);
    const inlineish = !BLOCK.has(s.display) && s.display !== 'inline-block';
    const m = inlineish ? [0,0,0,0] : [lines(s.margin[0] === 'auto' ? {px:0,pct:0} : s.margin[0],w),0,lines(s.margin[2] === 'auto' ? {px:0,pct:0} : s.margin[2],w),0];
    let left = inlineish || s.margin[3] === 'auto' ? 0 : Math.max(-x,cells(s.margin[3],w)), right = inlineish || s.margin[1] === 'auto' ? 0 : Math.max(0,cells(s.margin[1],w));
    // Narrow screens cannot afford wide gutters.
    if (left+right > w*.4) { left = Math.min(left,Math.floor(w*.08)); right = Math.min(right,Math.floor(w*.08)); }
    let bw = Math.max(1,w-left-right);
    const isTable = s.display === 'table' || s.display === 'inline-table';
    if (!inlineish && !shrunk && !isTable) {
      const [pl,pr] = edges(s,w), room = bw;
      if (s.width && s.width !== 'fit') { const n = cells(s.width,w)+(s.width.pct ? 0 : 0); if (n > 0) bw = Math.min(room,Math.max(n,Math.min(room,s.width.pct ? 1 : size(node).min))); }
      else if (s.width === 'fit') bw = Math.min(room,Math.max(1,size(node).max));
      if (s.maxWidth && s.maxWidth !== 'fit') bw = Math.min(bw,Math.max(8,cells(s.maxWidth,w)+(s.maxWidth.pct ? 0 : pl+pr)));
      if (bw < room) {
        const free = room-bw, centered = node.parent?.style?.align === '-center';
        if (s.margin[3] === 'auto') left += s.margin[1] === 'auto' ? free>>1 : free;
        else if (centered) left += free>>1;
      }
    }
    cur.margin = Math.max(cur.margin,m[0]);
    anchor(node,cur.y+cur.margin);
    if (tag === 'hr') {
      commit(cur);
      const color = theme ? theme.dim : pack(readable(s.color,s.under ?? [255,255,255,1],1.6));
      for (let i = 0; i < bw; i++) sheet.put(x+left+i,cur.y,'─',1,color,CLEAR,0,0);
      cur.y++;
      cur.margin = m[2];
      return;
    }
    x += left;
    if (isTable) {
      drawTable(node,x,bw,cur,link,s);
      cur.margin = Math.max(cur.margin,m[2]);
      return;
    }
    // A block that starts a new context sits beside floats, not under them.
    const apart = /flex|grid/.test(s.display) || /hidden|auto|scroll/.test(s.overflow ?? '');
    if (apart && floats.list.length) {
      const [l,r] = floats.range(cur.y+cur.margin,x,x+bw);
      if (r-l < bw && r-l >= Math.min(24,size(node).min+1)) { x = l; bw = r-l; }
      else if (r-l < bw) { cur.y = Math.max(cur.y+cur.margin,floats.bottom('both')); cur.margin = 0; }
    }
    const bg = paper(s), frame = [0,1,2,3].map(i=>rule(s,i)), pt = theme ? 0 : lines(s.padding[0],w), pb = theme ? 0 : lines(s.padding[2],w);
    const [pl,pr] = theme && s.display !== 'block' && s.display !== 'list-item' ? [0,0] : edges(s,w);
    if (bg !== CLEAR || frame[0] || pt || number !== undefined) commit(cur);
    const y0 = cur.y, m0 = cur.margin;
    if (frame[0]) cur.y++;
    cur.y += pt;
    marks.push({y:cur.y+cur.margin,node:node.origin ?? node});
    let ix = x+pl, iw = Math.max(1,bw-pl-pr);

    let sign = '';
    if (number !== undefined && s.list !== 'none') {
      sign = marker(s.list,number);
      if (encoding === 'cp437') sign = sign.replace('•','∙').replace('○','o');
      if (sign && ix < sign.length+1) { iw -= sign.length+1-ix; ix = sign.length+1; }
    }
    const top = cur.y;
    if (tag === 'summary') {
      const open = node.parent?.attrs.open !== undefined;
      commit(cur);
      text(ix,cur.y,open ? '▼' : '►',ink(node,s,link),link);
      touch(link,ix,cur.y,1);
      ix += 2; iw = Math.max(1,iw-2);
    }
    const inside = apart || shrunk ? new Floats() : floats;
    if (s.display.endsWith('flex') && !(s.flexDir ?? 'row').startsWith('column')) row(node,ix,iw,cur,link,s);
    else if (s.display.endsWith('grid') && (s.columns || s.areas)) grid(node,ix,iw,cur,link,s);
    else if (s.display === 'table-row' || ROWS.has(s.display)) flow(node,ix,iw,cur,inside,link);
    else flow(node,ix,iw,cur,inside,link);
    if (inside !== floats) { const b = inside.bottom('both'); if (b > cur.y) { cur.y = b; cur.margin = 0; } }
    if (sign && cur.y > top) text(ix-sign.length-1,top,sign,theme ? theme.dim : pack(readable(s.color,s.under ?? [255,255,255,1])));

    if (s.size >= 28 && s.bold && !nested && /^h[1-3]$/.test(tag) && cur.y > y0+m0 && !frame[2] && bw >= 20) {
      const tail = sheet.rows[cur.y-1];
      let from = ix, to = ix+iw;
      while (from < to && tail.ch[from] === ' ') from++;
      while (to > from && tail.ch[to-1] === ' ') to--;
      if (to-from > 2) { for (let i = from; i < to; i++) sheet.put(i,cur.y,'═',1,theme ? theme.dim : tail.fg[from],CLEAR,0,0); cur.y++; }
    }
    if (bg !== CLEAR || frame[2] || pb || boxed(s)) {
      if (pb || frame[2]) { cur.margin = 0; }
      cur.y += pb;
    }
    if (s.minHeight && s.minHeight !== 'fit' && !s.minHeight.pct && bg !== CLEAR && !theme) cur.y = Math.max(cur.y,y0+Math.min(12,Math.floor(s.minHeight.px/CELL_H)));
    if (frame[2]) cur.y++;
    if (frame.some(Boolean) && cur.y > y0) border(s,frame,x,y0+(frame[0] ? 0 : m0),bw,cur.y);
    if (bg !== CLEAR && cur.y > y0) sheet.fill(x,y0,bw,cur.y-y0,bg);
    cur.margin = Math.max(cur.margin,m[2]);
  }

  function border(s,frame,x,y,w,bottom) {
    const color = i=>theme ? theme.dim : pack(blend(s.border[i].color ?? s.color,s.under ?? [255,255,255,1]));
    const all = frame.every(Boolean), h = bottom-y, heavy = (s.border[3]?.width ?? 0) >= 3 && !all;
    if (frame[0]) for (let i = 0; i < w; i++) sheet.put(x+i,y,all && i === 0 ? '┌' : all && i === w-1 ? '┐' : '─',1,color(0),CLEAR,0,0);
    if (frame[2]) for (let i = 0; i < w; i++) sheet.put(x+i,bottom-1,all && i === 0 ? '└' : all && i === w-1 ? '┘' : '─',1,color(2),CLEAR,0,0);
    for (let j = all ? 1 : 0; j < h-(all ? 1 : 0); j++) {
      if (frame[3]) sheet.put(x,y+j,heavy ? '▌' : '│',1,color(3),CLEAR,0,0);
      if (frame[1]) sheet.put(x+w-1,y+j,(s.border[1].width >= 3 && !all) ? '▐' : '│',1,color(1),CLEAR,0,0);
    }
  }

  // Runs of loose text inside a flex or grid container act as one item.
  function children(node) {
    const out = [];
    let run;
    for (const kid of kids(node)) {
      if (kid.text !== undefined) {
        if (!/\S/.test(kid.text)) continue;
        if (run) run.nodes.push(kid); else out.push(run = {nodes:[kid],parent:node});
      } else if (!kid.style?.hidden) { run = undefined; out.push(kid); }
    }
    return out.some(k=>k.style?.order) ? out.map((k,i)=>[k,i]).sort((a,b)=>(a[0].style?.order ?? 0)-(b[0].style?.order ?? 0) || a[1]-b[1]).map(p=>p[0]) : out;
  }
  function item(node,x,w,y,link) {
    const cur = {y,margin:0}, floats = new Floats();
    if (node.nodes) inline(node.nodes,x,w,cur,floats,link,node.parent);
    else if (replaced(node) || (node.style.display === 'inline' && !isBlock(node))) inline([node],x,w,cur,floats,link,node.parent);
    else box({__proto__:node,origin:node,style:{...node.style,margin:[node.style.margin[0],node.style.margin[1] === 'auto' ? {px:0,pct:0} : node.style.margin[1],node.style.margin[2],node.style.margin[3] === 'auto' ? {px:0,pct:0} : node.style.margin[3]],width:undefined,float:undefined}},x,w,cur,floats,link);
    return Math.max(cur.y,floats.bottom('both'));
  }

  function row(node,x,w,cur,link,s) {
    const list = children(node);
    if (!list.length) return;
    if ((s.flexDir ?? '').endsWith('reverse')) list.reverse();
    commit(cur);
    nested++;
    const gap = Math.max(s.colGap ? cells(s.colGap,w) : 0,0), rowGap = s.rowGap ? lines(s.rowGap,w) : 0;
    const want = list.map(n=>{
      const z = itemSize(n), st = n.style ?? {};
      const given = st.basis ?? (st.width && st.width !== 'fit' ? st.width : undefined);
      // Round shares down, so three thirds still fit in one row.
      const basis = given ? Math.max(given.pct && !given.px ? Math.floor(given.pct*w/100) : cells(given,w),Math.min(z.min,w)) : z.max;
      return {n,min:Math.min(z.min,w),basis:Math.min(w,Math.max(1,basis)),max:z.max,grow:st.grow ?? 0,auto:st.margin?.[3] === 'auto'};
    }).filter(i=>i.max > 0 || i.grow);
    // Items that would touch need one cell between them to stay readable.
    const between = Math.max(gap,want.length > 1 && want.every(i=>!i.n.style?.bg) && want.some(i=>i.max > 1) ? 1 : 0);
    const need = (list,key)=>sum(list.map(i=>i[key]))+between*(list.length-1);
    let groups = [want];
    if (need(want,'basis') > w) {
      const squeezed = i=>i.max > 40 && i.min+(i.basis-i.min)*(w-need(want,'min'))/Math.max(1,need(want,'basis')-need(want,'min')) < 18;
      if (s.flexWrap || need(want,'min') > w || want.some(squeezed)) {
        groups = [];
        let line = [], used = 0;
        for (const i of want) {
          if (line.length && used+between+i.basis > w) { groups.push(line); line = []; used = 0; }
          used += (line.length ? between : 0)+i.basis;
          line.push(i);
        }
        if (line.length) groups.push(line);
      }
    }
    for (const [g,group] of groups.entries()) {
      if (g) cur.y += rowGap;
      const total = need(group,'basis'), grow = sum(group.map(i=>i.grow));
      let free = w-total;
      if (free < 0) {
        const slack = Math.max(1,total-need(group,'min'));
        for (const i of group) i.w = Math.max(1,Math.floor(i.basis+(i.basis-i.min)*free/slack));
        free = 0;
      } else for (const i of group) i.w = i.basis+(grow ? Math.floor(free*i.grow/grow) : 0);
      if (grow) free = 0;
      let at = x, step = between;
      const pushed = group.findIndex((i,n)=>i.auto && (n || group.length === 1));
      if (pushed < 0 && free) {
        const n = group.length, j = s.justify ?? '';
        if (/center/.test(j)) at += free>>1;
        else if (/end|right/.test(j)) at += free;
        else if (/between/.test(j) && n > 1) step += free/(n-1);
        else if (/around|evenly/.test(j)) { step += free/(n+1); at += free/(n+1); }
      }
      let bottom = cur.y;
      group.forEach((i,n)=>{
        if (n === pushed) at += free;
        i.x = Math.round(at);
        bottom = Math.max(bottom,item(i.n,i.x,i.w,cur.y,link));
        at += i.w+step;
      });
      for (const i of group) stretch(i.n,i.x,i.w,cur.y,bottom);
      cur.y = bottom;
    }
    nested--;
  }
  // Neighbors in a row share its height, so their backgrounds do too.
  function stretch(node,x,w,y,bottom) {
    if (node.style?.bg && !theme && paper(node.style) !== CLEAR) sheet.fill(x,y,w,bottom-y,paper(node.style));
  }

  // ---- grids and tables -----------------------------------------------------

  function tracks(value,w,gap) {
    const list = [];
    const read = text=>{
      const t = text.trim();
      if (!t || t[0] === '[') return;
      const mm = /^minmax\((.*)\)$/s.exec(t);
      if (mm) { const [a,b] = split(mm[1],','); const lo = length(a,16,env), hi = /([\d.]+)fr/.exec(b ?? ''); list.push({min:lo ? cells(lo,w) : 0,fr:hi ? +hi[1] : 0,w:hi ? 0 : lo ? cells(length(b,16,env) ?? lo,w) : 0,auto:!hi && !lo}); return; }
      const fr = /^([\d.]+)fr$/.exec(t);
      if (fr) { list.push({min:0,fr:+fr[1],w:0}); return; }
      const l = length(t.replace(/^fit-content/,''),16,env);
      list.push(l ? {min:0,fr:0,w:cells(l,w)} : {min:0,fr:0,w:0,auto:true});
    };
    for (const part of split(value,' ')) {
      const rep = /^repeat\(\s*([\w-]+)\s*,(.*)\)$/s.exec(part);
      if (!rep) { read(part); continue; }
      const inner = split(rep[2],' '), before = list.length;
      let n = parseInt(rep[1]);
      if (!n) {
        inner.forEach(read);
        const each = sum(list.splice(before).map(t=>Math.max(t.min,t.w,1)+gap));
        n = Math.max(1,Math.floor((w+gap)/Math.max(1,each)));
      }
      for (let i = 0; i < Math.min(n,40); i++) inner.forEach(read);
    }
    return list.slice(0,64);
  }
  function grid(node,x,w,cur,link,s) {
    const list = children(node), gap = s.colGap ? cells(s.colGap,w) : 0, rowGap = s.rowGap ? lines(s.rowGap,w) : 0;
    let cols = s.columns && !/^(none|subgrid)/.test(s.columns) ? tracks(s.columns,w,gap) : [];
    const areas = s.areas?.length ? s.areas : undefined;
    if (areas) while (cols.length < Math.max(...areas.map(r=>r.length))) cols.push({min:0,fr:1,w:0});
    if (!cols.length) cols = [{min:0,fr:1,w:0}];
    commit(cur);
    const placed = [];
    let r = 0, c = 0;
    for (const n of list) {
      let at, span = 1, down = 1;
      if (areas && n.style?.area) {
        const name = n.style.area;
        const rows = areas.map((row,i)=>row.includes(name) ? i : -1).filter(i=>i >= 0);
        if (!rows.length) continue;
        const first = areas[rows[0]];
        placed.push({n,r:rows[0],c:first.indexOf(name),cs:first.lastIndexOf(name)-first.indexOf(name)+1,rs:rows.length});
        r = Math.max(r,rows.at(-1)+1);
        continue;
      }
      const g = n.style?.gridColumn;
      if (g && g !== 'auto') {
        const m = /^(?:(-?\d+)|span\s+(\d+))?\s*(?:\/\s*(?:(-?\d+)|span\s+(\d+)))?$/.exec(g.trim());
        if (!m) { at = 0; span = cols.length; }
        else {
          const line = v=>v < 0 ? cols.length+1+v : v-1;
          if (m[1]) at = Math.max(0,Math.min(cols.length-1,line(+m[1])));
          span = m[2] ? +m[2] : m[4] ? +m[4] : m[3] ? Math.max(1,line(+m[3])-(at ?? 0)) : 1;
        }
      }
      span = Math.min(span,cols.length-(at ?? 0));
      if (at !== undefined ? at < c : c+span > cols.length) { r++; c = 0; }
      if (at !== undefined) c = at;
      placed.push({n,r,c,cs:span,rs:down});
      c += span;
    }
    for (const p of placed) if (p.cs === 1 && cols[p.c].auto) cols[p.c].w = Math.max(cols[p.c].w,Math.min(itemSize(p.n).max,w));
    const used = cols.filter((_,i)=>placed.some(p=>i >= p.c && i < p.c+p.cs));
    const fixed = sum(used.map(t=>Math.max(t.min,t.w))), fr = sum(used.map(t=>t.fr)), room = w-gap*Math.max(0,used.length-1);
    let widths = cols.map(t=>used.includes(t) ? Math.max(t.min,t.w) : 0);
    if (fr && room > fixed) widths = cols.map((t,i)=>t.fr && used.includes(t) ? Math.max(t.min,Math.floor((room-fixed+sum(used.filter(u=>u.fr).map(u=>u.min)))*t.fr/fr)) : widths[i]);
    if (!fr && used.every(t=>t.auto) && room > fixed) widths = widths.map((v,i)=>used.includes(cols[i]) ? v+Math.floor((room-fixed)/used.length) : 0);
    nested++;
    // Too many columns for this screen. Reading order is a better fallback.
    if (used.length > 1 && (sum(widths) > room+2 || widths.some((v,i)=>used.includes(cols[i]) && v < 12 && placed.some(p=>p.c === i && p.cs === 1 && itemSize(p.n).max > v*1.5)))) {
      for (const p of [...placed].sort((a,b)=>a.r-b.r || a.c-b.c)) { const y = item(p.n,x,w,cur.y,link); if (y > cur.y) cur.y = y+Math.min(1,rowGap); }
    } else {
      const xs = [];
      let at = x;
      widths.forEach((v,i)=>{ xs[i] = at; at += v+(used.includes(cols[i]) ? gap : 0); });
      place(placed.map(p=>({...p,x:xs[p.c],w:Math.max(1,sum(widths.slice(p.c,p.c+p.cs))+gap*(p.cs-1))})),cur,rowGap,(p,y)=>item(p.n,p.x,p.w,y,link),
        (r,y,bottom)=>{ for (const p of placed) if (p.r === r && p.rs === 1) stretch(p.n,xs[p.c],Math.max(1,sum(widths.slice(p.c,p.c+p.cs))+gap*(p.cs-1)),y,bottom); });
    }
    nested--;
  }
  // Shared by grids and tables. draw returns the bottom of one entry.
  function place(list,cur,gap,draw,after) {
    const rows = list.reduce((m,p)=>Math.max(m,p.r+p.rs),0);
    const byRow = Array.from({length:rows},()=>[]);
    for (const p of list) byRow[p.r].push(p);
    const open = [];
    for (let r = 0; r < rows; r++) {
      const y = cur.y;
      let bottom = y;
      for (const p of byRow[r]) {
        p.top = y;
        p.bottom = draw(p,y);
        if (p.rs > 1) open.push(p); else bottom = Math.max(bottom,p.bottom);
      }
      for (const p of open) if (p.r+p.rs-1 === r) bottom = Math.max(bottom,p.bottom);
      cur.y = bottom;
      after?.(r,y,bottom);
      if (bottom > y && r < rows-1) cur.y += gap;
      if (sheet.full) return;
    }
  }

  const tables = new Map();
  function table(node) {
    const known = tables.get(node);
    if (known) return known;
    const s = node.style, rows = [], captions = [];
    const head = [], main = [], foot = [];
    const visit = (n,into)=>{
      let stray;
      for (const kid of n.children) {
        if (kid.text !== undefined || kid.style?.hidden) continue;
        const d = kid.style.display;
        if (d === 'table-caption') captions.push(kid);
        else if (ROWS.has(d)) visit(kid,d === 'table-header-group' ? head : d === 'table-footer-group' ? foot : main);
        else if (d === 'table-row') { into.push({node:kid,cells:kid.children.filter(c=>c.tag && !c.style.hidden)}); stray = undefined; }
        else if (kid.tag === 'form') visit(kid,into);
        else { if (!stray) into.push(stray = {node:n,cells:[]}); stray.cells.push(kid); }
      }
    };
    visit(node,main);
    rows.push(...head,...main,...foot);
    const taken = [], list = [];
    let cols = 0;
    rows.forEach((row,r)=>{
      let c = 0;
      for (const cell of row.cells) {
        while (taken[r]?.[c]) c++;
        if (c >= 150 || spent()) break;
        const cs = Math.max(1,Math.min(150-c,parseInt(cell.attrs.colspan) || 1)), raw = parseInt(cell.attrs.rowspan);
        const rs = Math.max(1,Math.min(rows.length-r,raw === 0 ? rows.length : raw || 1));
        for (let i = r; i < r+rs; i++) for (let j = c; j < c+cs; j++) (taken[i] ??= [])[j] = true;
        list.push({n:cell,r,c,cs,rs});
        c += cs;
        cols = Math.max(cols,c);
      }
    });
    const lined = !theme && list.length > 1 && list.filter(p=>[0,1,2,3].some(i=>p.n.style.border[i]?.style && p.n.style.border[i].style !== 'none' && (p.n.style.border[i].width >= 1))).length > list.length*.6
      && list.some(p=>{ const b = p.n.style.border; return (b[1]?.width >= 1 && b[1].style !== 'none') || (b[3]?.width >= 1 && b[3].style !== 'none'); });
    const min = new Array(cols).fill(0), max = new Array(cols).fill(0), set = new Array(cols).fill(undefined);
    const spaced = lined || list.some(p=>p.cs < cols && edges(p.n.style,width)[0]+edges(p.n.style,width)[1] > 0) ? 0 : 1;
    for (const p of list) if (p.cs === 1) {
      const z = size(p.n), given = p.n.style.width;
      min[p.c] = Math.max(min[p.c],z.min);
      max[p.c] = Math.max(max[p.c],z.max);
      if (given && given !== 'fit' && (given.px || given.pct)) set[p.c] = given;
    }
    const gap = lined ? 1 : Math.max(spaced,s.spacing && !s.collapse ? Math.round((s.spacing.px-1)/CELL_W) : 0);
    for (const p of list) if (p.cs > 1) {
      const z = size(p.n), room = gap*(p.cs-1);
      for (const [key,arr] of [['min',min],['max',max]]) {
        const have = sum(arr.slice(p.c,p.c+p.cs))+room, extra = z[key]-have;
        if (extra > 0) for (let i = 0; i < p.cs; i++) arr[p.c+i] += Math.floor(extra/p.cs)+(i < extra%p.cs ? 1 : 0);
      }
    }
    const out = {rows,list,cols,min,max,set,gap,lined,frame:lined ? 1 : 0,captions,head:head.length};
    tables.set(node,out);
    return out;
  }
  function drawTable(node,x,w,cur,link,s) {
    const t = table(node);
    if (!t.cols) return;
    const pads = theme ? [0,0] : edges({...s,border:[]},w), room = Math.max(t.cols,w-t.gap*(t.cols-1)-t.frame*2-pads[0]-pads[1]);
    let min = t.min.map((v,i)=>Math.max(v,t.set[i] && !t.set[i].pct ? Math.min(cells(t.set[i],w),t.max[i] || cells(t.set[i],w)) : 0,t.max[i] ? 1 : 0));
    if (sum(min) > room) min = t.min.map((v,i)=>Math.max(v,t.max[i] ? 1 : 0));
    const max = t.max.map((v,i)=>t.set[i] ? Math.max(min[i],t.set[i].pct ? Math.round(room*t.set[i].pct/100) : cells(t.set[i],w)) : v);
    const given = s.width && s.width !== 'fit' ? Math.min(room,Math.max(1,cells(s.width,w)-t.gap*(t.cols-1)-t.frame*2)) : undefined;
    const goal = Math.max(sum(min),given ?? Math.min(sum(max),room));
    let widths;
    if (sum(max) <= goal) {
      let extra = goal-sum(max);
      const loose = max.map((v,i)=>t.set[i] && !t.set[i].pct ? 0 : v), weight = sum(loose) || 1;
      widths = max.map((v,i)=>v+Math.floor(extra*(sum(loose) ? loose[i]/weight : 1/t.cols)));
      extra = goal-sum(widths);
      const last = Math.max(0,loose.findLastIndex(v=>v > 0));
      widths[last] += extra;
    } else if (sum(min) >= goal) {
      widths = min;
      // Slightly too wide: take it from the widest columns, so short words stay
      // whole. Far too wide: keep it and scroll sideways.
      if (sum(min) > room && sum(min) < room*1.35) {
        widths = [...min];
        for (let over = sum(min)-room; over > 0; over--) widths[widths.indexOf(Math.max(...widths))]--;
      }
    } else {
      const k = (goal-sum(min))/(sum(max)-sum(min));
      widths = max.map((v,i)=>Math.floor(min[i]+(v-min[i])*k));
      widths[widths.indexOf(Math.max(...widths))] += goal-sum(widths);
    }
    const total = sum(widths)+t.gap*(t.cols-1)+t.frame*2+pads[0]+pads[1];
    const centered = node.parent?.style?.align === '-center' || (s.margin[1] === 'auto' && s.margin[3] === 'auto');
    if (total < w) { if (centered) x += (w-total)>>1; else if (s.margin[3] === 'auto') x += w-total; }
    commit(cur);
    nested++;
    for (const c of t.captions) box(c,x,total,cur,new Floats(),link);
    commit(cur);
    const y0 = cur.y, color = theme ? theme.dim : pack(readable([150,155,165,1],s.under ?? [255,255,255,1],1.3));
    const xs = [];
    let at = x+t.frame+pads[0];
    for (const v of widths) { xs.push(at); at += v+t.gap; }
    if (t.frame) cur.y++;
    const items = t.list.map(p=>({...p,x:xs[p.c],w:sum(widths.slice(p.c,p.c+p.cs))+t.gap*(p.cs-1)}));
    const splits = [];
    place(items,cur,0,(p,y)=>{
      const own = {y,margin:0}, floats = new Floats(), st = p.n.style;
      // Cells align like their row unless they say otherwise.
      box({__proto__:p.n,origin:p.n,style:{...st,display:st.display === 'table-cell' ? 'table-cell' : st.display,width:undefined,bg:undefined,margin:st.margin.map(()=>({px:0,pct:0}))}},p.x,p.w,own,floats,link,true);
      return Math.max(own.y,floats.bottom('both'));
    },(r,y,bottom)=>{
      const rowNode = t.rows[r].node;
      for (const p of items) if (p.r+p.rs-1 === r && p.n.style.bg && !theme) sheet.fill(p.x,p.top,p.w+(p.c+p.cs < t.cols && !t.lined ? t.gap : 0),bottom-p.top,pack(p.n.style.under));
      if (rowNode.style.bg && rowNode !== node && !theme) sheet.fill(x+t.frame,y,total-t.frame*2,bottom-y,pack(rowNode.style.under));
      anchor(rowNode,y);
      const isHead = t.rows[r].cells.length && t.rows[r].cells.every(c=>c.tag === 'th') && r < t.rows.length-1;
      if (bottom > y && ((t.lined && r < t.rows.length-1 && (isHead || bottom-y > 1)) || (theme && isHead))) { splits.push(cur.y); cur.y++; }
    });
    if (t.lined) {
      const end = cur.y, bars = xs.slice(1).map(v=>v-1);
      const has = (bx,y)=>!items.some(p=>y >= p.top && y < Math.max(p.bottom,p.top+1) && bx >= p.x && bx < p.x+p.w);
      const across = (y,l,m,r)=>{ for (let i = x; i < x+total; i++) sheet.put(i,y,i === x ? l : i === x+total-1 ? r : bars.includes(i) ? m : '─',1,color,CLEAR,0,0); };
      for (let y = y0+1; y < end; y++) {
        if (splits.includes(y)) { across(y,'├','┼','┤'); continue; }
        for (const bx of [x,...bars,x+total-1]) if (has(bx,y)) sheet.put(bx,y,'│',1,color,CLEAR,0,0);
      }
      across(y0,'┌','┬','┐');
      across(end,'└','┴','┘');
      cur.y = end+1;
    } else for (const y of splits) for (let i = x; i < x+total; i++) sheet.put(i,y,'─',1,color,CLEAR,0,0);
    if (s.bg && !theme) sheet.fill(x,y0,total,cur.y-y0,pack(s.under));
    nested--;
  }

  const cur = {y:0,margin:0}, floats = new Floats();
  const start = options.from ?? doc.body;
  if (start.style && !start.style.hidden) {
    // Reader view keeps lines a comfortable length.
    const w = options.from ? Math.min(76,Math.max(1,width-2)) : width;
    box(start,(width-w)>>1,w,cur,floats,0);
  }
  const bottom = Math.max(cur.y,floats.bottom('both'));
  if (bottom) sheet.row(Math.min(bottom,MAX_ROWS)-1);
  const ground = theme ? theme.bg : pack((doc.root.style.bg ? doc.root.style : doc.body.style).under ?? [255,255,255,1]);
  const text0 = theme ? theme.fg : pack(doc.body.style.color);
  // Links with nothing visible in them cannot be selected.
  const live = targets.map((t,i)=>({...t,id:i+1})).filter(t=>t.rects.length && !(t.kind === 'link' && /^\s*javascript:/i.test(t.href)));
  live.sort((a,b)=>a.rects[0].y-b.rects[0].y || a.rects[0].x-b.rects[0].x);
  return {canvases,shape,rows:sheet.rows,width:Math.max(width,sheet.cols),height:sheet.rows.length,targets:live,anchors,marks,background:ground,color:text0,truncated:sheet.full};
}

export function selectOptions(node) {
  const out = [];
  const visit = (n,group)=>{
    for (const kid of n.children) {
      if (kid.tag === 'optgroup') visit(kid,kid.attrs.label);
      else if (kid.tag === 'option') out.push({node:kid,group,label:(kid.attrs.label ?? textContent(kid)).replace(/\s+/g,' ').trim(),value:kid.attrs.value ?? textContent(kid).trim(),disabled:kid.attrs.disabled !== undefined});
    }
  };
  visit(node);
  return out;
}

/** Repaint one canvas where it already is. False if it needs a new layout. */
export function refresh(page,id,image,blocks) {
  const spots = page.canvases?.filter(s=>s.id === id) ?? [];
  if (!spots.length || spots.some(s=>s.width !== image.width || s.height !== image.height)) return false;
  for (const spot of spots) stamp((x,y,ch,w,fg,bg,at,link)=>{
    const row = page.rows[y];
    if (!row || x+w > row.ch.length) return;
    for (let i = 0; i < w; i++) { row.ch[x+i] = i ? '' : ch; row.fg[x+i] = fg; row.bg[x+i] = bg; row.at[x+i] = at; row.link[x+i] = link; }
  },spot,image,blocks,page.shape);
  return true;
}

/** Copy part of a page into the first `width` columns of a Screen. */
export function paintPage(page,screen,{left = 0,top = 0,width = screen.cols}) {
  const cols = Math.min(width,screen.cols), {rows} = screen, bg = page.background;
  screen.clear({bg,fg:page.color});
  for (let y = 0; y < rows; y++) {
    const row = page.rows[top+y];
    if (!row) continue;
    for (let x = 0; x < cols; x++) {
      const i = left+x;
      if (i >= row.fg.length) break;
      const ch = row.ch[i], under = row.bg[i] === CLEAR ? bg : row.bg[i];
      if (ch === '') { if (!x) screen.set(x,y,' ',row.fg[i],under,row.at[i]); continue; }
      const wide = row.ch[i+1] === '';
      if (wide && x === cols-1) { screen.set(x,y,' ',row.fg[i],under,row.at[i]); continue; }
      screen.set(x,y,ch,row.fg[i],under,row.at[i]);
      if (wide) { screen.set(x+1,y,'',row.fg[i],under,row.at[i]); x++; }
    }
  }
}
