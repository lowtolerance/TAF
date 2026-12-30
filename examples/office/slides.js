// The .deck format and slide layout. A deck is readable Markdown: slides are
// separated by "---" and speaker notes follow a line of "???".
import { strWidth } from '@lowtolerance/taf/term/width';
import { Screen } from '@lowtolerance/taf/term/screen';
import { block, lists, parse, serialize, textOf } from './markdown.js';
import { flow, paintFlow } from './flow.js';
import { bigTextWidth, drawable } from './bigtext.js';
import { slideThemes } from './theme.js';

export const layouts = ['auto','title','content','center'];
export const transitions = ['wipe','slide','wipeDown','slideDown','none'];
export const isBreak = b => b.type === 'raw' && textOf(b) === '|||';

export function loadDeck(text) {
  const lines = text.replace(/\r\n?/g,'\n').replace(/\t/g,'    ').replace(/[\x01-\x08\x0b-\x1f\x7f-\x9f\ud800-\udfff]/gu,'').split('\n');
  const deck = {title:'',theme:'midnight',transition:'wipe',extra:[]};
  let i = 0;
  if (lines[0] === '---') {
    const end = lines.indexOf('---',1);
    if (end > 0 && lines.slice(1,end).every(line => /^[\w-]+\s*:/.test(line) || !line.trim())) {
      for (const line of lines.slice(1,end)) {
        const [,name,value] = /^([\w-]+)\s*:\s*(.*?)\s*$/.exec(line) ?? [];
        if (name === 'deck') { if (value !== '1') throw Error('This deck needs a newer version of TAF Office'); }
        else if (name === 'title') deck.title = value;
        else if (name === 'theme' && Object.hasOwn(slideThemes,value)) deck.theme = value;
        else if (name === 'transition' && transitions.includes(value)) deck.transition = value;
        else if (name) deck.extra.push(line);
      }
      i = end+1;
    }
  }
  const parts = [{body:[],notes:undefined}];
  let fence;
  for (; i < lines.length; i++) {
    const line = lines[i], part = parts.at(-1), mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (!fence && line.trimEnd() === '---') { parts.push({body:[],notes:undefined}); continue; }
    if (!fence && line.trimEnd() === '???' && !part.notes) { part.notes = []; continue; }
    if (mark && !part.notes) { if (!fence) fence = mark; else if (mark[0] === fence[0] && mark.length >= fence.length) fence = undefined; }
    (part.notes ?? part.body).push(line);
  }
  deck.slides = parts.map(({body,notes}) => {
    while (body.length && !body[0].trim()) body.shift();
    const slide = {layout:'auto',build:false};
    const m = /^<!--\s*(.*?)\s*-->$/.exec(body[0] ?? '');
    if (m && /^((layout|build)\s*:\s*\w+\s*,?\s*)+$/.test(m[1])) {
      for (const [,name,value] of m[1].matchAll(/(layout|build)\s*:\s*(\w+)/g)) {
        if (name === 'build') slide.build = value === 'on';
        else if (layouts.includes(value)) slide.layout = value;
      }
      body.shift();
      while (body.length && !body[0].trim()) body.shift();
    }
    return {...slide,body:parse(body.join('\n').trimEnd()),notes:parse((notes ?? []).join('\n').trim(),{plain:true})};
  });
  return deck;
}

export function saveDeck(deck) {
  const out = ['---','deck: 1',...(deck.title ? [`title: ${deck.title}`] : []),`theme: ${deck.theme}`,`transition: ${deck.transition}`,...deck.extra,'---'];
  deck.slides.forEach((slide,i) => {
    if (i) out.push('','---');
    out.push('');
    const options = [slide.layout !== 'auto' && `layout: ${slide.layout}`,slide.build && 'build: on'].filter(Boolean);
    if (options.length) out.push(`<!-- ${options.join(', ')} -->`,'');
    // A line of its own must not look like the next slide or the notes.
    const safe = slide.body.blocks.map(b => b.type === 'hr' ? {...b,src:'***'} : b.type === 'p' && textOf(b).trim() === '???' ? {...b,src:'\\???'} : b.type === 'raw' && /^---\s*$/m.test(textOf(b)) ? block('raw',textOf(b).replace(/^---\s*$/gm,'***')) : b);
    const body = serialize({...slide.body,blocks:safe,eol:'\n',final:false,tail:[]});
    out.push(...body.split('\n'));
    const notes = serialize({...slide.notes,final:false,eol:'\n'},{plain:true}).trimEnd();
    if (notes) out.push('','???',...notes.split('\n').map(line => line.trimEnd() === '---' ? '—' : line));
  });
  return out.join('\n').trimEnd()+'\n';
}

export const titleOf = slide => {
  const b = slide.body.blocks.find(x => x.type === 'h' && x.chars.length) ?? slide.body.blocks.find(x => x.chars.length && x.type !== 'code' && !isBreak(x));
  return b ? textOf(b).split('\n')[0] : 'Empty slide';
};
export function layoutOf(slide) {
  if (slide.layout !== 'auto') return slide.layout;
  const blocks = slide.body.blocks.filter(b => b.chars.length || b.type === 'hr');
  return blocks[0]?.type === 'h' && blocks[0].level === 1 && blocks.length <= 3 && blocks.slice(1).every(b => b.type === 'p' || b.type === 'h') ? 'title' : 'content';
}

const sized = new Map();
function colorsFor(theme, height, preview) {
  const chartHeight = Math.max(preview ? 4 : 8,Math.min(24,height)), key = theme+chartHeight;
  if (!sized.has(key)) { if (sized.size > 60) sized.clear(); sized.set(key,{...slideThemes[theme],chartHeight}); }
  return sized.get(key);
}

/** Place the blocks of a slide. The result works with the caret, clicks and paint. */
export function layoutSlide(deck, slide, w, h, active = -1, {encoding,preview = false} = {}) {
  const {blocks} = slide.body, kind = layoutOf(slide), mx = Math.max(2,Math.round(w*0.07)), my = preview && h < 10 ? 0 : Math.max(1,Math.round(h*0.09));
  const inner = Math.max(10,w-2*mx), marks = [];
  if (kind !== 'content') {
    const colors = colorsFor(deck.theme,h-(preview ? 4 : 10),preview);
    const big = b => b.type === 'h' && b.level === 1 && h >= 12 && inner >= 24 && (!preview || bigTextWidth(textOf(b)) <= inner);
    const gap = (a,b) => a === blocks[0] && a.type === 'h' && kind === 'title' ? 3 : lists.has(a.type) && lists.has(b.type) ? 0 : 1;
    const options = {colors,active,encoding,Screen,big,gap,align:'center',x:mx};
    let lines = flow(blocks,inner,options);
    if (lines.height > h-2) lines = flow(blocks,inner,{...options,big:() => false});
    const y = Math.max(1,Math.floor((h-lines.height)/2));
    for (const line of lines) line.y += y;
    if (kind === 'title' && blocks[0].type === 'h' && blocks.length > 1) {
      const end = lines.filter(line => line.b === 0).at(-1);
      marks.push({x:Math.floor(w/2)-5,y:end.y+end.h+1,text:'▀'.repeat(10)});
    }
    return Object.assign(lines,{colors,marks,over:lines.height > h-2});
  }
  const headed = blocks[0]?.type === 'h', room = h-my-2;
  let y = my, lines = [];
  const large = !preview && headed && blocks[0].level === 1 && h >= 20 && drawable(blocks[0].chars) && bigTextWidth(textOf(blocks[0])) <= inner;
  const plain = colorsFor(deck.theme,preview ? h-my-(headed ? 2 : 0) : room-(headed ? large ? 6 : 4 : 0)-1,preview);
  if (headed) {
    lines = [...flow([blocks[0]],inner,{colors:plain,active,encoding,Screen,big:() => large,x:mx,y})];
    const last = lines.at(-1);
    marks.push({x:mx,y:last.y+last.h,text:'▀'.repeat(6)});
    y = last.y+last.h+(preview ? 1 : 2);
  }
  const start = headed ? 1 : 0, cut = blocks.findIndex((b,i) => i >= start && isBreak(b));
  const columns = cut < 0 ? [[start,blocks.length,mx,inner]] : (() => {
    const left = Math.floor((inner-4)/2);
    return [[start,cut+1,mx,left],[cut+1,blocks.length,mx+left+4,inner-left-4]];
  })();
  let bottom = y;
  for (const [from,to,x,width] of columns) {
    const part = blocks.slice(from,to);
    if (!part.length) continue;
    const place = gap => flow(part,width,{colors:plain,active,encoding,Screen,x,y,first:from,big:() => false,gap});
    const airy = (a,b) => isBreak(b) ? 0 : 1;
    const tight = (a,b) => isBreak(b) || (lists.has(a.type) && lists.has(b.type)) ? 0 : 1;
    // Spread the points out when there is room for it.
    let body = place(airy);
    if (body.bottom > h-2) body = place(tight);
    if (body.bottom > h-2) body = place(() => 0);
    lines.push(...body);
    bottom = Math.max(bottom,body.bottom);
  }
  return Object.assign(lines,{colors:plain,marks,over:bottom > h-1});
}

/** Everything on a slide except its text. */
export function slideBackground(screen, deck, slide, lines, x, y, w, h, number) {
  const colors = slideThemes[deck.theme];
  screen.fill(x,y,w,h,' ',{bg:colors.paper});
  for (const mark of lines.marks) if (mark.y < h-1) screen.put(x+mark.x,y+mark.y,mark.text,{fg:colors.accent,bg:colors.paper});
  if (!number || h < 10 || layoutOf(slide) === 'title') return;
  const page = `${number} / ${deck.slides.length}`, mx = Math.max(2,Math.round(w*0.07));
  screen.put(x+w-mx-strWidth(page),y+h-1,page,{fg:colors.dim,bg:colors.paper});
  if (deck.title && strWidth(deck.title) < w-2*mx-12) screen.put(x+mx,y+h-1,deck.title,{fg:colors.dim,bg:colors.paper});
}
/** How many separate reveals a slide has. */
export const steps = slide => slide.build ? slide.body.blocks.slice(slide.body.blocks[0]?.type === 'h' ? 1 : 0).filter(b => b.chars.length && !isBreak(b)).length : 0;
export function renderSlide(deck, index, w, h, reveal = Infinity, options = {}) {
  const slide = deck.slides[index], screen = new Screen(w,h), lines = layoutSlide(deck,slide,w,h,-1,options);
  slideBackground(screen,deck,slide,lines,0,0,w,h,options.preview ? undefined : index+1);
  const {blocks} = slide.body, head = blocks[0]?.type === 'h' ? 1 : 0, order = blocks.map((_,i) => i).filter(i => i >= head && blocks[i].chars.length && !isBreak(blocks[i]));
  paintFlow(screen,lines.filter(line => !isBreak(line.block) && (line.b < head || !slide.build || order.indexOf(line.b) < reveal)),{colors:lines.colors,h});
  return screen;
}

/** Split a document into slides at its headings. */
export function fromDocument(blocks, links) {
  const slides = [];
  let current;
  for (const b of blocks) {
    if (b.type === 'hr' || (b.type === 'p' && !b.chars.length)) continue;
    if (!current || (b.type === 'h' && b.level <= 2)) slides.push(current = []);
    current.push({...b,src:undefined,before:undefined});
  }
  return (slides.length ? slides : [[block('h','Untitled',{level:1})]]).map(list => ({layout:'auto',build:false,body:{blocks:list,links},notes:{blocks:[block('p')],links:['']}}));
}
