// Turns stylesheets into one flat style per element, measured in terminal cells.
// A cell stands for 8 by 16 CSS pixels.
import {parseCSS,parseDeclarations,matches,split,unescapeCSS} from './css.js';
import {parseColor,legacyColor,blend} from './color.js';
import {walk} from './html.js';

export const CELL_W = 8, CELL_H = 16;

const UA = `
html,body,address,article,aside,blockquote,center,dd,details,dialog,dir,div,dl,dt,fieldset,figcaption,figure,footer,form,h1,h2,h3,h4,h5,h6,header,hgroup,hr,legend,listing,main,menu,nav,ol,optgroup,option,p,pre,search,section,summary,ul,xmp,plaintext,frameset,frame{display:block}
area,base,basefont,datalist,head,link,meta,noembed,noframes,param,rp,script,style,template,title,source,track,dialog:not([open]),[hidden],svg,math annotation{display:none}
li{display:list-item} summary{display:block;font-weight:bold}
body{margin:8px}
p,dl,blockquote,figure,ul,ol,menu,dir,pre,listing,xmp,fieldset{margin-top:1em;margin-bottom:1em}
blockquote,figure{margin-left:32px;margin-right:32px} dd{margin-left:32px}
ul,ol,menu,dir{padding-left:32px} ul ul,ul ol,ol ul,ol ol,li p:first-child:last-child{margin-top:0;margin-bottom:0}
ul{list-style-type:disc} ul ul{list-style-type:circle} ul ul ul{list-style-type:square} ol{list-style-type:decimal}
h1{font-size:2em;margin:16px 0} h2{font-size:1.5em;margin:16px 0} h3{font-size:1.17em;margin:16px 0} h4,h5,h6{margin:16px 0}
h1,h2,h3,h4,h5,h6,b,strong,th,legend{font-weight:bold} i,em,cite,var,dfn,address{font-style:italic}
a[href],u,ins{text-decoration:underline} a[href]{color:#0000ee}
pre,listing,xmp,plaintext{white-space:pre} textarea{white-space:pre-wrap} nobr{white-space:nowrap}
small,sub,sup{font-size:.83em} big{font-size:1.17em} center{text-align:-center} mark{background:#ff0;color:#000}
table{display:table;text-align:start} caption{display:table-caption;text-align:center} tr{display:table-row}
thead{display:table-header-group} tbody{display:table-row-group} tfoot{display:table-footer-group} td,th{display:table-cell;padding:1px}
th{text-align:center} col,colgroup{display:none} hr{margin:8px 0;color:gray} button,input,select,textarea{white-space:nowrap}
fieldset{padding:0 8px} img,video,canvas,button,select,input,textarea{display:inline-block} s,strike,del{-taf-strike:1}
`;

const INHERIT = ['color','bold','italic','underline','strike','align','ws','list','size','transform','hiddenText','breakAll'];
const INITIAL = {color:[0,0,0,1],bold:false,italic:false,underline:false,strike:false,align:'start',ws:'normal',list:'disc',size:16,transform:'none',hiddenText:false,breakAll:false};
const ZERO = Object.freeze({px:0,pct:0});

/** Reads a length, percentage or calc() into {px,pct}. Undefined if it is neither. */
export function length(value,em,env) {
  const tokens = value.match(/[\d.]+(?:e[+-]?\d+)?(?:%|[a-z]+)?|[a-z-]+\(|[-+*/(),]/gi);
  if (!tokens || tokens.length > 200 || tokens.join('').length !== value.replace(/\s+/g,'').length) return;
  let i = 0, bad = false;
  const unit = {px:1,em,rem:16,ex:em/2,ch:8,pt:4/3,pc:16,in:96,cm:37.8,mm:3.78,q:.945,lh:16,rlh:16,cap:em,
    vw:env.width/100,vh:env.height/100,vmin:Math.min(env.width,env.height)/100,vmax:Math.max(env.width,env.height)/100,
    dvw:env.width/100,dvh:env.height/100,svw:env.width/100,svh:env.height/100,lvw:env.width/100,lvh:env.height/100,vi:env.width/100,vb:env.height/100};
  const combine = (a,b,s)=>({px:a.px+s*b.px,pct:a.pct+s*b.pct,n:a.n && b.n});
  function sum() {
    let a = product();
    while (tokens[i] === '+' || tokens[i] === '-') { const s = tokens[i++] === '+' ? 1 : -1; a = combine(a,product(),s); }
    return a;
  }
  function product() {
    let a = atom();
    while (tokens[i] === '*' || tokens[i] === '/') {
      const op = tokens[i++], b = atom();
      if (op === '/') { if (!b.px) bad = true; a = {px:a.px/(b.px || 1),pct:a.pct/(b.px || 1),n:a.n}; }
      else a = a.n ? {px:b.px*a.px,pct:b.pct*a.px,n:b.n} : {px:a.px*b.px,pct:a.pct*b.px,n:false};
    }
    return a;
  }
  function atom() {
    const t = tokens[i++];
    if (t === undefined) { bad = true; return ZERO; }
    if (t === '-') return combine(ZERO,atom(),-1);
    if (t === '+') return atom();
    if (t.endsWith('(')) {
      const list = [sum()];
      while (tokens[i] === ',') { i++; list.push(sum()); }
      if (tokens[i++] !== ')') bad = true;
      const at = v=>v.px+v.pct*env.width/100;
      if (t === '(' || t === 'calc(' || t === '-webkit-calc(') return list[0];
      if (t === 'min(') return list.reduce((a,b)=>at(b) < at(a) ? b : a);
      if (t === 'max(') return list.reduce((a,b)=>at(b) > at(a) ? b : a);
      if (t === 'clamp(' && list.length === 3) return at(list[1]) < at(list[0]) ? list[0] : at(list[1]) > at(list[2]) ? list[2] : list[1];
      bad = true;
      return ZERO;
    }
    const m = /^([\d.]+(?:e[+-]?\d+)?)(%|[a-z]+)?$/i.exec(t);
    if (!m || Number.isNaN(+m[1])) { bad = true; return ZERO; }
    if (m[2] === '%') return {px:0,pct:+m[1]};
    if (!m[2]) return {px:+m[1],pct:0,n:true};
    const k = unit[m[2].toLowerCase()];
    if (k === undefined) bad = true;
    return {px:m[1]*(k ?? 0),pct:0};
  }
  const out = sum();
  return bad || i !== tokens.length || !Number.isFinite(out.px+out.pct) ? undefined : out;
}

/** Resolve {px,pct} against a width in cells. */
export const cells = (len,basis,unit = CELL_W)=>Math.round(len.px/unit+len.pct*basis/100);

function substitute(value,vars,depth = 0) {
  if (!value.includes('var(')) return value;
  if (depth > 12) return;
  let out = '', i = 0;
  for (;;) {
    const at = value.indexOf('var(',i);
    if (at < 0) return out.length+value.length > 20000 ? undefined : out+value.slice(i);
    out += value.slice(i,at);
    let level = 1, j = at+4;
    for (; j < value.length && level; j++) if (value[j] === '(') level++; else if (value[j] === ')') level--;
    const inner = value.slice(at+4,level ? j : j-1), comma = inner.indexOf(',');
    const name = (comma < 0 ? inner : inner.slice(0,comma)).trim();
    let found = vars[name];
    if (found !== undefined) found = substitute(found,vars,depth+1);
    if (found === undefined && comma >= 0) found = substitute(inner.slice(comma+1).trim(),vars,depth+1);
    if (found === undefined || out.length > 20000) return;
    out += found;
    i = j;
  }
}

function index(rules,agent = false) {
  const map = {id:new Map(),class:new Map(),tag:new Map(),any:[]};
  let order = 0;
  for (const rule of rules) for (const selector of rule.selectors) {
    const c = selector.parts[0], entry = {selector,rule,agent,order:order++};
    const put = (m,key)=>{ if (!m.has(key)) m.set(key,[]); m.get(key).push(entry); };
    if (c.id) put(map.id,c.id);
    else if (c.classes) put(map.class,c.classes[0]);
    else if (c.tag) put(map.tag,c.tag);
    else map.any.push(entry);
  }
  return map;
}
let agent;

const SIDES = ['top','right','bottom','left'];
function sides(value) {
  const p = split(value,' ');
  return [p[0],p[1] ?? p[0],p[2] ?? p[0],p[3] ?? p[1] ?? p[0]];
}

// Apply one declaration to a style under construction.
function apply(s,name,value,parent,env) {
  const v = value.toLowerCase();
  if (v === 'inherit') {
    if (INHERIT.includes(name === 'text-align' ? 'align' : name)) { const k = name === 'text-align' ? 'align' : name; s[k] = parent[k]; }
    else if (name.startsWith('background')) s.bg = parent.bg;
    return;
  }
  if (v === 'initial' || v === 'unset' || v === 'revert' || v === 'revert-layer') {
    if (v === 'initial' || v === 'unset') {
      if (name === 'all') { const keep = {...INITIAL}; Object.assign(s,keep,{display:'inline',margin:[ZERO,ZERO,ZERO,ZERO],padding:[ZERO,ZERO,ZERO,ZERO],bg:undefined}); }
      else if (name === 'display') s.display = 'inline';
      else if (name.startsWith('background')) s.bg = undefined;
      else if (name === 'color') s.color = v === 'unset' ? parent.color : INITIAL.color;
    }
    return;
  }
  const len = text=>length(text,s.size,env);
  const m = /^(margin|padding)(?:-(top|right|bottom|left|inline|block)(?:-(start|end))?)?$/.exec(name);
  if (m) {
    const list = m[2] ? split(v,' ') : sides(v);
    const set = (i,text)=>{
      const l = text === 'auto' && m[1] === 'margin' ? 'auto' : len(text ?? '');
      if (l) s[m[1]][i] = l;
    };
    if (!m[2]) list.forEach((t,i)=>set(i,t));
    else if (m[2] === 'inline' || m[2] === 'block') {
      const [a,b] = m[2] === 'inline' ? [3,1] : [0,2];
      if (m[3] !== 'end') set(a,list[0]);
      if (m[3] !== 'start') set(b,m[3] ? list[0] : list[1] ?? list[0]);
    } else set(SIDES.indexOf(m[2]),list[0]);
    return;
  }
  const border = /^border(?:-(top|right|bottom|left))?(?:-(width|style|color))?$/.exec(name);
  if (border) {
    const parts = !border[1] && border[2] ? sides(v) : [v,v,v,v];
    SIDES.forEach((side,i)=>{
      if (border[1] && border[1] !== side) return;
      const b = s.border[i] = {...s.border[i]};
      if (!border[2]) { b.width = 3; b.style = 'none'; b.color = undefined; }
      for (const part of split(parts[i],' ')) {
        if (/^(none|hidden|solid|dashed|dotted|double|groove|ridge|inset|outset)$/.test(part)) b.style = part === 'hidden' ? 'none' : part;
        else if (/^(thin|medium|thick)$/.test(part)) b.width = part === 'thin' ? 1 : 3;
        else {
          const l = /^[\d.c]/.test(part) ? len(part) : undefined;
          if (l && !part.startsWith('current')) b.width = l.px;
          else { const c = parseColor(part); if (c) b.color = c === 'current' ? undefined : c; }
        }
      }
    });
    return;
  }
  switch (name) {
    case 'display': {
      const d = v.replace(/-(webkit|ms|moz)-/,'').replace('inline flow-root','inline-block').replace('flow-root','block').replace(/^(block|inline) (flex|grid)$/,'$2');
      s.display = d === '-box' || d === 'flexbox' ? 'flex' : d;
      break;
    }
    case 'color': case 'fill': { if (name === 'fill') break; const c = parseColor(v); if (c && c !== 'current') s.color = c; break; }
    case 'background-color': case 'background': {
      let c;
      for (const layer of split(v,',').reverse()) for (const part of split(layer,' ')) c ??= parseColor(part);
      if (c) s.bg = c === 'current' ? s.color : c;
      else if (name === 'background') {
        // A gradient has no single color. Its first stop is close enough.
        const stop = /gradient\((.*)\)/s.exec(v);
        s.bg = stop ? split(stop[1],',').map(p=>parseColor(split(p,' ')[0] ?? '')).find(c=>Array.isArray(c)) : v === 'none' || v === '0' ? undefined : s.bg;
      }
      break;
    }
    case 'font': {
      s.bold = /\b(bold|[6-9]00)\b/.test(v); s.italic = /\b(italic|oblique)\b/.test(v);
      const size = /(?:^|\s)([\d.]+(?:px|em|rem|pt|%))/.exec(v);
      if (size) apply(s,'font-size',size[1],parent,env);
      break;
    }
    case 'font-weight': s.bold = v === 'bolder' || v === 'bold' || +v >= 600; break;
    case 'font-style': s.italic = v.startsWith('italic') || v.startsWith('oblique'); break;
    case 'font-size': {
      const words = {'xx-small':9,'x-small':10,small:13,medium:16,large:18,'x-large':24,'xx-large':32,'xxx-large':48,smaller:parent.size*.83,larger:parent.size*1.2};
      const l = words[v] ?? (()=>{ const x = length(v,parent.size,env); return x && x.px+x.pct*parent.size/100; })();
      if (l !== undefined && l >= 0) s.size = Math.min(l,400);
      break;
    }
    case 'text-decoration': case 'text-decoration-line':
      if (v.includes('none')) s.underline = s.strike = false;
      else { if (v.includes('underline')) s.underline = true; if (v.includes('line-through')) s.strike = true; }
      break;
    case '-taf-strike': s.strike = true; break;
    case 'text-align': s.align = {left:'start',justify:'start',right:'end','-webkit-center':'-center','-moz-center':'-center','match-parent':parent.align}[v] ?? v; break;
    case 'text-transform': s.transform = v; break;
    case 'text-indent': { const l = len(v); if (l && l.px <= -200) s.hiddenText = true; else if (l) s.hiddenText = false; break; }
    case 'white-space': s.ws = v; break;
    case 'white-space-collapse': if (v.startsWith('preserve')) s.ws = 'pre-wrap'; break;
    case 'text-wrap': case 'text-wrap-mode': if (v === 'nowrap' && s.ws === 'normal') s.ws = 'nowrap'; break;
    case 'word-break': s.breakAll = v === 'break-all'; break;
    case 'visibility': s.visible = v === 'visible'; break;
    case 'opacity': s.opacity = v.endsWith('%') ? parseFloat(v)/100 : +v; break;
    case 'list-style': case 'list-style-type': {
      const type = split(v,' ').find(p=>/^(none|disc|circle|square|decimal|decimal-leading-zero|(lower|upper)-(alpha|latin|roman|greek)|["'].*)$/.test(p));
      if (type) s.list = /^["']/.test(type) ? value.match(/["'](.*)["']/)?.[1] ?? 'disc' : type;
      break;
    }
    case 'width': case 'height': case 'max-width': case 'min-width': case 'max-height': case 'inline-size': case 'max-inline-size': case 'min-height': {
      const key = {'max-width':'maxWidth','min-width':'minWidth','max-height':'maxHeight','min-height':'minHeight','inline-size':'width','max-inline-size':'maxWidth'}[name] ?? name;
      const l = len(v);
      s[key] = l ?? (/^(fit-content|min-content|max-content)$/.test(v) && key === 'width' ? 'fit' : undefined);
      break;
    }
    case 'float': s.float = v === 'left' || v === 'inline-start' ? 'left' : v === 'right' || v === 'inline-end' ? 'right' : undefined; break;
    case 'clear': s.clear = v === 'none' ? undefined : v; break;
    case 'position': s.position = v; break;
    case 'overflow': case 'overflow-x': case 'overflow-y': s.overflow = v; break;
    case 'clip': case 'clip-path': s.clipped = /rect\(\s*[01](px)?[\s,]+[01](px)?[\s,]+[01](px)?|inset\((50|100)%/.test(v); break;
    case 'left': case 'top': case 'right': case 'bottom': { const l = len(v); (s.inset ??= {})[name] = l; break; }
    case 'vertical-align': s.valign = v; break;
    case 'content': s.content = value; break;
    case 'border-spacing': s.spacing = len(split(v,' ')[0]); break;
    case 'border-collapse': s.collapse = v === 'collapse'; break;
    case 'flex-direction': s.flexDir = v; break;
    case 'flex-wrap': s.flexWrap = v !== 'nowrap'; break;
    case 'flex-flow': s.flexWrap = /\bwrap/.test(v.replace('nowrap','')); s.flexDir = v.match(/(row|column)(-reverse)?/)?.[0] ?? s.flexDir; break;
    case 'flex-grow': s.grow = +v || 0; break;
    case 'flex-basis': s.basis = v === 'auto' ? undefined : len(v); break;
    case 'flex': {
      if (v === 'none') { s.grow = 0; break; }
      if (v === 'auto') { s.grow = 1; break; }
      const p = split(v,' ');
      s.grow = +p[0] || 0;
      const basis = p.slice(1).find(x=>/[a-z%]/.test(x));
      s.basis = basis === 'auto' ? undefined : basis ? len(basis) : p.length < 3 && /^[\d.]+$/.test(p[0]) ? ZERO : undefined;
      break;
    }
    case 'cursor': s.pointer = v === 'pointer'; break;
    case 'order': s.order = +v || 0; break;
    case 'justify-content': case 'place-content': s.justify = v; break;
    case 'gap': case 'grid-gap': { const p = split(v,' '); s.rowGap = len(p[0]); s.colGap = len(p[1] ?? p[0]); break; }
    case 'column-gap': case 'grid-column-gap': s.colGap = len(v); break;
    case 'row-gap': case 'grid-row-gap': s.rowGap = len(v); break;
    case 'grid-template-columns': s.columns = v; break;
    case 'grid-template-areas': s.areas = [...value.matchAll(/["']([^"']*)["']/g)].map(m=>m[1].trim().split(/\s+/)); break;
    case 'grid-template': case 'grid': {
      const rows = [...value.matchAll(/["']([^"']*)["']/g)].map(m=>m[1].trim().split(/\s+/));
      if (rows.length) s.areas = rows;
      const slash = v.lastIndexOf('/');
      if (slash >= 0) s.columns = v.slice(slash+1).trim();
      break;
    }
    case 'grid-area': if (/^[\w-]+$/.test(v) && !/^(auto|\d+)$/.test(v)) s.area = value.trim(); break;
    case 'grid-column': case 'grid-column-start': s.gridColumn = v; break;
  }
}

const px = v=>/^\s*\d+(\.\d+)?(px)?\s*$/.test(v ?? '') ? {px:parseFloat(v),pct:0} : /^\s*\d+(\.\d+)?%\s*$/.test(v ?? '') ? {px:0,pct:parseFloat(v)} : undefined;

// The attributes that styled the web before CSS. Plenty of it is still up.
function attributes(node,s) {
  const {tag,attrs:a} = node;
  const table = tag === 'table' || tag === 'td' || tag === 'th' || tag === 'tr' || tag === 'tbody' || tag === 'thead';
  if (a.bgcolor !== undefined && (table || tag === 'body')) { const c = legacyColor(a.bgcolor); if (Array.isArray(c)) s.bg = c; }
  if (tag === 'body' && a.text) { const c = legacyColor(a.text); if (Array.isArray(c)) s.color = c; }
  if (tag === 'font') {
    if (a.color) { const c = legacyColor(a.color); if (Array.isArray(c)) s.color = c; }
    const size = /^\s*([+-]?)(\d)/.exec(a.size ?? '');
    if (size) s.size = [10,10,13,16,18,24,32,48][Math.max(1,Math.min(7,size[1] ? 3+(size[1]+size[2]|0) : +size[2]))];
  }
  if (a.align !== undefined) {
    const v = a.align.toLowerCase();
    if (tag === 'table' || tag === 'img' || tag === 'hr') {
      if (v === 'left' || v === 'right') { if (tag !== 'hr') s.float = v; }
      else if (v === 'center') s.margin[1] = s.margin[3] = 'auto';
    } else if (['left','center','right','middle'].includes(v)) s.align = tag === 'div' || tag === 'td' || tag === 'th' || tag === 'tr' ? (v === 'left' ? 'start' : v === 'right' ? 'end' : '-center') : v === 'left' ? 'start' : v === 'right' ? 'end' : 'center';
  }
  if (a.width !== undefined && (table || ['img','hr','col','iframe','video','canvas'].includes(tag))) s.width = px(a.width) ?? s.width;
  if (a.height !== undefined && ['img','video','canvas'].includes(tag)) s.height = px(a.height) ?? s.height;
  if (a.nowrap !== undefined && table) s.ws = 'nowrap';
  if (tag === 'table' && a.border !== undefined && a.border !== '0') s.border = SIDES.map(()=>({width:1,style:'solid'}));
  if (tag === 'table') {
    if (a.cellspacing !== undefined) s.spacing = px(a.cellspacing);
    if (a.cellpadding !== undefined) s.cellPadding = px(a.cellpadding);
  }
  if (tag === 'td' || tag === 'th') {
    let t = node.parent;
    while (t && t.tag !== 'table') t = t.parent;
    if (t?.style?.cellPadding) s.padding = [0,1,2,3].map(()=>t.style.cellPadding);
    if (t?.attrs.border !== undefined && t.attrs.border !== '0') s.border = SIDES.map(()=>({width:1,style:'solid'}));
  }
  if ((tag === 'ol' || tag === 'li') && a.type) s.list = {1:'decimal',a:'lower-alpha',A:'upper-alpha',i:'lower-roman',I:'upper-roman'}[a.type] ?? s.list;
}

// Parked outside the window: far away, or just past the edge by its own width.
function away({inset = {},width}) {
  const w = width && width !== 'fit' && !width.pct && width.px ? width.px : 500;
  return ['left','right','top'].some(k=>inset[k] && (inset[k].px <= -(k === 'top' ? 500 : w) || inset[k].pct <= -100));
}
function hidden(s,tag) {
  if (s.display === 'none') return true;
  const tiny = v=>v && v !== 'fit' && !v.pct && v.px <= 1;
  const out = s.position === 'absolute' || s.position === 'fixed';
  // Pages hide real checkboxes and draw their own. The real one works here.
  if (tag === 'input' && s.checkable) return false;
  if (out && (s.clipped || (tiny(s.width) && tiny(s.height)) || away(s))) return true;
  if (s.opacity < .05 && out) return true;
  return /hidden|clip/.test(s.overflow ?? '') && tag !== 'img' && ((s.height && s.height !== 'fit' && !s.height.pct && !s.height.px) || (s.maxHeight && !s.maxHeight.pct && !s.maxHeight.px));
}

/**
 * Set node.style on every element. sheets are results of parseCSS.
 * With author:false only the built-in sheet applies, for reader mode.
 */
export function computeStyles(doc,sheets,env,{author = true,scripted = false,budgetMs = 1500} = {}) {
  // Past the budget the rest of a page goes unstyled instead of holding everyone up.
  const late = performance.now()+budgetMs;
  agent ??= index(parseCSS(UA,{width:640,height:400}).rules,true);
  const rules = [];
  // Unlayered rules win over layered ones, whatever their specificity.
  if (author) for (const sheet of sheets) for (const rule of sheet.rules) rules.push(sheet.scope === undefined ? rule : {...rule,scope:sheet.scope});
  const site = index(rules);

  walk(doc.root,node=>{
    if (!node.children) return;
    if (node.attrs.class && !node.classes) node.classes = new Set(node.attrs.class.split(/\s+/));
    const kids = node.children.filter(n=>n.tag), types = {};
    let prev;
    kids.forEach((kid,i)=>{
      kid.index = i+1; kid.count = kids.length; kid.prev = prev; prev = kid;
      kid.typeIndex = types[kid.tag] = (types[kid.tag] ?? 0)+1;
    });
    for (const kid of kids) kid.typeCount = types[kid.tag];
  });

  function gather(map,node) {
    const found = [], out = {before:[],after:[],main:[]};
    const from = list=>{ if (list) for (const e of list) {
      // Styles stay on their own side of a shadow root, except for :host.
      if (e.agent || (e.selector.parts[0].host ? node.hosts : node.scope) === e.rule.scope) if (matches(node,e.selector)) found.push(e);
    } };
    if (node.attrs.id) from(map.id.get(node.attrs.id));
    if (node.classes) for (const c of node.classes) from(map.class.get(c));
    from(map.tag.get(node.tag));
    from(map.any);
    // The page outranks what a component says about itself.
    const self = e=>e.rule.scope !== undefined && e.selector.parts[0].host ? 0 : 1;
    found.sort((a,b)=>self(a)-self(b) || (a.rule.layer ?? Infinity)-(b.rule.layer ?? Infinity) || a.selector.spec-b.selector.spec || a.order-b.order);
    for (const e of found) out[e.selector.pseudo ?? 'main'].push(e.rule.declarations);
    return out;
  }
  function fresh(parent) {
    const s = {display:'inline',visible:true,margin:[ZERO,ZERO,ZERO,ZERO],padding:[ZERO,ZERO,ZERO,ZERO],border:[undefined,undefined,undefined,undefined],bg:undefined};
    for (const key of INHERIT) s[key] = parent[key];
    s.visible = parent.visible ?? true;
    return s;
  }
  function run(s,lists,parent,vars) {
    for (const important of [false,true]) for (const list of lists) for (const [name,value,imp] of list) {
      if (imp !== important || name.startsWith('--')) continue;
      const v = value.includes('var(') ? substitute(value,vars) : value;
      if (v !== undefined) apply(s,name,v,parent,env);
    }
  }
  function own(lists,parentVars) {
    let vars = parentVars;
    for (const list of lists) for (const [name,value] of list) if (name.startsWith('--')) {
      if (vars === parentVars) vars = Object.create(parentVars);
      vars[name] = value;
    }
    return vars;
  }
  function visit(node,parent,parentVars) {
    if (scripted && node.tag === 'noscript') { node.style = {...fresh(parent),hidden:true}; return; }
    const s = fresh(parent), base = gather(agent,node), found = author && performance.now() < late ? gather(site,node) : undefined;
    // Font size comes first, since em lengths in the same rule depend on it.
    const inline = author && node.attrs.style ? parseDeclarations(node.attrs.style) : undefined;
    const lists = found ? [...found.main,...(inline ? [inline] : [])] : [];
    const vars = own(lists,parentVars);
    const sizes = list=>list.filter(d=>d[0] === 'font-size' || d[0] === 'font');
    run(s,base.main.map(sizes),parent,vars);
    run(s,lists.map(sizes),parent,vars);
    const size = s.size;
    run(s,base.main,parent,vars);
    if (author) attributes(node,s);
    const legacy = s.size;
    s.size = lists.some(l=>sizes(l).length) ? size : legacy;
    run(s,lists,parent,vars);
    if (node.tag === 'a' && node.attrs.href !== undefined && author && !lists.some(l=>l.some(d=>d[0] === 'color'))) {
      const c = doc.body.attrs.link && legacyColor(doc.body.attrs.link);
      if (Array.isArray(c)) s.color = c;
    }
    if (s.float && s.display === 'inline') s.display = 'block';
    // Pages often hide everything until a script says otherwise.
    if (node.tag === 'html' || node.tag === 'body') { s.visible = true; if (s.display === 'none') s.display = 'block'; }
    else { s.checkable = /^(checkbox|radio)$/i.test(node.attrs.type ?? ''); s.hidden = hidden(s,node.tag); }
    if (s.color[3] < 1) s.color = blend(s.color,parent.under ?? [255,255,255,1]);
    s.under = s.bg && s.bg[3] > 0 ? blend(s.bg,parent.under ?? [255,255,255,1]) : parent.under;
    node.style = s;
    node.before = node.after = undefined;
    if (s.hidden) return;
    for (const side of ['before','after']) {
      if (!found?.[side].length) continue;
      const p = fresh(s);
      run(p,found[side],s,own(found[side],vars));
      const text = p.content && generated(p.content,node);
      if (text && p.display !== 'none' && !hidden(p)) {
        p.under = p.bg ? blend(p.bg,s.under ?? [255,255,255,1]) : s.under;
        node[side] = {tag:'span',attrs:{},children:[{text}],parent:node,style:p,generated:true};
        node[side].children[0].parent = node[side];
      }
    }
    for (const child of node.children) if (child.tag) visit(child,s,vars);
  }
  visit(doc.root,{...INITIAL,visible:true,under:[255,255,255,1]},Object.create(null));
}

// Icon fonts live in the private use area and mean nothing here.
function generated(content,node) {
  let out = '';
  for (const m of content.matchAll(/"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|attr\(\s*([\w-]+)\s*\)/gs))
    out += m[3] ? node.attrs[m[3].toLowerCase()] ?? '' : unescapeCSS(m[1] ?? m[2]);
  return out.replace(/[\ue000-\uf8ff]|[\u{f0000}-\u{10ffff}]/gu,'').slice(0,200);
}
