// Home is a projection of the caller's open documents, folder and samples.
// The host list is refreshed on entry or F5, never on every arrow key.
import { BOLD, Screen } from '@lowtolerance/taf/term/screen';
import { strWidth, truncate } from '@lowtolerance/taf/term/width';
import { bigTextWidth, putBigText } from './bigtext.js';
import { kinds } from './theme.js';

const icons = {
  write:['┌───┐','│▀▀ │','│───│','└───┘'],
  grid: ['┌─┬─┐','├─┼─┤','├─┼─┤','└─┴─┘'],
  deck: ['┌───┐','│ ► │','└─┬─┘',' ─┴─ '],
  base: ['╔═══╗','╠═══╣','╠═══╣','╚═══╝'],
};
const hints = {
  write:['F4   Navigate headings and tasks','F7   Write in focus mode'],
  grid:['F3   Inspect selected cells','F2   Edit a value or formula'],
  deck:['F4   Arrange slides','F5   Start the presentation'],
  base:['F3   Inspect a field','F4   Switch table and form'],
};
const createLabel = kind => ({write:'New document',grid:'New spreadsheet',deck:'New presentation',base:'New database'})[kind];
const heading = kind => kind[0].toUpperCase()+kind.slice(1);

export function homeDescription(home) {
  const selected = home.list?.[home.row-1];
  return selected ? [selected.label,selected.detail].filter(Boolean).join(', ') :
    [createLabel(kinds[home.col]),'1 Write, 2 Grid, 3 Deck, 4 Base. Arrows and Enter choose.'].join('. ');
}

export function homeScreen(home,w,h,c,{docs,local}) {
  const screen = new Screen(w,h);
  screen.clear({bg:c.desk});
  const columns = home.columns = w >= 80 ? 4 : 2;
  const gap = w >= 92 ? 2 : 1;
  const card = Math.floor((Math.min(w-4,118)-(columns-1)*gap)/columns);
  const width = card*columns+(columns-1)*gap, x = Math.floor((w-width)/2);
  const tall = h >= 25 && columns === 4, big = h >= 21 && width >= bigTextWidth('TAF Office')+2;
  let y = h >= 28 ? 2 : h >= 16 ? 1 : 0;
  if (big) {
    const end = putBigText(screen,x,y,'TAF ',c.write,c.desk);
    putBigText(screen,end,y,'Office',c.head,c.desk);
  } else screen.put(x,y,'TAF Office',{fg:c.head,bg:c.desk,at:BOLD});
  const state = docs.length ? `${docs.length} open  /  ${docs.filter(d=>d.dirty).length} unsaved` :
    local ? 'Local files' : 'Temporary session';
  if (width >= (big ? bigTextWidth('TAF Office') : 10)+strWidth(state)+2) {
    screen.put(x+width-strWidth(state),y+(big ? 2 : 0),state,{fg:c.soft,bg:c.desk});
    if (big) kinds.forEach((kind,i)=>screen.put(x+width-11+i*3,y,'██',{fg:c[kind],bg:c.desk}));
  }
  y += big ? 5 : h >= 13 ? 2 : 1;
  const high = tall ? 6 : h >= 18 && columns === 4 ? 4 : h >= 17 ? 3 : 2;
  home.cards = [];
  kinds.forEach((kind,i) => {
    const left = x+i%columns*(card+gap), top = y+Math.floor(i/columns)*(high+1);
    const on = !home.row && home.col === i;
    const bg = on ? (c.card?.[kind] ?? c[kind]) : c.paper, fg = on ? c.onAccent : c[kind];
    const pad = card >= 21 ? 2 : 1, glyph = tall && card >= 21;
    screen.fill(left,top,card,high,' ',{bg});
    if (high >= 3) screen.put(left,top,'▀'.repeat(card),{fg:on ? (c.card ? c.onAccent : c.head) : c[kind],bg});
    if (glyph) icons[kind].forEach((line,j)=>screen.put(left+pad,top+1+j,line,{fg,bg}));
    const title = left+pad+(glyph ? 7 : 0), ty = top+(high < 3 ? 0 : high === 3 ? 1 : tall ? 2 : 1);
    screen.put(title,ty,heading(kind),{fg,bg,at:BOLD});
    screen.put(left+card-pad-1,ty,String(i+1),{fg:on ? c.onAccent : c.dim,bg});
    const label = createLabel(kind);
    const lx = glyph && card < 26 ? left+pad : title;
    screen.put(lx,lx === title ? ty+1 : top+high-1,truncate(label,left+card-lx-1),{fg:on ? c.onAccent : c.soft,bg});
    home.cards.push({x:left,y:top,w:card,h:high,i});
  });
  y += Math.ceil(4/columns)*(high+1)+(h >= 22 ? 1 : 0);
  const room = h-y, list = home.list;
  home.row = Math.min(home.row,list.length);
  home.lines = [];
  home.second = 0;
  // Keep the selection in view even when a section heading scrolls away.
  function section(start,end,left,span,spaced) {
    const lines = [];
    for (let i=start; i<end; i++) {
      if (i === start || list[i].group !== list[i-1].group) lines.push({head:list[i].group});
      lines.push({i});
      if (spaced) lines.push({});
    }
    const at = lines.findIndex(line=>line.i === home.row-1);
    const offset = Math.max(0,at-room+1);
    lines.slice(offset,offset+room).forEach(({i,head},line)=>{
      const row = y+line;
      if (head) {
        const title = truncate(head,span-2);
        const stop = screen.put(left,row,title,{fg:c.soft,bg:c.desk,at:BOLD});
        screen.put(stop+1,row,'─'.repeat(Math.max(0,left+span-stop-1)),{fg:c.rule,bg:c.desk});
      }
      if (i === undefined) return;
      const entry = list[i], on = home.row === i+1, accent = c[entry.kind] ?? c.write;
      const bg = on ? (c.card?.[entry.kind ?? 'write'] ?? accent) : c.desk;
      if (on) screen.fill(left,row,span,1,' ',{bg});
      const detail = entry.detail && strWidth(entry.detail)+Math.min(strWidth(entry.label),24)+7 <= span ? entry.detail : '';
      screen.put(left+1,row,entry.kind ? '■' : '+',{fg:on ? c.onAccent : accent,bg});
      screen.put(left+3,row,truncate(entry.label,span-strWidth(detail)-5),{fg:on ? c.onAccent : c.ink,bg});
      if (detail) screen.put(left+span-strWidth(detail)-1,row,detail,{fg:on ? c.onAccent : c.dim,bg});
      home.lines.push({x:left,y:row,w:span,i});
    });
  }
  const firstSample = list.findIndex(e=>e.sample);
  if (width >= 74 && room >= 5 && firstSample >= 0) {
    const first = Math.floor((width-4)*0.55), second = x+first+4;
    const split = firstSample || list.length;
    section(0,split,x,first,room >= 9 && split <= 4);
    if (firstSample) {
      home.second = firstSample+1;
      section(firstSample,list.length,second,width-first-4,room >= 9);
    } else {
      const kind = list[home.row-1]?.kind ?? kinds[home.col];
      screen.put(second,y,heading(kind),{fg:c[kind],bg:c.desk,at:BOLD});
      const tips = [...hints[kind],'F1   All commands','F9   Split in editor'];
      tips.forEach((tip,i)=>screen.put(second,y+1+i*(room >= 9 ? 2 : 1),truncate(tip,width-first-4),{fg:c.soft,bg:c.desk}));
    }
  } else section(0,list.length,x,width,false);
  return screen;
}
