// CSS parsing and selector matching. Style resolution lives in style.js.

/** Split on a separator that is not inside brackets or quotes. */
export function split(value,separator) {
  const out = [];
  let depth = 0, quote = '', start = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; }
    else if (c === '"' || c === "'") quote = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (!depth && (separator === ' ' ? /\s/.test(c) : c === separator)) {
      if (i > start) out.push(value.slice(start,i));
      start = i+1;
    }
  }
  if (start < value.length) out.push(value.slice(start));
  return separator === ' ' ? out : out.map(s=>s.trim());
}

const unescape = s=>s.includes('\\') ? s.replace(/\\(?:([0-9a-fA-F]{1,6})\s?|(.))/gs,(_,hex,ch)=>{
  const code = parseInt(hex,16);
  return hex ? code && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '\ufffd' : ch;
}) : s;
export {unescape as unescapeCSS};

const IDENT = '(?:[-\\w\\u0080-\\uffff]|\\\\(?:[0-9a-fA-F]{1,6}\\s?|[^\\n]))+';
const PART = new RegExp('(\\*|'+IDENT+')|#('+IDENT+')|\\.('+IDENT+')|\\[\\s*('+IDENT+')\\s*(?:([~|^$*]?=)\\s*("[^"]*"|\'[^\']*\'|[^\\]\\s]+)\\s*([iIsS])?\\s*)?\\]|(::?)('+IDENT+')','y');
const NEVER = new Set(['hover','active','focus','focus-visible','focus-within','visited','target','fullscreen','modal','popover-open','autofill','invalid','user-invalid','indeterminate','-webkit-autofill','current','playing']);

function nth(text) {
  const s = text.trim().toLowerCase().split(/\s+of\s+/)[0].replace(/\s+/g,'');
  if (s === 'odd') return [2,1];
  if (s === 'even') return [2,0];
  const m = /^([+-]?\d*)n([+-]\d+)?$/.exec(s);
  if (m) return [m[1] === '' || m[1] === '+' ? 1 : m[1] === '-' ? -1 : +m[1],+(m[2] ?? 0)];
  return /^[+-]?\d+$/.test(s) ? [0,+s] : undefined;
}
const step = ([a,b],i)=>a ? (i-b)/a >= 0 && (i-b)%a === 0 : i === b;

// One compound, such as a.menu[href]:first-child. Undefined means unsupported,
// which drops the rule as the standard requires.
function compound(text) {
  const out = {tests:[],spec:0};
  let i = 0;
  while (i < text.length) {
    PART.lastIndex = i;
    const m = PART.exec(text);
    if (!m) return;
    i = PART.lastIndex;
    if (m[1]) { if (m[1] !== '*') { out.tag = unescape(m[1]).toLowerCase(); out.spec++; } }
    else if (m[2]) { out.id = unescape(m[2]); out.spec += 1e6; }
    else if (m[3]) { (out.classes ??= []).push(unescape(m[3])); out.spec += 1e3; }
    else if (m[4]) {
      const name = unescape(m[4]).toLowerCase(), op = m[5], fold = /i/i.test(m[7] ?? '');
      let want = m[6] === undefined ? '' : unescape(/^["']/.test(m[6]) ? m[6].slice(1,-1) : m[6]);
      if (fold) want = want.toLowerCase();
      out.spec += 1e3;
      out.tests.push(node=>{
        let have = node.attrs[name];
        if (have === undefined || !op) return have !== undefined;
        if (fold) have = have.toLowerCase();
        return op === '=' ? have === want : op === '~=' ? have.split(/\s+/).includes(want)
          : op === '|=' ? have === want || have.startsWith(want+'-') : !want ? false
          : op === '^=' ? have.startsWith(want) : op === '$=' ? have.endsWith(want) : have.includes(want);
      });
    } else {
      const name = m[9].toLowerCase();
      let arg;
      if (text[i] === '(') {
        let depth = 1, j = i+1;
        for (; j < text.length && depth; j++) if (text[j] === '(') depth++; else if (text[j] === ')') depth--;
        if (depth) return;
        arg = text.slice(i+1,j-1);
        i = j;
      }
      if (name === 'before' || name === 'after') { out.pseudo = name; out.spec++; continue; }
      if (m[8] === '::' || NEVER.has(name)) { out.never = true; out.spec += 1e3; continue; }
      if (['not','is','where','matches','-webkit-any','-moz-any','has'].includes(name)) {
        if (name === 'has') return;
        const list = split(arg ?? '',',').map(compileSelector);
        if (name === 'not' && list.some(s=>!s)) return;
        const usable = list.filter(Boolean);
        if (name !== 'where') out.spec += Math.max(0,...usable.map(s=>s.spec));
        out.tests.push(name === 'not' ? node=>!usable.some(s=>matches(node,s)) : node=>usable.some(s=>matches(node,s)));
        continue;
      }
      out.spec += 1e3;
      if (name === 'host' || name === 'host-context') {
        out.host = true;
        const own = arg && compileSelector(arg);
        if (arg && !own) return;
        out.tests.push(n=>n.hosts !== undefined && (!own || matches(n,own)));
        continue;
      }
      const at = {
        'first-child':n=>n.index === 1, 'last-child':n=>n.index === n.count, 'only-child':n=>n.count === 1,
        'first-of-type':n=>n.typeIndex === 1, 'last-of-type':n=>n.typeIndex === n.typeCount, 'only-of-type':n=>n.typeCount === 1,
        root:n=>n.tag === 'html', empty:n=>!n.children.length,
        link:n=>n.tag === 'a' && n.attrs.href !== undefined, 'any-link':n=>n.tag === 'a' && n.attrs.href !== undefined,
        checked:n=>n.attrs.checked !== undefined || n.attrs.selected !== undefined,
        disabled:n=>n.attrs.disabled !== undefined, enabled:n=>n.attrs.disabled === undefined,
        required:n=>n.attrs.required !== undefined, optional:n=>n.attrs.required === undefined,
        open:n=>n.attrs.open !== undefined, defined:()=>true, valid:()=>true,
        'placeholder-shown':n=>n.attrs.placeholder !== undefined && !n.attrs.value,
      }[name];
      if (at) out.tests.push(at);
      else if (/^nth-(last-)?(child|of-type)$/.test(name)) {
        const ab = nth(arg ?? '');
        if (!ab) return;
        const last = name.includes('last'), type = name.endsWith('type');
        out.tests.push(n=>{ const i = type ? n.typeIndex : n.index, c = type ? n.typeCount : n.count; return step(ab,last ? c-i+1 : i); });
      } else if (name === 'lang') out.tests.push(()=>false);
      else return;
    }
  }
  return out;
}

export function compileSelector(text) {
  const made = compile(text);
  if (made) made.text = text;
  return made;
}
function compile(text) {
  const parts = [];
  let depth = 0, quote = '', start = 0, comb = '', spec = 0;
  const s = text.trim();
  if (!s || s.length > 1000) return;
  const push = end=>{
    const piece = s.slice(start,end);
    if (!piece) return true;
    const c = compound(piece);
    if (!c) return false;
    c.comb = comb;
    spec += c.spec;
    parts.push(c);
    return true;
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') { i++; continue; }
    if (quote) { if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (!depth && /[\s>+~]/.test(c)) {
      if (!push(i)) return;
      let j = i;
      while (/[\s>+~]/.test(s[j] ?? '')) j++;
      comb = s.slice(i,j).trim() || ' ';
      if (comb.length > 1) return;
      start = j;
      i = j-1;
    }
  }
  if (!push(s.length) || !parts.length) return;
  parts.reverse();
  if (parts.slice(1).some(p=>p.pseudo) || parts.some(p=>p.never)) return parts.some(p=>p.never) ? {parts,spec,never:true} : undefined;
  return {parts,spec,pseudo:parts[0].pseudo};
}

function fits(node,c) {
  if (c.tag && node.tag !== c.tag) return false;
  if (c.id && node.attrs.id !== c.id) return false;
  if (c.classes) for (const name of c.classes) if (!node.classes?.has(name)) return false;
  for (const test of c.tests) if (!test(node)) return false;
  return true;
}
function chain(node,parts,i) {
  if (i === parts.length) return true;
  const c = parts[i];
  switch (parts[i-1].comb) {
    case '>': return !!node.parent && fits(node.parent,c) && chain(node.parent,parts,i+1);
    case '+': return !!node.prev && fits(node.prev,c) && chain(node.prev,parts,i+1);
    case '~': for (let n = node.prev; n; n = n.prev) if (fits(n,c) && chain(n,parts,i+1)) return true; return false;
    default: for (let n = node.parent; n; n = n.parent) if (fits(n,c) && chain(n,parts,i+1)) return true; return false;
  }
}
export function matches(node,selector) {
  return !selector.never && fits(node,selector.parts[0]) && chain(node,selector.parts,1);
}

/** env: {width,height} in CSS pixels and dark. */
export function mediaMatches(query,env) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (q.length > 1000) return false;
  return split(q,',').some(one=>{
    let s = one.trim(), negate = false;
    if (/^not\s/.test(s)) { negate = true; s = s.slice(4); }
    const any = / or /.test(s);
    const terms = s.replace(/^only\s+/,'').split(any ? /\s+or\s+/ : /\s+and\s+/).map(t=>feature(t.trim(),env));
    return (any ? terms.some(Boolean) : terms.every(Boolean)) !== negate;
  });
}
function feature(term,env) {
  if (/^(all|screen)$/.test(term)) return true;
  if (/^[a-z-]+$/.test(term)) return false;
  const not = /^not\s*(\(.*\))$/.exec(term);
  if (not) return !feature(not[1],env);
  if (!term.startsWith('(') || !term.endsWith(')')) return false;
  const inner = term.slice(1,-1).trim();
  if (inner.startsWith('(')) return mediaMatches(inner,env);
  const px = v=>{ const m = /^(-?[\d.]+)(px|em|rem)?$/.exec(v.trim()); return m ? +m[1]*(m[2] === 'em' || m[2] === 'rem' ? 16 : 1) : NaN; };
  const range = /^(?:([\d.a-z]+)\s*(<=?)\s*)?(width|height)\s*(?:(<=?|>=?)\s*([\d.a-z]+))?$/.exec(inner);
  if (range && (range[2] || range[4])) {
    const size = env[range[3]];
    const test = (a,op,b)=>op === '<' ? a < b : op === '<=' ? a <= b : op === '>' ? a > b : a >= b;
    return (!range[2] || test(px(range[1]),range[2],size)) && (!range[4] || test(size,range[4],px(range[5])));
  }
  const [name,value] = inner.split(':').map(x=>x.trim());
  switch (name) {
    case 'min-width': return env.width >= px(value);
    case 'max-width': return env.width <= px(value);
    case 'min-height': return env.height >= px(value);
    case 'max-height': return env.height <= px(value);
    case 'orientation': return value === (env.width >= env.height ? 'landscape' : 'portrait');
    case 'prefers-color-scheme': return value === (env.dark ? 'dark' : 'light');
    case 'prefers-reduced-motion': return value !== 'no-preference';
    case 'hover': case 'any-hover': return value === 'none';
    case 'pointer': case 'any-pointer': return value === 'fine';
    case 'color': case 'width': return true;
    default: return false;
  }
}

export function parseDeclarations(text) {
  const out = [];
  for (const item of split(text,';')) {
    const colon = item.indexOf(':');
    if (colon < 1) continue;
    let name = item.slice(0,colon).trim(), value = item.slice(colon+1).trim();
    if (!name.startsWith('--')) name = name.toLowerCase();
    const important = /!\s*important$/i.test(value);
    if (important) value = value.replace(/\s*!\s*important$/i,'');
    if (value || name.startsWith('--')) out.push([name,value,important]);
  }
  return out;
}

/** Rules in source order. Keeps layer order so later code can sort once. */
export function parseCSS(source,env,{maxRules = 40000} = {}) {
  const css = source.replace(/\/\*[^]*?(?:\*\/|$)/g,' ').replace(/<!--|-->/g,' ');
  const rules = [], imports = [], layers = new Map();
  let pos = 0;

  // Returns where the prelude stops: at ; or { or } outside quotes and brackets.
  function scan(from) {
    let quote = '', depth = 0;
    for (let i = from; i < css.length; i++) {
      const c = css[i];
      if (c === '\\') i++;
      else if (quote) { if (c === quote || c === '\n') quote = ''; }
      else if (c === '"' || c === "'") quote = c;
      else if (c === '(') depth++;
      else if (c === ')') depth = Math.max(0,depth-1);
      else if (c === '{' || c === '}' || (c === ';' && !depth)) return i;
    }
    return css.length;
  }
  function skip() {
    let depth = 1;
    while (pos < css.length && depth) {
      pos = scan(pos);
      if (css[pos] === '{') depth++;
      else if (css[pos] === '}') depth--;
      pos++;
    }
  }
  function layer(name) {
    if (!layers.has(name)) layers.set(name,layers.size);
    return layers.get(name);
  }
  function emit(selectors,declarations,level) {
    if (declarations.length && selectors.length && rules.length < maxRules) rules.push({selectors,declarations,layer:level});
  }
  let inside = 0;
  function atRule(prelude,level,nested,body) {
    const m = /^@([\w-]+)\s*([^]*)$/.exec(prelude);
    const name = m?.[1].toLowerCase(), rest = m?.[2].trim() ?? '';
    if (name === 'media' ? mediaMatches(rest,env) : name === 'supports' ? !/^not\b|selector\(/i.test(rest) : name === 'layer') {
      const inner = name === 'layer' ? layer(rest || '#'+layers.size) : level;
      if (++inside > 20) skip();
      else if (nested) body(nested,inner);
      else block(inner,true);
      inside--;
    } else skip();
  }
  function block(level,closes) {
    while (pos < css.length && rules.length < maxRules) {
      const end = scan(pos), prelude = css.slice(pos,end).trim(), c = css[end];
      pos = end+1;
      if (c === '}') { if (closes) return; continue; }
      if (c === undefined) return;
      if (c === ';') {
        const url = /^@import\s+(?:url\(\s*)?["']?([^"')\s]+)["']?\s*\)?\s*([^]*)$/i.exec(prelude);
        if (url && !rules.length && mediaMatches(url[2].replace(/layer(\([^)]*\))?|supports\([^)]*\)/g,''),env)) imports.push(unescape(url[1]));
        const order = /^@layer\s+([^]*)$/i.exec(prelude);
        if (order) for (const name of split(order[1],',')) layer(name);
        continue;
      }
      if (prelude[0] === '@') atRule(prelude,level);
      else body(split(prelude,','),level);
    }
  }
  // Declarations, with nested rules resolved against their parents.
  function body(parents,level,depth = 0) {
    const own = [];
    while (pos < css.length) {
      const end = scan(pos), chunk = css.slice(pos,end), c = css[end];
      pos = end+1;
      if (c !== '{') {
        own.push(...parseDeclarations(chunk));
        if (c === ';') continue;
        break;
      }
      const prelude = chunk.trim();
      if (depth > 8) skip();
      else if (prelude[0] === '@') atRule(prelude,level,parents,(p,l)=>body(p,l,depth+1));
      else {
        const nested = [];
        for (const child of split(prelude,',')) for (const parent of parents) {
          if (nested.length < 64) nested.push(child.includes('&') ? child.replaceAll('&',parents.length > 1 || /\s/.test(parent) ? ':is('+parent+')' : parent) : parent+' '+child);
        }
        body(nested,level,depth+1);
      }
    }
    emit(parents.map(compileSelector).filter(s=>s && !s.never),own,level);
  }
  block(undefined,false);
  return {rules,imports};
}
