// Views of the current immutable Rich blocks. Keep all navigation and goals
// outside the document, including while travelling through undo history.
import { createElement, draw, Meter } from '@lowtolerance/taf';
import { BOLD } from '@lowtolerance/taf/term/screen';
import { strWidth } from '@lowtolerance/taf/term/width';
import { cut } from './flow.js';
import { textOf } from './markdown.js';

export const number = n => n.toLocaleString('en');
export const count = (n, unit) => number(n)+' '+unit+(n === 1 ? '' : 's');
const words = text => text.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’-]*/gu)?.length ?? 0;
const counts = new WeakMap();
function blockWords(b) {
  let n = counts.get(b);
  if (n === undefined) counts.set(b,n = words(textOf(b)));
  return n;
}

export function indexDocument(blocks) {
  const heads = [], tasks = [], entries = [], open = [];
  let words = 0, chars = 0;
  blocks.forEach((b,i) => {
    words += blockWords(b);
    chars += b.chars.length;
    if (b.type === 'h' && b.chars.length) {
      const item = {b,i};
      heads.push(item);
      entries.push(item);
    } else if (b.type === 'todo') {
      const item = {b,i};
      tasks.push(item);
      entries.push(item);
      if (!b.checked) open.push(item);
    }
  });
  return {blocks,heads,tasks,entries,open,done:tasks.length-open.length,words,chars,minutes:Math.ceil(words/200)};
}

// Count selected text directly. Serializing it would count link destinations,
// task markers and ordered list numbers that the writer did not select.
export function selectedText(blocks, {from,to}) {
  let total = 0, chars = 0;
  for (let i = from.b; i <= to.b; i++) {
    const b = blocks[i], start = i === from.b ? from.o : 0, end = i === to.b ? to.o : b.chars.length;
    chars += end-start;
    total += !start && end === b.chars.length ? blockWords(b) : words(b.chars.slice(start,end).join(''));
  }
  return {words:total,chars};
}

const label = b => textOf(b).replaceAll('\n',' ') || 'Untitled task';
export function jumpItem({b,i}) {
  if (b.type === 'h') return {i,label:'  '.repeat(b.level-1)+label(b),detail:'Heading '+b.level};
  return {i,label:label(b),detail:b.checked ? 'Done' : 'Open task',words:b.checked ? 'completed task' : 'unchecked'};
}

// The sidebar is a secondary view. F4 also reaches entries beyond its
// viewport, including every completed task and repeated heading.
export function paintOutline(screen, colors, width, stats, caret, goal) {
  const {heads,open,tasks,done,words,minutes} = stats, {rows:h} = screen, links = new Map();
  const inner = width-4, bg = colors.desk;
  function put(y, text, fg = colors.soft, at = 0, indent = 0, paper = bg) {
    const room = inner-indent;
    screen.put(2+indent,y,strWidth(text) > room ? cut(text,room) : text,{fg,bg:paper,at});
  }
  function title(y, name, hint, action) {
    put(y,name,colors.accent,BOLD);
    if (name.length+hint.length < inner) put(y,hint,colors.dim,0,inner-hint.length);
    links.set(y,action);
  }
  function meter(y, name, value, max) {
    draw(screen,createElement(Meter,{x:2,y,w:inner,fg:value >= max ? colors.good : colors.accent,bg,value,max,accessibleLabel:name}));
  }
  const bottom = heads.length || tasks.length ? h-4 : 1;
  title(bottom,goal ? 'Word goal' : 'Document',goal ? 'Edit' : 'F3 Stats',goal ? 'goal' : 'stats');
  put(bottom+1,goal ? number(words)+' / '+number(goal) : count(words,'word')+' · '+minutes+' min',colors.ink);
  if (goal) meter(bottom+2,'Writing goal',words,goal);
  else put(bottom+2,count(stats.chars,'character'),colors.dim);
  links.set(bottom+1,links.get(bottom));
  links.set(bottom+2,links.get(bottom));

  const rows = Math.min(open.length,heads.length ? Math.min(4,h-14) : h-9);
  const taskY = !tasks.length ? bottom : heads.length ? bottom-rows-4 : 1;
  if (tasks.length) {
    title(taskY,'Tasks',done+'/'+tasks.length+' done','jump');
    meter(taskY+1,'Tasks done',done,tasks.length);
    links.set(taskY+1,'jump');
    open.slice(0,rows).forEach(({b,i},index) => {
      const y = taskY+2+index;
      put(y,'[ ] '+label(b),i === caret ? colors.head : colors.soft);
      links.set(y,i);
    });
  }
  if (heads.length) {
    title(1,'Outline','F4','jump');
    const here = heads.findLastIndex(entry => entry.i <= caret);
    const room = Math.max(1,taskY-4), from = Math.max(0,Math.min(here-Math.floor(room/2),heads.length-room));
    heads.slice(from,from+room).forEach(({b,i},index) => {
      const y = index+3, on = from+index === here;
      if (on) {
        screen.fill(1,y,width-2,1,' ',{bg:colors.raised});
        screen.put(1,y,'▌',{fg:colors.accent,bg:colors.raised});
      }
      put(y,label(b),on ? colors.head : colors.soft,on ? BOLD : 0,Math.min(3,b.level-1)*2,on ? colors.raised : bg);
      links.set(y,i);
    });
  }
  return links;
}
