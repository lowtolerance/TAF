// Write: a word processor for Markdown and plain text files.
import { Screen } from '@lowtolerance/taf/term/screen';
import { block, lists, parse, serialize } from './markdown.js';
import { cut, flow } from './flow.js';
import { chartSource } from './charts.js';
import { Pane, styleName, textCommands, textTools } from './pane.js';
import { Rich } from './rich.js';
import { parseDelimited } from './workbook.js';
import { count, indexDocument, jumpItem, number, paintOutline, selectedText } from './write-outline.js';

const spacing = (a, b) => (lists.has(a.type) && lists.has(b.type)) || (a.type === 'raw' && b.type === 'raw') ? 0 : b.type === 'h' && b.level < 3 ? 2 : 1;
export function tableText(rows) {
  const clean = v => v.replaceAll('|','\\|').replaceAll('\n',' ');
  const width = Math.max(...rows.map(row => row.length));
  const line = row => '| '+Array.from({length:width},(_,c) => clean(row[c] ?? '')).join(' | ')+' |';
  const right = Array.from({length:width},(_,c) => rows.slice(1).some(row => row[c]) && rows.slice(1).every(row => !row[c] || /^[-+$€£]?[\d,.]+%?$/.test(row[c])));
  return [line(rows[0]),'| '+right.map(r => r ? '---:' : '---').join(' | ')+' |',...rows.slice(1).map(line)].join('\n');
}

export class Write {
  kind = 'write';
  focusMode = false;
  constructor(app, {name = 'Untitled.md', path, text = ''} = {}) {
    Object.assign(this,{app,name,path});
    this.load(text);
  }
  get plain() { return !/\.(md|markdown|mdown)$/i.test(this.name); }
  load(text) {
    if (/\x00/.test(text)) throw Error('This is not a text file');
    // Tabs and control characters cannot be shown in cells. Refuse rather than change them quietly.
    this.tabs = /\t/.test(text);
    const clean = text.replace(/\t/g,'    ').replace(/[\x01-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\ud800-\udfff]/gu,'');
    this.lossy = this.tabs || clean.length !== text.length;
    this.rich = new Rich(parse(clean,{plain:this.plain}),{plain:this.plain});
    this.saved = this.rich.blocks;
    this.pane = new Pane(this.app,this.rich,(w,active) => flow(this.rich.blocks,w,{
      colors:this.app.colors('write'),encoding:this.app.encoding,active,Screen,gap:this.plain ? () => 0 : spacing,
      big:b => !this.focusMode && b.type === 'h' && b.level === 1 && this.app.prefs.bigTitles !== false && w >= 40 && b.chars.length > 0 && b.chars.length <= Math.floor(w/5),
    }));
  }
  get dirty() { return this.rich.blocks !== this.saved; }
  serialize() { return serialize({...this.rich.doc,blocks:this.rich.blocks},{plain:this.plain}); }
  markSaved() { this.saved = this.rich.blocks; }
  undo() { return this.rich.undo(); }
  redo() { return this.rich.redo(); }

  get stats() {
    if (this.index?.blocks !== this.rich.blocks) this.index = indexDocument(this.rich.blocks);
    return this.index;
  }
  get selected() {
    const {rich} = this;
    if (!rich.range) { this.selection = undefined; return; }
    if (this.selection?.anchor !== rich.anchor || this.selection.caret !== rich.caret || this.selection.blocks !== rich.blocks)
      this.selection = {anchor:rich.anchor,caret:rich.caret,blocks:rich.blocks,...selectedText(rich.blocks,rich.range)};
    return this.selection;
  }
  jump(i) {
    this.rich.move({b:i,o:0});
    this.pane.goal = undefined;
    this.pane.scroll = Infinity;
  }
  async navigate(headingsOnly = false) {
    const list = headingsOnly ? this.stats.heads : this.stats.entries;
    const selected = list.findLastIndex(entry => entry.i <= this.rich.caret.b);
    const item = await this.app.pick({title:headingsOnly ? 'Go to heading' : 'Headings and tasks',
      placeholder:headingsOnly ? 'Search headings' : 'Search headings or tasks',items:list.map(jumpItem),selected,
      empty:headingsOnly ? 'No matching headings' : 'No matching headings or tasks'});
    if (item) this.jump(item.i);
  }
  nextTask() {
    const {open} = this.stats;
    if (!open.length) return this.app.say('No open tasks');
    this.jump((open.find(entry => entry.i > this.rich.caret.b) ?? open[0]).i);
  }
  async setGoal() {
    const answer = await this.app.ask({title:'Word goal',fields:[{id:'goal',label:'Target words',value:String(this.goal ?? '')}],
      note:'This tab only. Clear to remove.',
      check:({goal}) => !goal.trim() || /^[1-9]\d{0,6}$/.test(goal.trim()) ? undefined : 'Use 1 to 9,999,999 words'});
    if (answer) this.goal = Number(answer.goal.trim()) || undefined;
  }
  async showStats() {
    const {words,chars,minutes,heads,tasks,done} = this.stats, part = this.selected;
    const lines = [count(words,'word')+' · '+count(chars,'character'),minutes+' min read at 200 words/min'];
    if (!this.plain) lines.push(count(heads.length,'heading')+' · '+done+'/'+tasks.length+' tasks done');
    if (part) lines.push('Selected · '+count(part.words,'word'),count(part.chars,'character')+' selected');
    const answer = await this.app.choose({title:'Document statistics',message:lines.join('\n'),
      answers:[{label:'Close',value:'close'},{label:this.goal ? 'Edit goal' : 'Set goal',value:'goal'}]});
    if (answer === 'goal') await this.setGoal();
  }
  toggleFocus() {
    this.focusMode = !this.focusMode;
    this.pane.seen = undefined;
  }
  paint(w, h) {
    const colors = this.app.colors('write'), screen = new Screen(w,h);
    screen.clear({bg:colors.desk});
    const side = !this.focusMode && w >= 104 && h >= 14 && this.app.prefs.outline !== false && (this.goal || this.stats.entries.length);
    this.side = side ? Math.min(32,w-78) : 0;
    const room = w-this.side, sheet = Math.min(room,this.focusMode ? 78 : 84), left = this.side+Math.floor((room-sheet)/2);
    const margin = sheet >= 70 ? 6 : sheet >= 46 ? 3 : 1, top = h >= 16 ? 1 : 0;
    screen.fill(left,0,sheet,h,' ',{bg:colors.paper});
    this.text = {x:left+margin,y:top,w:sheet-margin*2,h:h-top};
    // Resizing or changing a heading style reflows the page without moving
    // the logical caret. Have Pane reveal it again in the new geometry.
    if (this.pane.area?.w !== this.text.w || this.pane.h !== this.text.h || this.titles !== this.app.prefs.bigTitles) {
      this.pane.seen = this.pane.goal = undefined;
      this.titles = this.app.prefs.bigTitles;
    }
    this.pane.paint(screen,{...this.text,colors,active:true,found:this.found,current:this.at});
    if (this.rich.blocks.length === 1 && !this.rich.block.chars.length && this.rich.block.type === 'p')
      screen.put(this.text.x+1,top,cut(this.plain || this.focusMode ? 'Start typing' : 'Start typing. Try "# " for a heading or "- " for a list.  ',this.text.w-1),{fg:colors.dim,bg:colors.paper});
    this.links = side ? paintOutline(screen,colors,this.side,this.stats,this.rich.caret.b,this.goal) : undefined;
    return screen;
  }
  async key(key) {
    if (key.name === 'f7' || key.name === 'escape' && this.focusMode && !this.rich.range) { this.toggleFocus(); return true; }
    if (key.name === 'f3') { await this.showStats(); return true; }
    if (key.name === 'f4' && !this.plain) { await this.navigate(); return true; }
    return this.pane.key(key);
  }
  pointer(e) {
    if (e.action === 'wheel') return this.pane.wheel(e.deltaRows);
    if (e.col < this.side) {
      const link = this.links.get(e.row);
      if (link === 'jump') return this.navigate();
      if (link === 'stats') return this.showStats();
      if (link === 'goal') return this.setGoal();
      if (typeof link === 'number') this.jump(link);
      return;
    }
    this.pane.click(e.col,e.row,e);
  }
  copy() { return {text:this.rich.copy(),kind:'markdown'}; }
  cut() { const data = this.copy(); this.rich.removeSelection(); return data; }
  paste({text,kind,rows,chart}) {
    if (chart && !this.plain) return this.insert(block('code',chartSource(chart),{lang:'chart'}));
    if (rows && !this.plain && (rows.length > 1 || rows[0].length > 1)) return this.insert(block('raw',tableText(rows)));
    // A spreadsheet copied from another program arrives as tab-separated text.
    if (!kind && !this.plain && /^[^\n]*\t[^\n]*\n[^\n]*\t/.test(text)) return this.insert(block('raw',tableText(parseDelimited(text.trimEnd(),'\t'))));
    this.rich.paste(text);
  }
  insert(item) {
    const {rich} = this;
    rich.removeSelection();
    const {b} = rich.caret, blocks = [...rich.blocks], empty = rich.block.type === 'p' && !rich.block.chars.length;
    blocks.splice(empty ? b : b+1,empty ? 1 : 0,item,...(blocks[b+1] ? [] : [block('p')]));
    rich.commit(blocks,{b:Math.min(blocks.length-1,b+(empty ? 1 : 2)),o:0});
  }

  search(query) {
    this.found = query ? this.rich.find(query) : undefined;
    this.at = -1;
    return this.step(1,true);
  }
  step(by, first) {
    const {found,rich} = this;
    if (!found) return '';
    if (!found.length) return 'No matches';
    const {b,o} = first ? rich.range?.from ?? rich.caret : rich.caret;
    if (first) this.at = Math.max(0,found.findIndex(f => f.b > b || (f.b === b && f.o >= o)));
    else this.at = (this.at+by+found.length)%found.length;
    const hit = found[this.at];
    rich.move({b:hit.b,o:hit.o});
    return `${this.at+1} of ${found.length}`;
  }
  endSearch() {
    const hit = this.found?.[this.at];
    if (hit) { this.rich.move({b:hit.b,o:hit.o}); this.rich.move({b:hit.b,o:hit.o+hit.n},true); }
    this.found = undefined;
  }

  tools() {
    return [
      {label:'Focus',on:this.focusMode,run:() => this.toggleFocus()},
      ...(this.plain ? [] : [{label:'Jump',run:() => this.navigate()}]),
      {gap:true},...textTools(this.app,this.rich),{gap:true},{label:'Stats',run:() => this.showStats()},
    ];
  }
  commands() {
    const {app,rich} = this;
    return [
      ...textCommands(app,rich),
      {label:this.focusMode ? 'Leave focus mode' : 'Focus mode',key:'F7',words:'write distraction free',run:() => this.toggleFocus()},
      {label:'Document statistics',key:'F3',words:'word count characters reading time selection stats',run:() => this.showStats()},
      {label:this.goal ? 'Edit word goal' : 'Set word goal',words:'target writing',run:() => this.setGoal()},
      ...(this.plain ? [] : [
        {label:'Insert table…',run:async () => {
          const size = await app.ask({title:'Insert table',action:'Insert',fields:[{id:'columns',label:'Column names, separated by commas',placeholder:'Item, Owner, Due'},{id:'rows',label:'Empty rows',value:'3'}],
            check:({columns,rows}) => !columns.trim() ? 'Name at least one column' : /^\d{1,2}$/.test(rows) && Number(rows) > 0 ? undefined : 'Use 1 to 99 rows'});
          if (!size) return;
          const names = size.columns.split(',').map(s => s.trim());
          this.insert(block('raw',tableText([names,...Array.from({length:Number(size.rows)},() => names.map(() => ''))])));
          app.say('Click the table to edit its text');
        }},
        {label:'Insert chart',words:'graph',run:() => { this.insert(block('code','type: column\ntitle: Sales\nQ1, 12\nQ2, 18\nQ3, 15\nQ4, 24',{lang:'chart'})); app.say('Click the chart to edit its numbers. Change type to bar or line.'); }},
        {label:'Insert divider',words:'line rule horizontal',run:() => this.insert(block('hr'))},
        {label:'Go to heading…',words:'outline jump',run:() => this.navigate(true)},
        {label:'Jump to heading or task…',key:'F4',words:'outline checklist navigate',run:() => this.navigate()},
        {label:'Next open task',words:'checklist unfinished todo',run:() => this.nextTask()},
        {label:`${app.prefs.outline === false ? 'Show' : 'Hide'} outline`,words:'sidebar',run:() => app.setPref('outline',app.prefs.outline === false)},
        {label:`${app.prefs.bigTitles === false ? 'Large' : 'Small'} titles`,words:'heading size',run:() => app.setPref('bigTitles',app.prefs.bigTitles === false)},
        {label:'Turn into slides',words:'presentation deck convert',run:() => app.toSlides(this)},
      ]),
    ];
  }
  status() {
    const part = this.selected;
    if (part) return count(part.words,'word')+' selected';
    const {words,minutes} = this.stats;
    if (this.goal) return number(words)+' / '+number(this.goal)+' words';
    return count(words,'word')+(this.text?.w >= 54 && words ? ' · '+minutes+' min' : '');
  }
  describe() {
    const {block,caret} = this.rich, {tasks,done} = this.stats;
    const kind = this.plain ? 'Line' : block.type === 'todo' ? (block.checked ? 'Completed task' : 'Open task') : styleName(block);
    return [this.focusMode ? 'Write focus mode. F7 to exit' : 'Write',!this.plain && kind,
      (this.plain ? 'line ' : 'block ')+(caret.b+1)+' of '+this.rich.blocks.length,'character '+(caret.o+1),this.status(),
      tasks.length && done+' of '+tasks.length+' tasks done','F3 statistics',!this.plain && 'F4 headings and tasks'].filter(Boolean).join(', ');
  }
}
