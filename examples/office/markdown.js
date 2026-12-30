// Markdown to editable blocks and back. A block the user never touched is
// written exactly as it was read, so opening and saving a file changes nothing.
//
// A block is {type, chars, marks, ...}. `chars` holds code points. `marks` holds
// one integer per character: style bits plus a link index in the upper bits.

export const BOLD = 1, ITALIC = 2, STRIKE = 4, CODE = 8;
const STYLE = 15, LINK = 16;
export const linkOf = mark => mark >> 4;
export const withLink = (mark, index) => (mark & STYLE) | index*LINK;

export const lists = new Set(['ul','ol','todo']);
export const verbatim = new Set(['code','raw']);

export function block(type, text = '', extra = {}) {
  const chars = [...text];
  return {type, chars, marks:chars.map(() => 0), ...extra};
}
export const textOf = b => b.chars.join('');

const space = ch => ch === undefined || /\s/.test(ch);
const punct = ch => ch !== undefined && /[\p{P}\p{S}]/u.test(ch);

function matching(cps, from, open, close) {
  let depth = 0;
  for (let i = from; i < cps.length; i++) {
    if (cps[i] === '\\') i++;
    else if (cps[i] === open) depth++;
    else if (cps[i] === close && --depth === 0) return i;
  }
  return -1;
}

/** Parse inline styles. New link targets are appended to `links`. */
export function parseInline(text, links) {
  const cps = [...text], tokens = [];
  const put = (ch, mark = 0) => tokens.push({ch,mark});
  for (let i = 0; i < cps.length; i++) {
    const ch = cps[i];
    if (ch === '\\' && /[!-/:-@[-`{-~]/.test(cps[i+1] ?? '')) { put(cps[++i]); continue; }
    if (ch === '`') {
      let n = 1;
      while (cps[i+n] === '`') n++;
      let end = -1;
      for (let j = i+n; j < cps.length; j++) {
        if (cps[j] !== '`') continue;
        let m = 1;
        while (cps[j+m] === '`') m++;
        if (m === n) { end = j; break; }
        j += m-1;
      }
      if (end < 0) { for (let k = 0; k < n; k++) put('`'); i += n-1; continue; }
      let inner = cps.slice(i+n,end);
      if (inner.length > 2 && inner[0] === ' ' && inner.at(-1) === ' ' && inner.some(c => c !== ' ')) inner = inner.slice(1,-1);
      for (const c of inner) put(c,CODE);
      i = end+n-1;
      continue;
    }
    // Images and automatic links stay literal. Nothing here can display them.
    if (ch === '<') {
      const end = cps.indexOf('>',i);
      if (end > 0 && /^<[a-z/!][^<>]*>$/i.test(cps.slice(i,end+1).join(''))) {
        for (; i <= end; i++) put(cps[i]);
        i--;
        continue;
      }
    }
    if (ch === '[' || (ch === '!' && cps[i+1] === '[')) {
      const at = ch === '!' ? i+1 : i, close = matching(cps,at,'[',']');
      const end = close > at && cps[close+1] === '(' ? matching(cps,close+1,'(',')') : -1;
      const target = end > 0 ? cps.slice(close+2,end).join('') : '';
      if (end > 0 && ch === '!') {
        for (; i <= end; i++) put(cps[i]);
        i--;
        continue;
      }
      if (target && close > at+1) {
        let index = links.indexOf(target);
        if (index < 1) index = links.push(target)-1;
        const label = parseInline(cps.slice(at+1,close).join(''),links);
        label.chars.forEach((c,k) => put(c,linkOf(label.marks[k]) ? label.marks[k] : withLink(label.marks[k],index)));
        i = end;
        continue;
      }
    }
    if (ch === '*' || ch === '_' || ch === '~') {
      let n = 1;
      while (cps[i+n] === ch) n++;
      const before = cps[i-1], after = cps[i+n];
      const left = !space(after) && (!punct(after) || space(before) || punct(before));
      const right = !space(before) && (!punct(before) || space(after) || punct(after));
      tokens.push({run:ch, n, size:n,
        open:ch === '_' ? left && (!right || punct(before)) : left,
        close:ch === '_' ? right && (!left || punct(after)) : right});
      i += n-1;
      continue;
    }
    put(ch);
  }
  for (let c = 0; c < tokens.length; c++) {
    const closer = tokens[c];
    if (!closer.run || !closer.close) continue;
    for (let o = c-1; o >= 0 && closer.n > 0; o--) {
      const opener = tokens[o];
      if (opener.run !== closer.run || !opener.open || !opener.n) continue;
      if (closer.run === '~' ? opener.n !== 2 || closer.n !== 2
        : (opener.close || closer.open) && (opener.size+closer.size)%3 === 0 && (opener.size%3 || closer.size%3)) continue;
      const use = opener.n > 1 && closer.n > 1 ? 2 : 1;
      const bit = closer.run === '~' ? STRIKE : use === 2 ? BOLD : ITALIC;
      for (let k = o+1; k < c; k++) {
        if (tokens[k].run) {
          // An unmatched run inside a pair is ordinary text.
          tokens[k].mark = (tokens[k].mark ?? 0) | bit;
          tokens[k].open = tokens[k].close = false;
        } else tokens[k].mark |= bit;
      }
      opener.n -= use;
      closer.n -= use;
      opener.mark = opener.mark ?? 0;
      o++; // the same opener may still have delimiters left
    }
  }
  const chars = [], marks = [];
  for (const token of tokens) {
    const count = token.run ? token.n : 1;
    for (let k = 0; k < count; k++) {
      chars.push(token.run ?? token.ch);
      marks.push(token.mark ?? 0);
    }
  }
  return {chars,marks};
}

// Emphasis cannot begin or end on a space in Markdown. Move it to the words.
function tidy({chars,marks}) {
  const next = [...marks];
  for (const bit of [BOLD,ITALIC,STRIKE]) {
    for (let i = 0; i < chars.length; i++) {
      if (!(next[i] & bit) || (i && next[i-1] & bit)) continue;
      let end = i;
      while (end < chars.length && next[end] & bit) end++;
      for (let a = i; a < end && space(chars[a]); a++) next[a] &= ~bit;
      for (let b = end-1; b >= i && space(chars[b]); b--) next[b] &= ~bit;
      i = end-1;
    }
  }
  return next;
}

function inlineText({chars,marks}, links, {escape,em}) {
  let out = '';
  const stack = [];
  const token = bit => bit === BOLD ? '**' : bit === ITALIC ? em : '~~';
  let link = 0;
  const closeTo = depth => { while (stack.length > depth) out += token(stack.pop()); };
  for (let i = 0; i < chars.length;) {
    const mark = marks[i], target = linkOf(mark);
    if (target !== link) {
      closeTo(0);
      if (link) out += `](${links[link]})`;
      if (target) out += '[';
      link = target;
    }
    const keep = stack.findIndex(bit => !(mark & bit));
    if (keep >= 0) closeTo(keep);
    // Open the style that lasts longest first, so the pairs nest.
    const wanted = [BOLD,ITALIC,STRIKE].filter(bit => mark & bit && !stack.includes(bit)).map(bit => {
      let end = i;
      while (end < chars.length && marks[end] & bit && linkOf(marks[end]) === target) end++;
      return {bit,end};
    }).sort((a,b) => b.end-a.end);
    for (const {bit} of wanted) { stack.push(bit); out += token(bit); }
    let end = i+1;
    while (end < chars.length && marks[end] === mark) end++;
    const run = chars.slice(i,end).join('');
    if (mark & CODE) {
      const ticks = '`'.repeat(1+Math.max(0,...[...run.matchAll(/`+/g)].map(m => m[0].length)));
      const pad = /^`|`$|^ .* $/.test(run) ? ' ' : '';
      out += ticks+pad+run+pad+ticks;
    } else out += escape ? run.replace(/[\\`*_[\]~<]/g,'\\$&') : run;
    i = end;
  }
  closeTo(0);
  if (link) out += `](${links[link]})`;
  return out;
}

const fence = b => '`'.repeat(Math.max(3,1+Math.max(0,...[...textOf(b).matchAll(/^\s*(`+)/gm)].map(m => m[1].length))));

function wrap(b, text, number) {
  const inner = text.split('\n').join('\\\n');
  switch (b.type) {
    case 'h': return '#'.repeat(b.level)+' '+inner.replaceAll('\\\n',' ');
    case 'quote': return inner.split('\n').map(line => '> '+line).join('\n');
    case 'ul': return '- '+inner.replaceAll('\n','\n  ');
    case 'todo': return (b.checked ? '- [x] ' : '- [ ] ')+inner.replaceAll('\n','\n  ');
    case 'ol': return number+'. '+inner.replaceAll('\n','\n   ');
    default: return inner;
  }
}

const sameText = (a, b) => a.chars.length === b.chars.length && a.chars.every((c,i) => c === b.chars[i]);

function blockText(b, links, number) {
  if (b.type === 'hr') return '---';
  if (b.type === 'raw') return textOf(b);
  if (b.type === 'code') return fence(b)+(b.lang ?? '')+'\n'+(b.chars.length ? textOf(b)+'\n' : '')+fence(b);
  // Leading and trailing blanks have no meaning in Markdown.
  let from = 0, to = b.chars.length;
  while (from < to && space(b.chars[from])) from++;
  while (to > from && space(b.chars[to-1])) to--;
  const clean = {...b, chars:b.chars.slice(from,to), marks:b.marks.slice(from,to)};
  if (b.type === 'h') clean.chars = clean.chars.map(c => c === '\n' ? ' ' : c);
  clean.marks = tidy(clean);
  let fallback;
  for (const options of [{em:'*'},{em:'_'},{em:'*',escape:true},{em:'_',escape:true},{plain:true,escape:true}]) {
    let inner = inlineText(options.plain ? {...clean,marks:clean.marks.map(() => 0)} : clean,links,options);
    if (options.escape) inner = inner.split('\n').map(line => line
      .replace(/^([#>+\-=|:])/,'\\$1').replace(/^(\d+)([.)])/,'$1\\$2')).join('\n').replace(/^\t+| +$/g,'');
    const text = wrap(clean,inner,number), table = [...links];
    const [again,...rest] = parse(text,{links:table}).blocks;
    if (!again || rest.length || again.type !== b.type || !sameText(again,clean)) continue;
    const same = again.marks.every((m,i) => (m & STYLE) === (clean.marks[i] & STYLE) &&
      table[linkOf(m)] === links[linkOf(clean.marks[i])]);
    if (same) return text;
    fallback ??= text;
  }
  // Text always survives, even where Markdown cannot express a style.
  return fallback ?? wrap(clean,textOf(clean),number);
}

const listItem = /^(\s*)([-*+]|\d{1,9}[.)])(?:(\s+)(.*)|$)/;
const rule = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const opens = line => /^ {0,3}(#{1,6}(\s|$)|>|```|~~~|\||<[a-z/!])/i.test(line) || rule.test(line) || listItem.test(line);

/** Parse a document. Unsupported Markdown becomes a verbatim `raw` block. */
export function parse(source, {links = [''], plain = false} = {}) {
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source.replace(/\r\n?/g,'\n').split('\n');
  const final = lines.length > 1 && lines.at(-1) === '';
  if (final) lines.pop();
  if (plain) return {blocks:lines.map(line => block('p',line)),links,eol,final:final || source === ''};
  const blocks = [];
  let gap = [], i = 0;
  const add = (from, to, b) => {
    b.src = lines.slice(from,to).join('\n');
    b.before = gap;
    b.follows = blocks.at(-1)?.type;
    gap = [];
    blocks.push(b);
    i = to;
  };
  const rich = (type, text, extra) => ({type,...parseInline(text,links),...extra});
  const raw = (from, to) => add(from,to,block('raw',lines.slice(from,to).join('\n')));
  // Join soft line breaks. A trailing backslash or two spaces breaks the line.
  const join = parts => parts.map((line,k) => k === parts.length-1 ? line.trimEnd() :
    /\\$/.test(line) ? line.slice(0,-1).trimEnd()+'\n' : / {2,}$/.test(line) ? line.trimEnd()+'\n' : line.trimEnd()+' ').join('');

  if (lines[0] === '---') {
    const end = lines.indexOf('---',1);
    if (end > 0 && /^[\w-]+\s*:/.test(lines[1])) raw(0,end+1);
  }
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { gap.push(line); i++; continue; }
    let m, end = i+1;
    if ((m = /^( {0,3})(`{3,}|~{3,})\s*([^`]*)$/.exec(line))) {
      const close = new RegExp('^ {0,3}'+m[2][0]+'{'+m[2].length+',}\\s*$');
      while (end < lines.length && !close.test(lines[end])) end++;
      if (end === lines.length || m[1]) raw(i,Math.min(lines.length,end+1));
      else add(i,end+1,block('code',lines.slice(i+1,end).join('\n'),{lang:m[3].trim()}));
      continue;
    }
    if ((m = /^ {0,3}(#{1,6})(?:\s+(.*?))?(?:\s+#+)?\s*$/.exec(line))) {
      add(i,i+1,rich('h',m[2] ?? '',{level:m[1].length}));
      continue;
    }
    if (rule.test(line)) { add(i,i+1,block('hr')); continue; }
    if (/^ {0,3}(\||<[a-z/!]|\[[^\]]+\]:)/i.test(line)) {
      while (end < lines.length && lines[end].trim()) end++;
      raw(i,end);
      continue;
    }
    if (/^ {0,3}>/.test(line)) {
      const inner = [line.replace(/^ {0,3}> ?/,'')];
      if (!inner[0].trim()) { gap.push(line); i++; continue; }
      while (end < lines.length && /^ {0,3}>/.test(lines[end])) {
        const text = lines[end].replace(/^ {0,3}> ?/,'');
        if (!text.trim()) break;
        inner.push(text);
        end++;
      }
      if (inner.some(text => opens(text) || /^\s{4}/.test(text))) {
        while (end < lines.length && /^ {0,3}>/.test(lines[end])) end++;
        raw(i,end);
      } else add(i,end,rich('quote',join(inner)));
      continue;
    }
    const prior = blocks.at(-1), inList = prior && lists.has(prior.type);
    if ((m = listItem.exec(line)) && (inList || m[1].length < 4)) {
      const [,pad,sign,,text = ''] = m;
      const width = pad.replaceAll('\t','    ').length;
      const parts = [text];
      while (end < lines.length && lines[end].trim() && !opens(lines[end]) && (/^\s/.test(lines[end]) || text)) parts.push(lines[end++].trimStart());
      // Depth follows the actual indentation of the items above.
      let indent = 0;
      if (width) for (let k = blocks.length-1; k >= 0 && lists.has(blocks[k].type); k--) {
        if (blocks[k].column < width) { indent = blocks[k].indent+1; break; }
        if (blocks[k].column === width) { indent = blocks[k].indent; break; }
      }
      const task = /^\[([ xX])\](?:\s+(.*)|$)/s.exec(join(parts));
      const extra = {indent, column:width};
      if (/\d/.test(sign)) add(i,end,rich('ol',join(parts),{...extra,start:parseInt(sign,10)}));
      else if (task) add(i,end,rich('todo',task[2] ?? '',{...extra,checked:task[1] !== ' '}));
      else add(i,end,rich('ul',join(parts),extra));
      continue;
    }
    if (/^( {4}|\t)/.test(line)) {
      while (end < lines.length && lines[end].trim() && /^( {2}|\t)/.test(lines[end])) end++;
      raw(i,end);
      continue;
    }
    while (end < lines.length && lines[end].trim() && !/^ {0,3}(=+|-+)\s*$/.test(lines[end]) && !opens(lines[end])) end++;
    const under = /^ {0,3}(=+|-+)\s*$/.exec(lines[end] ?? '');
    const text = join(lines.slice(i,end).map(part => part.trimStart()));
    if (under) add(i,end+1,rich('h',text.replaceAll('\n',' '),{level:under[1][0] === '=' ? 1 : 2}));
    else add(i,end,rich('p',text));
  }
  if (!blocks.length) blocks.push(block('p'));
  return {blocks,links,eol,final:final || source === '',tail:source === '' ? [] : gap};
}

const needsGap = (a, b) => !(lists.has(a.type) && lists.has(b.type)) &&
  !(['h','hr','code'].includes(a.type) || ['h','code'].includes(b.type));

/** The visible number of each ordered item. */
export function numbers(blocks) {
  const counts = [], out = [];
  blocks.forEach((b,i) => {
    if (!lists.has(b.type)) { counts.length = 0; return; }
    const depth = b.indent ?? 0;
    counts.length = Math.min(counts.length,depth+1);
    if (b.type !== 'ol') { counts[depth] = undefined; return; }
    out[i] = counts[depth] = counts[depth] === undefined ? b.start ?? 1 : counts[depth]+1;
  });
  return out;
}

export function serialize({blocks,links,eol = '\n',final = true,tail = []}, {plain = false} = {}) {
  if (plain) return blocks.map(textOf).join(eol)+(final && blocks.some(b => b.chars.length) ? eol : '');
  const out = [], order = numbers(blocks);
  // Number a whole list again once any of its items was edited.
  const fresh = new Set();
  for (let i = 0; i < blocks.length; i++) {
    const from = i;
    while (i < blocks.length && lists.has(blocks[i].type)) i++;
    const run = blocks.slice(from,i);
    if (run.some(b => b.type === 'ol' && b.src === undefined)) run.forEach(b => fresh.add(b));
  }
  const joined = (a,b) => lists.has(a.type) && lists.has(b.type) && ((a.type === 'ol') === (b.type === 'ol') || (a.indent ?? 0) > 0 || (b.indent ?? 0) > 0);
  let previous, columns = [];
  blocks.forEach((b,i) => {
    if (!b.chars.length && b.type === 'p') return;
    let text = b.src;
    if (text === undefined) {
      text = blockText(b,links,order[i] ?? 1);
      // A nested item starts under the text of its parent.
      const pad = ' '.repeat(lists.has(b.type) && b.indent ? columns[b.indent-1] ?? 2*b.indent : 0);
      if (pad) text = pad+text.replaceAll('\n','\n'+pad);
    } else if (b.type === 'ol' && fresh.has(b)) text = text.replace(/^(\s*)\d+/,'$1'+order[i]);
    if (lists.has(b.type)) {
      columns.length = Math.min(columns.length,b.indent ?? 0);
      columns[b.indent ?? 0] = /^\s*(?:[-*+]|\d+[.)])\s?/.exec(text)[0].length;
    } else columns = [];
    const before = b.before?.filter(line => !line.trim() || (previous?.type === 'quote' && b.type === 'quote'));
    if (previous) {
      if (before?.length) out.push(...before);
      else if (b.src === undefined ? !joined(previous,b) :
        needsGap(previous,b) && b.follows !== previous.type) out.push('');
    } else if (b.before) out.push(...b.before);
    out.push(...text.split('\n'));
    previous = b;
  });
  out.push(...tail);
  return out.length ? out.join(eol)+(final ? eol : '') : '';
}
