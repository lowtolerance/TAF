// A forgiving HTML parser. It follows the parts of the standard that decide what
// real pages look like: implied end tags, raw text, stray formatting tags and
// content that escapes from a table. It never throws on bad markup.

const VOID = new Set(['area','base','basefont','bgsound','br','col','embed','frame','hr','img','input','keygen','link','meta','param','source','track','wbr']);
const RAW = new Set(['script','style','xmp','iframe','noembed','noframes','title','textarea','plaintext']);
const DECODED = new Set(['title','textarea']);
const FORMAT = new Set(['a','b','big','code','em','font','i','nobr','s','small','strike','strong','tt','u']);
const HEAD = new Set(['base','link','meta','script','style','title','template','noscript']);
const CLOSES_P = new Set(['address','article','aside','blockquote','center','details','dialog','dir','div','dl','fieldset','figcaption','figure','footer','form','h1','h2','h3','h4','h5','h6','header','hgroup','hr','li','dd','dt','listing','main','menu','nav','ol','p','plaintext','pre','search','section','summary','table','ul','xmp']);
const HEADINGS = new Set(['h1','h2','h3','h4','h5','h6']);
const TABLE = new Set(['table','thead','tbody','tfoot','tr']);
const TABLE_PART = new Set(['caption','colgroup','col','thead','tbody','tfoot','tr','td','th','script','style','template','form','input']);
// An implied end tag never reaches past these.
const WALL = new Set(['table','td','th','caption','button','object','marquee','template','html']);
// Each start tag closes the nearest of these, looking no further than the fence.
const SIBLINGS = {
  li:[['li'],['ul','ol','menu','dir']], dt:[['dt','dd'],['dl']], dd:[['dt','dd'],['dl']],
  option:[['option'],['select','datalist']], optgroup:[['option','optgroup'],['select']],
  td:[['td','th'],['tr','table']], th:[['td','th'],['tr','table']], tr:[['tr','caption','colgroup'],['table']],
  tbody:[['tbody','thead','tfoot','caption','colgroup'],['table']], thead:[['tbody','thead','tfoot','caption','colgroup'],['table']],
  tfoot:[['tbody','thead','tfoot','caption','colgroup'],['table']],
};

const NAMED = new Map();
'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'
  .split(' ').forEach((name,i)=>NAMED.set(name,String.fromCharCode(160+i)));
'Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa Lambda Mu Nu Xi Omicron Pi Rho - Sigma Tau Upsilon Phi Chi Psi Omega'
  .split(' ').forEach((name,i)=>{ if (name!=='-') { NAMED.set(name,String.fromCharCode(913+i)); NAMED.set(name.toLowerCase(),String.fromCharCode(945+i)); } });
for (const pair of ('quot=" amp=& lt=< gt=> apos=\' AMP=& LT=< GT=> QUOT=" COPY=© REG=® OElig=Œ oelig=œ Scaron=Š scaron=š Yuml=Ÿ fnof=ƒ circ=ˆ tilde=˜ sigmaf=ς ' +
  'ndash=– mdash=— lsquo=‘ rsquo=’ sbquo=‚ ldquo=“ rdquo=” bdquo=„ dagger=† Dagger=‡ bull=• hellip=… permil=‰ prime=′ Prime=″ lsaquo=‹ rsaquo=› oline=‾ frasl=⁄ ' +
  'euro=€ image=ℑ weierp=℘ real=ℜ trade=™ alefsym=ℵ larr=← uarr=↑ rarr=→ darr=↓ harr=↔ crarr=↵ lArr=⇐ uArr=⇑ rArr=⇒ dArr=⇓ hArr=⇔ forall=∀ part=∂ exist=∃ empty=∅ nabla=∇ ' +
  'isin=∈ notin=∉ ni=∋ prod=∏ sum=∑ minus=− lowast=∗ radic=√ prop=∝ infin=∞ ang=∠ and=∧ or=∨ cap=∩ cup=∪ int=∫ there4=∴ sim=∼ cong=≅ asymp=≈ ne=≠ equiv=≡ le=≤ ge=≥ ' +
  'sub=⊂ sup=⊃ nsub=⊄ sube=⊆ supe=⊇ oplus=⊕ otimes=⊗ perp=⊥ sdot=⋅ lceil=⌈ rceil=⌉ lfloor=⌊ rfloor=⌋ lang=⟨ rang=⟩ loz=◊ spades=♠ clubs=♣ hearts=♥ diams=♦ ' +
  'check=✓ cross=✗ star=☆ starf=★ phone=☎ vellip=⋮ equals== excl=! quest=? num=# dollar=$ percnt=% lpar=( rpar=) ast=* plus=+ comma=, period=. sol=/ bsol=\\ colon=: semi=; commat=@ lbrack=[ rbrack=] ' +
  'lowbar=_ lbrace={ rbrace=} vert=| verbar=| grave=` Hat=^ boxh=─ boxv=│ blank=␣ block=█ blk14=░ blk12=▒ blk34=▓').split(' ')) {
  const at = pair.indexOf('=');
  NAMED.set(pair.slice(0,at),pair.slice(at+1));
}
for (const [name,code] of [['ensp',0x2002],['emsp',0x2003],['thinsp',0x2009],['hairsp',0x200a],['numsp',0x2007],['zwnj',0x200c],['zwj',0x200d],['lrm',0x200e],['rlm',0x200f],['NewLine',10],['Tab',9],['ZeroWidthSpace',0x200b],['NoBreak',0x2060]])
  NAMED.set(name,String.fromCharCode(code));
// Numeric references to 128-159 mean Windows-1252, whatever the page's encoding.
const C1 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';

export function decodeEntities(text,attribute = false) {
  if (!text.includes('&')) return text;
  return text.replace(/&(?:#(?:[xX]([0-9a-fA-F]{1,8})|([0-9]{1,9}));?|([a-zA-Z][a-zA-Z0-9]{1,31})(;?))/g,(whole,hex,dec,name,semi,offset)=>{
    if (name) {
      if (semi) return NAMED.get(name) ?? whole;
      // Legacy names work without a semicolon, including run together with
      // more letters. In a URL that would corrupt "&copy=1", so stay literal.
      if (attribute && /[=a-zA-Z0-9]/.test(text[offset+whole.length] ?? '')) return whole;
      for (let n = name.length; n > 1; n--) {
        const hit = NAMED.get(name.slice(0,n));
        if (hit && /[\u00a0-\u00ff"&<>]/.test(hit)) return attribute && n < name.length ? whole : hit+name.slice(n);
      }
      return whole;
    }
    const code = parseInt(hex ?? dec,hex ? 16 : 10);
    if (code >= 128 && code < 160) return C1[code-128];
    if (!code || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '\ufffd';
    return String.fromCodePoint(code);
  });
}

export function element(tag,attrs = {},parent = null) {
  return {tag,attrs:Object.assign(Object.create(null),attrs),children:[],parent};
}

const ATTR = /([^\s"'<>/=][^\s/>=]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>][^\s>]*))?)?/g;

// The end of a tag is the first > outside a quoted attribute value.
function tagEnd(html,from) {
  let quote = '';
  for (let i = from; i < html.length; i++) {
    const c = html[i];
    if (quote) { if (c === quote) quote = ''; }
    else if (c === '>') return i;
    else if ((c === '"' || c === "'") && /=\s*$/.test(html.slice(Math.max(from,i-8),i))) quote = c;
  }
  return -1;
}

// comments keeps comment nodes. fragment starts inside the body and keeps leading
// space, the way innerHTML does. Both matter only to scripts.
export function parseHTML(source,{maxNodes = 120000,maxDepth = 200,comments = false,fragment = false} = {}) {
  const html = source.replace(/\r\n?/g,'\n').replaceAll('\0','\ufffd');
  const root = element('html'), head = element('head',{},root), body = element('body',{},root);
  root.children.push(head,body);
  let stack = [root,head], inBody = false, count = 0, truncated = false;
  // Formatting cut off by a closing block reopens in the next one: <p><b>a<p>b
  let reopen = [];
  if (fragment) enterBody();
  const top = ()=>stack[stack.length-1];

  function enterBody() {
    if (inBody) return;
    inBody = true;
    stack = [root,body];
  }
  function add(node,foster) {
    if (++count > maxNodes) { truncated = true; return false; }
    const parent = top();
    if (foster && TABLE.has(parent.tag)) {
      let i = stack.length-1;
      while (i > 1 && stack[i].tag !== 'table') i--;
      const table = stack[i];
      if (table.tag === 'table' && table.parent) {
        node.parent = table.parent;
        table.parent.children.splice(table.parent.children.indexOf(table),0,node);
        return true;
      }
    }
    node.parent = parent;
    parent.children.push(node);
    return true;
  }
  function text(value) {
    if (!value) return;
    const blank = !/[^ \t\n\f]/.test(value);
    if (!inBody) {
      if (blank) return;
      enterBody();
    }
    const parent = top();
    if (blank && TABLE.has(parent.tag)) return;
    if (reopen.length && !blank) restore();
    const siblings = top().children, last = siblings[siblings.length-1];
    if (last && last.text !== undefined && !TABLE.has(top().tag)) last.text += value;
    else add({text:value,parent:null},true);
  }
  function restore() {
    const pending = reopen;
    reopen = [];
    for (const old of pending) {
      const copy = element(old.tag,old.attrs);
      if (!add(copy,true) || stack.length >= maxDepth) return;
      stack.push(copy);
    }
  }
  function popTo(index) {
    const lost = stack.slice(index+1).filter(node=>FORMAT.has(node.tag));
    stack.length = index;
    if (lost.length) reopen = [...reopen,...lost].slice(-8);
  }
  function find(tags,fence) {
    for (let i = stack.length-1; i > 1; i--) {
      if (tags.includes(stack[i].tag)) return i;
      if (fence?.includes(stack[i].tag) || (!fence && WALL.has(stack[i].tag))) return -1;
    }
    return -1;
  }
  function open(tag,attrs,selfClosing) {
    if (tag === 'html' || tag === 'body' || tag === 'head') {
      const target = tag === 'html' ? root : tag === 'body' ? body : head;
      for (const key in attrs) if (!(key in target.attrs)) target.attrs[key] = attrs[key];
      if (tag === 'body') enterBody();
      return;
    }
    if (!inBody && !HEAD.has(tag)) enterBody();
    if (tag === 'image') tag = 'img';
    if (CLOSES_P.has(tag)) {
      const p = find(['p']);
      if (p > 0) popTo(p);
      if (HEADINGS.has(tag) && HEADINGS.has(top().tag)) popTo(stack.length-1);
    }
    const rule = SIBLINGS[tag];
    if (rule) {
      const i = find(rule[0],rule[1]);
      if (i > 0) popTo(i);
      if (TABLE_PART.has(tag)) reopen = [];
    }
    // Style rules count on the parts of a table that its markup may leave out.
    if (tag === 'tr' && top().tag === 'table') open('tbody',{});
    else if ((tag === 'td' || tag === 'th') && ['table','tbody','thead','tfoot'].includes(top().tag)) open('tr',{});
    if (tag === 'a') {
      reopen = reopen.filter(node=>node.tag !== 'a');
      const i = find(['a']);
      if (i > 0) stack.splice(i,1);
    } else if (tag === 'button') {
      const i = find(['button'],['table','td','th','form']);
      if (i > 0) popTo(i);
    }
    // Links around blocks are common. Formatting reopens inside whatever starts.
    if (reopen.length && (FORMAT.has(tag) || VOID.has(tag))) restore();
    const node = element(tag,attrs);
    if (!add(node,!TABLE_PART.has(tag) || tag === 'input')) return;
    // Hostile nesting stays flat: anything deeper becomes a sibling, so every
    // later pass can recurse and no search of the open elements gets long.
    if (!VOID.has(tag) && !(selfClosing && inSvg()) && stack.length < maxDepth) stack.push(node);
    return node;
  }
  function inSvg() {
    return stack.some(node=>node.tag === 'svg' || node.tag === 'math');
  }
  function close(tag) {
    if (tag === 'body' || tag === 'html' || tag === 'head') {
      if (tag === 'head' && !inBody) stack = [root,head];
      return;
    }
    if (tag === 'br') { open('br',{}); return; }
    if (tag === 'p' && find(['p']) < 0) { open('p',{}); stack.pop(); return; }
    reopen = reopen.filter(node=>node.tag !== tag);
    if (FORMAT.has(tag)) {
      const i = find([tag]);
      if (i < 0) return;
      // <b><div></b> keeps the div open but ends the bold after it.
      if (stack.slice(i+1).some(node=>!FORMAT.has(node.tag) && node.tag !== 'span')) stack.splice(i,1);
      else popTo(i);
      return;
    }
    const tags = HEADINGS.has(tag) ? [...HEADINGS] : [tag];
    const i = TABLE_PART.has(tag) || tag === 'table' ? find(tags,tag === 'table' ? [] : ['table']) : find(tags);
    if (i > 0) {
      popTo(i);
      if (TABLE_PART.has(tag) || tag === 'table') reopen = [];
    }
  }

  let pos = 0;
  while (pos < html.length && !truncated) {
    let lt = html.indexOf('<',pos);
    if (lt < 0) lt = html.length;
    if (lt > pos) text(decodeEntities(html.slice(pos,lt)));
    if (lt === html.length) break;
    const next = html[lt+1] ?? '';
    if (next === '!') {
      if (html.startsWith('<!--',lt)) {
        const end = html.indexOf('-->',lt+4);
        if (comments && inBody) add({comment:html.slice(lt+4,end < 0 ? html.length : end),parent:null});
        pos = html.startsWith('<!-->',lt) ? lt+5 : end < 0 ? html.length : end+3;
      } else if (html.startsWith('<![CDATA[',lt) && inSvg()) {
        const end = html.indexOf(']]>',lt);
        text(html.slice(lt+9,end < 0 ? html.length : end));
        pos = end < 0 ? html.length : end+3;
      } else {
        const end = html.indexOf('>',lt);
        if (comments && inBody && !/^<!doctype/i.test(html.slice(lt,lt+9))) add({comment:html.slice(lt+2,end < 0 ? html.length : end),parent:null});
        pos = end < 0 ? html.length : end+1;
      }
      continue;
    }
    if (next === '?') {
      // Template engines use these as markers. They count as comments.
      const end = html.indexOf('>',lt);
      if (comments && inBody) add({comment:html.slice(lt+1,end < 0 ? html.length : end),parent:null});
      pos = end < 0 ? html.length : end+1;
      continue;
    }
    const closing = next === '/';
    const name = /^[a-zA-Z][^\s/>]*/.exec(html.slice(lt+(closing ? 2 : 1),lt+80))?.[0];
    if (!name) {
      if (closing) {
        const end = html.indexOf('>',lt);
        pos = end < 0 ? html.length : end+1;
      } else { text('<'); pos = lt+1; }
      continue;
    }
    const start = lt+(closing ? 2 : 1)+name.length, end = tagEnd(html,start);
    if (end < 0) break;
    pos = end+1;
    const tag = name.toLowerCase();
    if (closing) { close(tag); continue; }
    const attrs = Object.create(null), inside = html.slice(start,end);
    if (/\S/.test(inside)) {
      ATTR.lastIndex = 0;
      for (let m; (m = ATTR.exec(inside));) {
        const key = m[1].toLowerCase();
        if (!(key in attrs)) attrs[key] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '',true);
      }
    }
    const node = open(tag,attrs,inside.endsWith('/'));
    if (RAW.has(tag) && node && !(tag === 'title' && inSvg())) {
      const until = tag === 'plaintext' ? -1 : html.slice(pos).search(new RegExp('</'+tag+'(?=[\\s/>])','i'));
      let raw = html.slice(pos,until < 0 ? html.length : pos+until);
      if (tag === 'textarea' && raw[0] === '\n') raw = raw.slice(1);
      if (raw) node.children.push({text:DECODED.has(tag) ? decodeEntities(raw) : raw,parent:node});
      if (top() === node) stack.pop();
      if (until < 0) break;
      const close = html.indexOf('>',pos+until);
      pos = close < 0 ? html.length : close+1;
    } else if (node && (tag === 'pre' || tag === 'listing') && html[pos] === '\n') pos++;
  }
  return {root,head,body,truncated};
}

/** Depth-first, parents first. Return false from the visitor to skip children. */
export function walk(node,visit) {
  const stack = [node];
  while (stack.length) {
    const next = stack.pop();
    if (visit(next) === false || !next.children) continue;
    for (let i = next.children.length-1; i >= 0; i--) stack.push(next.children[i]);
  }
}

export function textContent(node) {
  if (node.text !== undefined) return node.text;
  let out = '';
  walk(node,n=>{ if (n.text !== undefined) out += n.text; else if (n.tag === 'script' || n.tag === 'style') return false; });
  return out;
}

export const escapeHTML = s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
