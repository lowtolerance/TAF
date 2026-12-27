import { createElement as h } from './node.js';
import { createTheme } from './theme.js';
import { draw } from './draw.js';
import { Screen, REVERSE, UNDERLINE, BOLD } from '../term/screen.js';
import { measure } from '../term/measure.js';
import { createDocument } from './document.js';
import { FocusScope } from './focus.js';
import { strWidth } from '../term/width.js';

const readers = new WeakMap();
const position = ({id,offset}) => ({id,offset});
const validSize = (n,max) => Number.isInteger(n) && n >= 1 && n <= max;

function* paragraphs(value) {
  if (value.length > 8_388_608) throw RangeError('Reader limit exceeded');
  let start = 0, line = 1;
  for (const match of value.matchAll(/\r\n?|\n/g)) {
    yield {id:'line-'+line++, text:value.slice(start,match.index)};
    start = match.index+match[0].length;
  }
  yield {id:'line-'+line, text:value.slice(start)};
}

// Replace only the separating space, in a temporary copy. The original
// UTF-16 offsets still address the same characters for search and bookmarks.
function wordWrap(text,width,profile) {
  if (!text.includes(' ')) return text;
  const parts = [];
  let cells = 0, start = 0, space = -1, afterSpace = 0;
  for (const run of measure(text,profile)) {
    const i = run.start;
    if (text[i] === '\n' || text[i] === '\r') {
      cells = 0;
      space = -1;
      continue;
    }
    if (cells && text[i] === ' ' && run.end === i+1 && text[i-1] !== ' ' &&
        i+1 < text.length && !/[ \r\n]/.test(text[i+1])) {
      space = i;
      afterSpace = cells+1;
    }
    if (cells && cells+run.cells > width) {
      if (space < 0) cells = 0;
      else {
        parts.push(text.slice(start,space));
        start = space+1;
        space = -1;
        if (start === run.end) {
          cells = 0;
          continue;
        }
        cells -= afterSpace;
      }
    }
    cells += Math.min(run.cells,width);
  }
  return parts.length ? [...parts,text.slice(start)].join('\n') : text;
}

// The public document viewport pages forward. For reverse navigation,
// retain a ring of the last N row starts in one pass over the block.
// Paging from the start on every upward step is costly at narrow widths.
function preceding(text,width,profile,limit,count) {
  const starts = [0];
  let n = 1, cells = 0;
  for (const run of measure(text,profile)) {
    if (run.start >= limit) break;
    const newline = text[run.start] === '\n' || text[run.start] === '\r';
    if (newline || cells && cells+run.cells > width) {
      const offset = newline ? run.end : run.start;
      if (offset >= limit) break;
      starts[n++ % count] = offset;
      cells = 0;
    }
    if (!newline) cells += Math.min(run.cells,width);
  }
  return {offset:starts[n < count ? 0 : n % count],length:starts.length};
}

// Keep stable source positions. Only lay out blocks in the requested page.
export function createScrollReader(source, {anchor, follow = false} = {}) {
  if (typeof follow !== 'boolean') throw TypeError('Expected a follow flag');
  const blocks = [], index = new Map();
  let units = 0, cells = 0, top, search;

  function append(block) {
    const {id,frame,style} = block;
    const text = frame ? block.alt : block.text;
    const keys = frame ? ['id','frame','alt'] : ['id','text','style'];
    if (Object.keys(block).some(k => !keys.includes(k)) || index.has(id))
      throw TypeError('Unexpected or duplicate reader block');
    createDocument([{id,text}]); // Apply the framework's block and id limits on ingestion.
    if (blocks.length >= 100_000 || units+text.length > 8_388_608)
      throw RangeError('Reader limit exceeded');
    let art;
    if (frame) {
      if (!validSize(frame.cols,300) || !validSize(frame.rows,120) ||
          cells+frame.cols*frame.rows > 65_536 || !text.trim() || text.length > 512)
        throw RangeError('Invalid reader artwork or alt text');
      // Only accept already rendered, bounded frames. Validate and copy through
      // TAF so later caller mutations cannot alter the accepted cell data.
      art = new Screen(frame.cols,frame.rows);
      draw(art,h('surface',{frame}));
      cells += frame.cols*frame.rows;
    }
    const ink = style === undefined ? undefined : createTheme({base:style}).base;
    units += text.length;
    index.set(id,blocks.length);
    blocks.push({id,text,art,ink});
    top ??= {id,offset:0};
  }

  function restore({id,offset}) {
    const block = blocks[index.get(id)];
    if (!block || !Number.isSafeInteger(offset) || offset < 0 ||
        offset > (block.art ? block.art.rows-1 : block.text.length))
      throw RangeError('Invalid reader bookmark');
    top = {id,offset};
    follow = false;
    search = undefined;
  }

  function find(query) {
    if (typeof query !== 'string' || !query || query.length > 256)
      throw RangeError('Invalid reader query');
    const previous = search?.query === query ? search : undefined;
    const first = previous?.index ?? 0;
    // Literal search, at most one full pass plus the starting block.
    for (let n = 0; n < blocks.length + Number(!!previous); n++) {
      const i = (first+n) % blocks.length, block = blocks[i];
      const offset = block.text.indexOf(query,n || !previous ? 0 : previous.offset+1);
      if (offset < 0) continue;
      search = {query,index:i,offset};
      top = {id:block.id,offset:block.art ? 0 : offset};
      follow = false;
      return position(top);
    }
    search = undefined;
  }

  for (const block of typeof source === 'string' ? paragraphs(source) : source) append(block);
  if (anchor !== undefined) restore(anchor);
  const reader = Object.freeze({
    append, restore, find,
    get anchor() { return top && position(top); },
    get following() { return follow; },
    follow(enabled) {
      if (typeof enabled !== 'boolean') throw TypeError('Expected a follow flag');
      follow = enabled;
      search = undefined;
    },
  });

  let pan = 0;
  readers.set(reader,(width,height,profile,wrap,visible) => {
    const right = width-visible;
    const left = Math.min(pan,right);
    const layoutText = block => wrap === 'word' ? wordWrap(block.text,width,profile) : block.text;

    function page(count) {
      const rows = [];
      if (!top) return rows;
      for (let i = index.get(top.id); i < blocks.length && rows.length < count; i++) {
        const block = blocks[i], {id,art} = block;
        let from = id === top.id ? top : {id,offset:0};
        if (art) {
          for (let offset = from.offset; offset < art.rows && rows.length < count; offset++)
            rows.push({id,offset,block});
        } else {
          const doc = createDocument([{id,text:layoutText(block)}]);
          do {
            const {lines,next} = doc.viewport({width,profile,anchor:from,height:Math.min(120,count-rows.length)});
            for (const line of lines) rows.push({...line,block});
            from = next;
          } while (from && rows.length < count);
        }
      }
      return rows;
    }

    // Walk back from a displayed row boundary, or from EOF for follow mode.
    // Keep just the last requested positions, even for a tall wrapped block.
    function before(boundary,count) {
      let answer;
      for (let i = boundary ? index.get(boundary.id) : blocks.length-1; i >= 0; i--) {
        const block = blocks[i], {id,art} = block;
        const limit = id === boundary?.id ? boundary.offset : Infinity;
        if (!limit) continue;
        if (art) {
          const end = Math.min(limit,art.rows);
          answer = {id,offset:Math.max(0,end-count)};
          count -= end;
        } else {
          const tail = preceding(layoutText(block),width,profile,limit,count);
          answer = {id,offset:tail.offset};
          count -= tail.length;
        }
        if (count <= 0) break;
      }
      return answer;
    }

    function move(steps) {
      const rows = page(steps < 0 ? 1 : height+steps);
      if (!rows.length) return false;
      const next = steps < 0 ? before(rows[0],-steps)
        : rows.length > height && position(rows[rows.length-height]);
      if (!next) return false;
      restore(next);
      return true;
    }

    function key(event) {
      const {name,ctrl,alt} = event.key;
      if (event.defaultPrevented || ctrl || alt || !blocks.length) return;
      const jump = Math.max(1,height-1);
      switch (name) {
        case 'left': if (!left) return; pan=left-1; break;
        case 'right': if (left===right) return; pan=left+1; break;
        case 'up': if (!move(-1)) return; break;
        case 'down': if (!move(1)) return; break;
        case 'pageup': move(-jump); break;
        case 'pagedown': move(jump); break;
        case 'home': restore({id:blocks[0].id,offset:0}); break;
        case 'end': reader.follow(true); top = before(undefined,height); break;
        default: return;
      }
      event.preventDefault();
      event.stopPropagation();
    }

    if (follow) top = before(undefined,height);
    const rows = page(height);
    const ratio = !top ? 0 : follow ? 1 : (index.get(top.id) + top.offset /
      Math.max(1,blocks[index.get(top.id)].text.length)) / blocks.length;
    return {rows,move,key,ratio,left,highlight:!!search};
  });
  return reader;
}

function viewport({id,reader,w,h:height,x,y,encoding = 'utf8',wrap = 'grapheme',
  accessibleLabel = 'Document',disabled,focused,passive,styles,scrollbar,contentWidth,
  followingLabel='Following',matchLabel='Match'}) {
  if (!validSize(w,300) || !validSize(height,120)) throw RangeError('Invalid reader viewport');
  if ((!passive && (typeof id !== 'string' || !id)) || !readers.has(reader) || !['utf8','cp437'].includes(encoding))
    throw TypeError('Expected a document id, reader and supported encoding');
  if (!['grapheme','word'].includes(wrap)) throw TypeError('Invalid reader wrap mode');
  const profile = {width:'grapheme',encoding};
  const rail = !!scrollbar && w>1 && height>1;
  const visible = w-Number(rail);
  if (contentWidth!==undefined && !validSize(contentWidth,300)) throw RangeError('Invalid content width');
  const width = Math.max(visible,contentWidth ?? visible);
  const {rows,move,key,highlight,ratio,left} = readers.get(reader)(width,height,profile,wrap,visible);
  const frame = new Screen(w,height), description = [accessibleLabel];
  if (reader.following) description.push(followingLabel);
  if (highlight) description.push(matchLabel);
  // CP437 substitution can shorten a source grapheme. Index styles by original offsets.
  const positions = styles && new Map(measure(rows[0]?.block.text ?? '',profile).map(run=>[run.start,run.end]));
  for (let row = 0; row < rows.length; row++) {
    const {block,offset,text} = rows[row];
    if (block.art) {
      description.push(block.text);
      draw(frame,h('surface',{x:-left,y:row-offset,frame:block.art}));
      row += block.art.rows-offset-1;
      continue;
    }
    let spoken = '';
    const {fg,bg,at=0} = block.ink ?? {};
    const attr = row ? at : at | (highlight ? REVERSE : 0) | (!passive && focused === id ? UNDERLINE : 0);
    let col = -left, source = offset;
    const runs = measure(text,profile);
    for (const run of runs) {
      const style = styles?.[source];
      if (positions) source = positions.get(source);
      if (col+run.cells>visible) break;
      if (col<0) { col+=run.cells; continue; }
      spoken += run.display;
      const color = style?.fg ?? fg, background = style?.bg ?? bg, attributes = attr | (style?.at ?? 0);
      frame.set(col++,row,run.display,color,background,attributes);
      if (run.cells === 2) frame.set(col++,row,'',color,background,attributes);
    }
    description.push(spoken);
  }
  if (rail) {
    const thumb = Math.min(height-1,Math.floor(ratio*height));
    for (let r=0;r<height;r++) frame.set(w-1,r,r===thumb?'#':'|');
  }
  const props = {id,x,y,w,h:height,frame,disabled,describe:()=>description.join(' ')};
  if (passive) return h('surface',{...props,pointerEvents:'none'});
  return h('surface',{...props,focusable:true,onKey:key,
    onPointer:event=>event.action==='click' || move(event.deltaRows),
    onDrag:event=>{
      const step=event.previousRow-event.row;
      if (step) move(Math.sign(step)*Math.min(height,Math.abs(step)));
    }});
}

export function ScrollView({w,h:height,x,y,grow,...props}) {
  if (w!==undefined && height!==undefined && grow===undefined) return viewport({...props,w,h:height,x,y});
  return h('container',{w,h:height,x,y,grow},({cols,rows})=>
    cols && rows ? viewport({...props,w:cols,h:rows}) : null);
}

// A button paints "[ " and " ]". Match the core widget's display metric.
// Keep registry order in the view and focus order, even for priority actions.
const width = label => strWidth(label) + 4;

export function CommandBar({id, commands, keep = [], onMore, showKeys=true, moreLabel = 'More', disabled, w, x, y}) {
  if (typeof id !== 'string' || !id || id.startsWith('@') ||
      typeof commands?.list !== 'function' || typeof commands.invoke !== 'function' ||
      !Array.isArray(keep) || typeof onMore !== 'function' ||
      typeof moreLabel !== 'string' || !moreLabel.trim() || moreLabel.length > 128)
    throw TypeError('Expected an action strip id, commands, priority ids, More label and onMore');
  const entries = commands.list().map(entry=>showKeys && entry.key ?
    {...entry,label:entry.key.toUpperCase()+' '+entry.label} : entry);
  const pinned = new Set(keep);
  return h('container',{w,h:1,x,y,disabled},({cols})=>{
      const all = entries.reduce((n,entry) => n + width(entry.label),0) <= cols;
      const more = width(moreLabel) <= cols ? moreLabel : '+';
      let free = cols - (all ? 0 : width(more));
      const visible = new Set();
      for (const priority of [true,false]) {
        for (const entry of entries) {
          if (pinned.has(entry.id) !== priority) continue;
          const cells = width(entry.label);
          if (cells > free) continue;
          free -= cells;
          visible.add(entry.id);
        }
      }
      // The first fallback stop opens the full list and performs no command.
      // Keeping hidden buttons mounted lets the core restore focus after a
      // transient resize. Revoked commands leave the tree entirely.
      return h(FocusScope,{id,as:'row',arrows:'horizontal',h:1,w:cols},
        h('button',{id:id+'/more',hidden:all || cols<width(more),accessibleLabel:moreLabel,onActivate:()=>onMore()},more),
        entries.map(entry=>h('button',{key:entry.id,id:id+'/'+entry.id,hidden:!visible.has(entry.id),
          onActivate:async()=>{ await commands.invoke(entry.id); }},entry.label)));
  });
}

// Parse only the inline styles we can represent. Never interpret terminal control strings.
function richSource(children,format) {
  if (!['plain','markdown','ansi'].includes(format)) throw TypeError('Unknown rich text format');
  const styles = [];
  let text = '';
  function append(value,style) {
    if (typeof value!=='string' || text.length+value.length>8192) throw RangeError('Invalid rich text');
    text += value;
    while (styles.length<text.length) styles.push(style);
  }
  if (Array.isArray(children)) {
    if (children.length>1024 || format!=='plain') throw TypeError('Expected literal runs');
    for (const span of children) {
      if (typeof span==='string') append(span);
      else {
        const {text,...style} = span;
        append(text,createTheme({base:style}).base);
      }
    }
  } else {
    if (typeof children!=='string' || children.length>8192) throw TypeError('Expected bounded text');
    const tokens = format==='markdown' ? /\*\*([^*\r\n]+)\*\*|\x60([^\x60\r\n]+)\x60/g :
      format==='ansi' ? /\x1b\[([0-9;]{0,32})m/g : undefined;
    let start = 0, style = {};
    if (tokens) for (const m of children.matchAll(tokens)) {
      append(children.slice(start,m.index),style);
      start = m.index+m[0].length;
      if (format==='markdown') append(m[1] ?? m[2],{at:m[1] ? BOLD : REVERSE});
      else {
        style = {...style};
        for (const code of m[1].split(';').map(Number)) {
          if (!code) style = {};
          else if (code===1) style.at = BOLD;
          else if (code===22) delete style.at;
          else if (code===39) delete style.fg;
          else if (code>=30 && code<=37) style.fg = code-30;
          else if (code>=90 && code<=97) style.fg = code-82;
        }
      }
    }
    append(children.slice(start),style);
  }
  return {styles,reader:createScrollReader([{id:'body',text}])};
}

export function RichText({children,format='plain',encoding='utf8',wrap='word',accessibleLabel='',...bounds}) {
  const source = richSource(children,format);
  return h('container',bounds,({cols,rows})=>cols && rows ? viewport({
    ...source,passive:true,w:cols,h:rows,encoding,wrap,accessibleLabel,
  }) : null);
}

export function Dialog({id,open=true,title,onDismiss,children,...box}) {
  if (!open) return null;
  if (!id || typeof title!=='string' || !title.trim() || typeof onDismiss!=='function')
    throw TypeError('Expected dialog id, title and dismiss handler');
  return h('box',{center:true,fillInside:true,...box,id,title,modal:true,
    async onKey(event) {
      if (!event.defaultPrevented && event.key.name==='escape') {
        event.preventDefault();
        event.stopPropagation();
        await onDismiss();
      }
    }},children);
}
