// Write: a word processor for Markdown and plain text files.
import { strWidth } from '@lowtolerance/taf/term/width';
import { BOLD, Screen } from '@lowtolerance/taf/term/screen';
import { block, lists, parse, serialize, textOf } from './markdown.js';
import { cut, flow } from './flow.js';
import { chartSource } from './charts.js';
import { Pane, textCommands, textTools } from './pane.js';
import { Rich } from './rich.js';
import { parseDelimited } from './workbook.js';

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
      colors:this.app.colors('write'),active,Screen,gap:this.plain ? () => 0 : spacing,
      big:b => b.type === 'h' && b.level === 1 && this.app.prefs.bigTitles !== false && w >= 40 && b.chars.length > 0 && b.chars.length <= Math.floor(w/5),
    }));
  }
  get dirty() { return this.rich.blocks !== this.saved; }
  serialize() { return serialize({...this.rich.doc,blocks:this.rich.blocks},{plain:this.plain}); }
  markSaved() { this.saved = this.rich.blocks; }
  undo() { return this.rich.undo(); }
  redo() { return this.rich.redo(); }

  outline() { return this.rich.blocks.map((b,i) => ({b,i})).filter(({b}) => b.type === 'h' && b.chars.length); }
  paint(w, h) {
    const colors = this.app.colors('write'), screen = new Screen(w,h);
    screen.clear({bg:colors.desk});
    const heads = this.app.prefs.outline !== false && w >= 104 ? this.outline() : [];
    this.side = heads.length > 1 ? 26 : 0;
    const room = w-this.side, sheet = Math.min(room,room >= 90 ? 84 : room), left = this.side+Math.floor((room-sheet)/2);
    const margin = sheet >= 70 ? 6 : sheet >= 46 ? 3 : 1, top = h >= 16 ? 1 : 0;
    screen.fill(left,0,sheet,h,' ',{bg:colors.paper});
    this.text = {x:left+margin,y:top,w:sheet-margin*2,h:h-top};
    this.pane.paint(screen,{...this.text,colors,active:true,found:this.found,current:this.at});
    if (this.rich.blocks.length === 1 && !this.rich.block.chars.length && this.rich.block.type === 'p')
      screen.put(this.text.x+1,top,cut(this.plain ? 'Start typing' : 'Start typing. Try "# " for a heading or "- " for a list.  ',this.text.w-1),{fg:colors.dim,bg:colors.paper});
    if (this.side) {
      screen.put(2,1,'Outline',{fg:colors.dim,bg:colors.desk});
      const here = heads.findLast(({i}) => i <= this.rich.caret.b)?.i, at = Math.max(0,heads.findIndex(x => x.i === here));
      const from = Math.max(0,Math.min(at-Math.floor((h-4)/2),heads.length-(h-4)));
      this.heads = heads.slice(from,from+Math.max(1,h-4));
      this.heads.forEach(({b,i},row) => {
        const on = i === here, inset = Math.min(3,b.level-1)*2, text = textOf(b), space = this.side-4-inset;
        screen.put(1,row+3,on ? '▌' : ' ',{fg:colors.accent,bg:colors.desk});
        screen.put(2+inset,row+3,strWidth(text) > space ? cut(text,space) : text,{fg:on ? colors.head : colors.soft,bg:colors.desk,at:on ? BOLD : 0});
      });
    }
    return screen;
  }
  key(key) { return this.pane.key(key); }
  pointer(e) {
    if (e.action === 'wheel') return this.pane.wheel(e.deltaRows);
    if (e.col < this.side) {
      const head = this.heads[e.row-3];
      if (head) { this.rich.move({b:head.i,o:0}); this.pane.scroll = Infinity; this.pane.seen = undefined; }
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

  tools() { return textTools(this.app,this.rich); }
  commands() {
    const {app,rich} = this;
    return [
      ...textCommands(app,rich),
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
        {label:'Go to heading…',words:'outline jump',run:async () => {
          const item = await app.pick({title:'Go to heading',items:this.outline().map(({b,i}) => ({label:'  '.repeat(b.level-1)+textOf(b),i})),empty:'No headings yet'});
          if (item) { rich.move({b:item.i,o:0}); }
        }},
        {label:`${app.prefs.outline === false ? 'Show' : 'Hide'} outline`,words:'sidebar',run:() => app.setPref('outline',app.prefs.outline === false)},
        {label:`${app.prefs.bigTitles === false ? 'Large' : 'Small'} titles`,words:'heading size',run:() => app.setPref('bigTitles',app.prefs.bigTitles === false)},
        {label:'Turn into slides',words:'presentation deck convert',run:() => app.toSlides(this)},
      ]),
    ];
  }
  status() {
    const {rich} = this, part = rich.range ? rich.copy() : undefined;
    if (this.countOf !== rich.blocks) {
      this.countOf = rich.blocks;
      this.words = rich.blocks.reduce((n,b) => n+(textOf(b).match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)?.length ?? 0),0);
    }
    const count = part === undefined ? this.words : part.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)?.length ?? 0;
    return `${count.toLocaleString('en')} word${count === 1 ? '' : 's'}${part === undefined ? '' : ' selected'}`;
  }
}
