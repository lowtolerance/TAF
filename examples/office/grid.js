// Grid: a spreadsheet for CSV files and .grid workbooks.
import { strWidth } from '@lowtolerance/taf/term/width';
import { BOLD, ITALIC, Screen } from '@lowtolerance/taf/term/screen';
import { COLS, CellError, ROWS, cellName, columnIndex, columnName, shift, signatures, tidyFormula, tokenize } from './formula.js';
import {
  Workbook, chartFrom, defaultWidth, fitWidths, fromCsv, imported, keyOf, literal, loadBook, parseDelimited, saveBook, show, sniff, toCsv,
} from './workbook.js';
import { chartTypes, drawChart } from './charts.js';
import { carryDrawings } from '@lowtolerance/taf/term/drawing';
import { cut } from './flow.js';
import { Inspector, summarize } from './inspect.js';

const clamp = (n,min,max) => Math.max(min,Math.min(max,n));
const fillNames = ['No color','Yellow','Green','Blue','Red','Purple','Gray','Orange'];

export class Grid {
  kind = 'grid';
  inspect = new Inspector(this);
  constructor(app, {name = 'Untitled.grid', path, text} = {}) {
    Object.assign(this,{app,name,path,cur:{c:0,r:0},anchor:{c:0,r:0},top:0,left:0});
    const clock = app.clock ? {now:app.clock} : {};
    this.book = text === undefined || text === '' ? new Workbook(undefined,clock) : this.csv ? fromCsv(text,{...clock,...(/\.tsv$/i.test(name) ? {separator:'\t'} : {})}) : loadBook(text,clock);
    if (/\.tsv$/i.test(name)) this.book.separator = '\t';
    this.places = new Map();
  }
  get csv() { return /\.(csv|tsv)$/i.test(this.name); }
  get dirty() { return this.book.past.at(-1) !== this.mark; }
  markSaved() { this.mark = this.book.past.at(-1); }
  separatorFor(name) {
    if (/\.tsv$/i.test(name)) return '\t';
    // Preserve the delimiter sniffed from a CSV opened for editing. An
    // explicit conversion from TSV to CSV should always produce commas.
    return /\.tsv$/i.test(this.name) ? ',' : this.book.separator ?? ',';
  }
  serialize(name = this.name) {
    return /\.(csv|tsv)$/i.test(name) ? toCsv(this.book,{separator:this.separatorFor(name)}) : saveBook(this.book);
  }
  /** What a CSV file would lose. */
  loses(name = this.name) {
    if (!/\.(csv|tsv)$/i.test(name)) return;
    const lost = [], cells = [...this.book.sheet.cells.values()];
    if (cells.some(cell => cell.v[0] === '=')) lost.push('formulas');
    if (cells.some(cell => Object.keys(cell).length > 1)) lost.push('formatting');
    if (this.book.sheets.some(s => s.charts.length)) lost.push('charts');
    if (this.book.sheets.length > 1) lost.push('other sheets');
    return lost.length ? lost.join(', ').replace(/, ([^,]*)$/,' and $1') : undefined;
  }
  undo() { return this.travel(() => this.book.undo()); }
  redo() { return this.travel(() => this.book.redo()); }
  travel(fn) {
    if (this.edit) { this.edit = undefined; return true; }
    const done = fn();
    this.clip = undefined;
    return done;
  }
  get range() {
    const {cur:a,anchor:b} = this;
    return {c0:Math.min(a.c,b.c),c1:Math.max(a.c,b.c),r0:Math.min(a.r,b.r),r1:Math.max(a.r,b.r)};
  }
  get many() { const {c0,c1,r0,r1} = this.range; return c0 !== c1 || r0 !== r1; }
  // Whole rows and columns stop at the used area when their cells are read.
  get area() {
    const q = this.range, end = this.book.used();
    return {...q,r1:q.r1 === ROWS-1 ? Math.max(q.r0,end.r) : q.r1,c1:q.c1 === COLS-1 ? Math.max(q.c0,end.c) : q.c1};
  }
  width(c) { return this.book.sheet.widths.get(c) ?? defaultWidth; }
  move(c, r, extend = false) {
    this.cur = {c:clamp(c,0,COLS-1),r:clamp(r,0,ROWS-1)};
    if (!extend) this.anchor = this.cur;
    this.follow = true;
  }

  // Columns and rows on screen, with frozen ones first.
  span(total) {
    const {freeze} = this, cols = [];
    let x = this.gutter;
    const put = c => { const w = this.width(c); cols.push({c,x,w:Math.min(w,total-x),full:x+w <= total}); x += w; };
    for (let c = 0; c < freeze.c && x < total; c++) put(c);
    for (let c = Math.max(freeze.c,this.left); c < COLS && x < total; c++) put(c);
    return cols;
  }
  scrollTo(total, height) {
    const {freeze} = this, {c,r} = this.cur, rows = height-freeze.r;
    if (r >= freeze.r) this.top = clamp(this.top,Math.max(freeze.r,r-rows+1),r);
    if (c >= freeze.c) {
      this.left = Math.min(Math.max(this.left,freeze.c),c);
      for (; this.left < c && !this.span(total).some(col => col.c === c && col.full); this.left++) ;
    }
  }

  paint(w, h) {
    const colors = this.app.colors('grid'), {book} = this, {sheet} = book, screen = new Screen(w,h);
    screen.clear({bg:colors.paper});
    this.sync();
    const {edit,cur} = this;
    // The formula bar shows the real content, even when a cell shows a result.
    const bar = {bg:colors.raised};
    screen.fill(0,0,w,1,' ',bar);
    const label = this.many ? `${cellName(this.range.c0,this.range.r0)}:${cellName(Math.min(this.range.c1,COLS-1),this.range.r1)}` : cellName(cur.c,cur.r);
    screen.put(1,0,cut(label.padEnd(9)+' ',11),{...bar,fg:colors.accent,at:BOLD});
    const content = edit ? edit.chars : [...book.raw(cur.c,cur.r)];
    this.bar = {x:12,w:w-13};
    this.paintLine(screen,12,0,w-13,content,edit?.pos,colors,colors.raised);
    const pane = sheet.charts.length && this.app.prefs.charts !== false && w >= 72 ? Math.min(58,Math.floor(w*0.42)) : 0, total = w-pane;
    const rows = Math.max(1,h-3);
    // Keep a visible cursor in view when splitting or opening the inspector.
    // A wheel scroll away from it stays put until the next keyboard move.
    if ((this.total !== total || this.height !== rows) && this.cols?.some(col => col.c === cur.c) && this.rows.includes(cur.r)) this.follow = true;
    this.total = total;
    this.chartArea = undefined;
    this.height = rows;
    this.gutter = Math.max(5,String(Math.min(ROWS,Math.max(this.top,this.follow ? cur.r : 0)+rows+1)).length+2);
    // Yield frozen rows and columns when necessary to leave room for editing.
    // These limits only affect this viewport, never the stored workbook.
    const freeze = this.freeze = {r:Math.min(sheet.freeze.r,rows-1),c:0};
    let free = total-this.gutter-this.width(cur.c);
    while (freeze.c < sheet.freeze.c && free >= this.width(freeze.c)) { free -= this.width(freeze.c); freeze.c++; }
    if (this.follow) { this.scrollTo(total,rows); this.follow = false; }
    this.top = clamp(this.top,freeze.r,ROWS-1);
    this.left = clamp(this.left,freeze.c,COLS-1);
    const cols = this.cols = this.span(total), {range} = this;
    this.rows = Array.from({length:rows},(_,y) => y < freeze.r ? y : this.top+y-freeze.r);
    screen.fill(0,1,total,1,' ',{bg:colors.code});
    for (const {c,x,w:cw} of cols) {
      const on = c >= range.c0 && c <= range.c1;
      if (on) screen.fill(x,1,cw,1,' ',{bg:colors.accent});
      const name = columnName(c);
      if (cw >= name.length) screen.put(x+Math.floor((cw-name.length)/2),1,name,{fg:on ? colors.onAccent : colors.dim,bg:on ? colors.accent : colors.code});
    }
    const sources = edit?.chars[0] === '=' ? this.reads(edit.chars.join('')) : [];
    this.rows.forEach((r,index) => {
      const y = index+2, on = r >= range.r0 && r <= range.r1, stripe = r < freeze.r ? colors.code : r%2 ? colors.alt : colors.paper;
      if (r >= ROWS) return;
      screen.fill(0,y,total,1,' ',{bg:stripe});
      const number = String(r+1);
      screen.fill(0,y,this.gutter-1,1,' ',{bg:on ? colors.accent : colors.code});
      screen.put(this.gutter-2-number.length,y,number,{fg:on ? colors.onAccent : colors.dim,bg:on ? colors.accent : colors.code});
      let spill;
      cols.forEach(({c,x,w:cw,full},i) => {
        const cell = sheet.cells.get(keyOf(c,r)), picked = on && c >= range.c0 && c <= range.c1, main = c === cur.c && r === cur.r;
        const source = sources.findIndex(q => (q.sheet === undefined || book.named(q.sheet) === sheet) && c >= q.c0 && c <= q.c1 && r >= q.r0 && r <= q.r1);
        const bg = source >= 0 ? colors.fills[1+source%6] : picked && !(main && this.many) ? colors.select : cell?.fill ? colors.fills[cell.fill] : c < freeze.c ? colors.code : stripe;
        screen.fill(x,y,cw,1,' ',{bg});
        const value = cell && cell.v !== '' ? book.value(c,r) : null;
        if (value === null) {
          // Long text continues over empty neighbors.
          if (spill) {
            screen.put(x,y,strWidth(spill) > cw ? this.slice(spill,cw) : spill,{fg:colors.ink,bg});
            spill = strWidth(spill) > cw ? spill.slice(this.slice(spill,cw).length) : undefined;
          }
        } else {
          spill = undefined;
          const numeric = typeof value === 'number', error = value instanceof CellError;
          const align = cell.al ?? (numeric ? 'end' : error || typeof value === 'boolean' ? 'center' : 'start');
          let text = show(value,book.format(cell),(full ? cw : this.width(c))-1).split('\n')[0];
          if (this.app.encoding === 'cp437') text = text.replace(/[▁-▇]/g,ch => '.:-=+*#'[ch.charCodeAt(0)-0x2581]);
          const size = strWidth(text);
          let fg = error ? colors.bad : numeric && value < 0 && book.format(cell)?.n === 'currency' ? colors.bad : picked ? colors.onSelect : cell.v[0] === '=' ? colors.head : colors.ink;
          if (picked && error) fg = colors.onSelect;
          if (size > cw-1) {
            if (numeric) text = '#'.repeat(Math.max(1,cw-1));
            else if (!full) text = cut(text,cw);
            else if (align === 'start' && cols[i+1]?.c === c+1 && !sheet.cells.get(keyOf(c+1,r))?.v) { spill = text.slice(this.slice(text,cw).length); text = this.slice(text,cw); }
            else text = cut(text,cw-1);
          }
          const free = Math.max(0,cw-1-strWidth(text));
          screen.put(x+(align === 'end' ? free : align === 'center' ? Math.floor(free/2) : 0),y,this.slice(text,cw),{fg,bg,at:(cell.b ? BOLD : 0) | (cell.i ? ITALIC : 0)});
        }
        if (this.clip && this.clip.sheet === sheet && this.clip.cut && c >= this.clip.range.c0 && c <= this.clip.range.c1 && r >= this.clip.range.r0 && r <= this.clip.range.r1)
          screen.put(x,y,'░'.repeat(cw),{fg:colors.dim,bg});
      });
    });
    if (edit) this.paintEdit(screen,colors);
    else {
      const at = cols.find(col => col.c === cur.c), y = this.rows.indexOf(cur.r);
      if (at && y >= 0 && !this.many) for (let x = at.x; x < at.x+at.w; x++) { const i = screen.get(x,y+2); screen.set(x,y+2,i.ch,colors.onAccent,colors.accent,i.at); }
    }
    this.paintTabs(screen,h-1,total,colors);
    if (pane) this.paintChart(screen,total,1,pane,h-1,colors);
    return screen;
  }
  slice(text, width) {
    let out = '', w = 0;
    for (const ch of text) { const n = strWidth(ch); if (w+n > width) break; out += ch; w += n; }
    return out;
  }
  // A single line of editable text that scrolls to keep the caret visible.
  paintLine(screen, x, y, w, chars, pos, colors, bg) {
    let from = 0;
    if (pos !== undefined) while (strWidth(chars.slice(from,pos).join('')) > w-2) from++;
    let col = x;
    for (let i = from; i <= chars.length; i++) {
      const ch = chars[i] === '\n' ? (this.app.encoding === 'cp437' ? '|' : '↵') : chars[i] ?? ' ', n = strWidth(ch);
      if (col+n > x+w || (i === chars.length && pos === undefined)) break;
      const here = i === pos;
      screen.put(col,y,ch,{fg:here ? colors.onAccent : colors.head,bg:here ? colors.accent : bg});
      col += n;
    }
    return from;
  }
  paintEdit(screen, colors) {
    const {cur,edit} = this, at = this.cols.find(col => col.c === cur.c), y = this.rows.indexOf(cur.r);
    if (!at || y < 0) return;
    const w = Math.min(this.total-at.x,Math.max(at.w,strWidth(edit.chars.join(''))+2));
    screen.fill(at.x,y+2,w,1,' ',{bg:colors.raised});
    this.paintLine(screen,at.x,y+2,w,edit.chars,edit.pos,colors,colors.raised);
    const help = this.hint();
    if (help) {
      const line = y+3 < this.height+2 ? y+3 : y+1, x = Math.max(0,Math.min(at.x,this.total-strWidth(help)-2));
      screen.put(x,line,` ${help.length+2 > this.total ? cut(help,this.total-2) : help} `,{fg:colors.onSelect,bg:colors.select});
    }
  }
  hint() {
    const {edit} = this;
    if (edit?.chars[0] !== '=') return;
    const before = edit.chars.slice(0,edit.pos).join(''), word = /([A-Za-z][A-Za-z0-9]*)$/.exec(before)?.[1];
    if (word && !/^[A-Za-z]{1,2}\d+$/.test(word)) {
      const names = Object.keys(signatures).filter(n => n.startsWith(word.toUpperCase()));
      if (names.length && !(names.length === 1 && names[0] === word.toUpperCase() && !signatures[names[0]].includes('…')))
        return names.length === 1 ? `Tab  ${signatures[names[0]]}` : 'Tab  '+names.slice(0,6).join('  ');
    }
    let depth = 0;
    for (let i = before.length-1; i >= 0; i--) {
      if (before[i] === ')') depth++;
      else if (before[i] === '(' && depth-- === 0) return signatures[/([A-Za-z][\w]*)$/.exec(before.slice(0,i))?.[1].toUpperCase()];
    }
  }
  reads(source) {
    try {
      const list = tokenize(source.slice(1)), out = [];
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        if (t.type !== 'ref') continue;
        const end = list[i+1]?.text === ':' && list[i+2]?.type === 'ref' ? list[i += 2] : t;
        out.push({sheet:t.sheet,c0:Math.min(t.c,end.c),c1:Math.max(t.c,end.c),r0:Math.min(t.r,end.r),r1:Math.max(t.r,end.r)});
      }
      return out;
    } catch { return []; }
  }
  paintTabs(screen, y, w, colors) {
    screen.fill(0,y,w,1,' ',{bg:colors.code});
    let x = 1;
    this.tabs = [];
    this.book.sheets.forEach((s,i) => {
      const on = i === this.book.active, text = ` ${s.name.length > 18 ? cut(s.name,18) : s.name} `;
      if (x+strWidth(text) > w-4) return;
      screen.put(x,y,text,{fg:on ? colors.head : colors.dim,bg:on ? colors.paper : colors.code,at:on ? BOLD : 0});
      this.tabs.push({x,w:strWidth(text),i});
      x += strWidth(text)+1;
    });
    screen.put(x,y,' + ',{fg:colors.accent,bg:colors.code});
    this.tabs.push({x,w:3,add:true});
  }
  paintChart(screen, x, y, w, h, colors) {
    const {charts} = this.book.sheet;
    this.chart = Math.min(this.chart ?? 0,charts.length-1);
    const spec = charts[this.chart];
    screen.fill(x,y,w,h+1,' ',{bg:colors.paper});
    for (let r = y; r < y+h; r++) screen.set(x,r,this.app.encoding === 'cp437' ? '│' : '▏',colors.rule,colors.paper);
    const picture = drawChart(chartFrom(this.book,spec),w-4,Math.min(h-3,22),colors,this.app.encoding);
    for (let r = 0; r < picture.rows; r++) for (let c = 0; c < picture.cols; c++) { const p = picture.get(c,r); if (p.ch) screen.set(x+2+c,y+1+r,p.ch,p.fg,p.bg,p.at); }
    carryDrawings(picture,screen,x+2,y+1);
    const {c0,r0,c1,r1} = spec.range;
    screen.put(x+2,y+h-1,cut(`${charts.length > 1 ? `Chart ${this.chart+1} of ${charts.length}   ` : ''}${cellName(c0,r0)}:${cellName(c1,r1)}   click for options `,w-3),{fg:colors.dim,bg:colors.paper});
    this.chartArea = {x,y,w,h};
  }

  sync() {
    // Each sheet remembers its own place.
    const {sheet} = this.book;
    if (this.sheetName === sheet.name && this.shown === sheet) return;
    if (this.sheetName !== undefined) this.places.set(this.sheetName,{cur:this.cur,anchor:this.anchor,top:this.top,left:this.left});
    Object.assign(this,this.places.get(sheet.name) ?? {cur:{c:0,r:0},anchor:{c:0,r:0},top:0,left:0});
    this.sheetName = sheet.name;
    this.shown = sheet;
    this.chart = 0;
  }

  begin(text, mode) {
    const chars = [...text];
    this.edit = {chars,pos:chars.length,mode,sheet:this.book.sheet,cell:this.cur};
  }
  finish(c = 0, r = 0) {
    const {edit,cur} = this;
    if (edit) {
      let text = edit.chars.join('');
      if (text[0] === '=') {
        // Close brackets for the person.
        const bare = text.replace(/"(?:[^"]|"")*"/g,''), open = (bare.match(/\(/g)?.length ?? 0)-(bare.match(/\)/g)?.length ?? 0);
        if (open > 0) text += ')'.repeat(open);
        text = '='+tidyFormula(text.slice(1));
      }
      if (edit.sheet !== this.book.sheet) throw Error('Return to the original sheet to finish this cell');
      this.book.enter(edit.cell.c,edit.cell.r,text);
      this.edit = undefined;
    }
    if (c || r) {
      const home = r && this.runFrom !== undefined ? this.runFrom : cur.c+c;
      if (c > 0) this.runFrom ??= cur.c;
      else this.runFrom = undefined;
      this.move(home,cur.r+r);
    }
  }
  // While a formula waits for a value, arrows and clicks point at cells.
  get pointing() {
    const {edit} = this;
    if (edit?.chars[0] !== '=' || edit.pos !== edit.chars.length) return false;
    return edit.point || /[=+\-*/^&(,:<>;]$/.test(edit.chars.join('').trimEnd());
  }
  point(c, r, extend) {
    const {edit} = this;
    c = clamp(c,0,COLS-1);
    r = clamp(r,0,ROWS-1);
    const start = edit.point?.at ?? edit.chars.length, from = extend && edit.point ? edit.point.from : {c,r};
    const text = extend && (from.c !== c || from.r !== r) ? cellName(from.c,from.r)+':'+cellName(c,r) : cellName(c,r);
    edit.chars = [...edit.chars.slice(0,start),...text];
    edit.pos = edit.chars.length;
    edit.point = {at:start,c,r,from};
  }

  key(key) {
    const {name,ctrl} = key, extend = key.shift || this.app.marking;
    if (name === 'f3') return this.inspect.toggle();
    if (this.edit && !ctrl) return this.editKey(key,extend);
    if (ctrl) {
      if (this.edit) this.finish();
      if (name === 'b') this.style('b');
      else if (name === 't' || name === 'i') this.style('i');
      else if (name === 'd') this.fill('down');
      else if (name === 'r') this.fill('right');
      else return false;
      return true;
    }
    const {c,r} = this.cur, page = Math.max(1,this.height-(this.freeze ?? this.book.sheet.freeze).r-1);
    const to = {left:[c-1,r],right:[c+1,r],up:[c,r-1],down:[c,r+1],pageup:[c,r-page],pagedown:[c,r+page],home:[0,r],end:[Math.max(0,this.lastIn(r)),r]}[name];
    if (to) { this.runFrom = undefined; this.move(...to,extend); return true; }
    switch (name) {
      case 'tab': this.finish(1); return true;
      case 'backtab': this.finish(-1); return true;
      case 'enter': this.finish(0,1); return true;
      case 'f2': this.begin(this.book.raw(c,r),'edit'); return true;
      case 'delete': case 'backspace': this.clear(); return true;
      case 'escape': if (this.clip) { this.clip = undefined; return true; } return false;
      case 'char':
        if (key.alt) return false;
        this.begin(key.ch,'enter');
        return true;
      case 'paste': this.paste({text:key.text}); return true;
    }
    return false;
  }
  lastIn(r) { let last = 0; for (let c = this.book.used().c; c >= 0; c--) if (this.book.raw(c,r)) { last = c; break; } return last; }
  editKey(key, extend) {
    const {edit} = this, {name} = key, {chars,pos} = edit;
    const put = text => { const list = [...text]; chars.splice(edit.pos,0,...list); edit.pos += list.length; edit.point = undefined; };
    const arrow = {left:[-1,0],right:[1,0],up:[0,-1],down:[0,1]}[name];
    if (arrow && this.pointing) {
      const from = edit.point ?? this.cur;
      this.point(from.c+arrow[0],from.r+arrow[1],extend);
      return true;
    }
    if (arrow && edit.mode === 'enter' && (chars[0] !== '=' || arrow[1])) { this.finish(...arrow); return true; }
    edit.point = undefined;
    switch (name) {
      case 'escape': this.edit = undefined; return true;
      case 'enter': this.finish(0,1); return true;
      case 'tab': {
        const word = /([A-Za-z][A-Za-z0-9]*)$/.exec(chars.slice(0,pos).join(''))?.[1], hit = chars[0] === '=' && word && !/\d$/.test(word) && Object.keys(signatures).find(n => n.startsWith(word.toUpperCase()));
        if (hit) { chars.splice(pos-word.length,word.length,...hit,'('); edit.pos = pos-word.length+hit.length+1; return true; }
        this.finish(1);
        return true;
      }
      case 'backtab': this.finish(-1); return true;
      case 'left': edit.pos = Math.max(0,pos-1); return true;
      case 'right': edit.pos = Math.min(chars.length,pos+1); return true;
      case 'home': edit.pos = 0; return true;
      case 'end': edit.pos = chars.length; return true;
      case 'f2': edit.mode = edit.mode === 'enter' ? 'edit' : 'enter'; return true;
      case 'backspace': if (pos) { chars.splice(pos-1,1); edit.pos--; } return true;
      case 'delete': chars.splice(pos,1); return true;
      case 'char': if (key.alt) return false; put(key.ch); return true;
      case 'paste': put(key.text.replace(/[\r\n\t]+/g,' ').replace(/[\x00-\x1f\x7f-\x9f\ud800-\udfff]/gu,'')); return true;
      case 'up': case 'down': case 'pageup': case 'pagedown': return true;
    }
    return false;
  }

  pointer(e) {
    const {col,row} = e, onChart = this.chartArea && this.total < this.chartArea.x+this.chartArea.w && col >= this.total && row > 0;
    if (e.action === 'wheel') {
      if (onChart) { const n = this.book.sheet.charts.length; this.chart = (this.chart+e.deltaRows+n)%n; return; }
      if (e.shift) this.left = clamp(this.left+e.deltaRows,0,COLS-1);
      else this.top = clamp(this.top+e.deltaRows*3,0,ROWS-1);
      return;
    }
    if (row === 0) {
      if (col < 12) return this.goto();
      if (!this.edit) this.begin(this.book.raw(this.cur.c,this.cur.r),'edit');
      else { this.edit.pos = clamp(col-12,0,this.edit.chars.length); this.edit.mode = 'edit'; this.edit.point = undefined; }
      return;
    }
    if (onChart) return this.chartMenu();
    if (row === this.height+2) {
      const tab = this.tabs.find(t => col >= t.x && col < t.x+t.w);
      if (!tab) return;
      this.finish();
      if (tab.add) this.book.addSheet();
      else if (tab.i === this.book.active) return this.sheetMenu();
      else this.book.active = tab.i;
      return;
    }
    const at = this.cols.find(c => col >= c.x && col < c.x+c.w), r = this.rows[row-2];
    if (this.edit && at && row > 1 && this.pointing) return this.point(at.c,r,e.shift);
    this.finish();
    this.runFrom = undefined;
    if (row === 1) {
      if (!at) { this.anchor = {c:0,r:0}; this.cur = {c:COLS-1,r:ROWS-1}; return; }
      this.anchor = {c:e.shift ? this.anchor.c : at.c,r:0};
      this.cur = {c:at.c,r:ROWS-1};
    } else if (col < this.gutter) {
      this.anchor = {c:0,r:e.shift ? this.anchor.r : r};
      this.cur = {c:COLS-1,r};
    } else if (at) {
      this.move(at.c,r,e.shift || this.app.marking);
      if (e.double) this.begin(this.book.raw(at.c,r),'edit');
    }
  }

  *cells() {
    const {c0,c1,r0,r1} = this.area;
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) yield {c,r,key:keyOf(c,r),cell:this.book.sheet.cells.get(keyOf(c,r))};
  }
  big() {
    const {c0,c1,r0,r1} = this.area;
    if ((c1-c0+1)*(r1-r0+1) <= 200000) return false;
    this.app.say('Select a smaller area first');
    return true;
  }
  clear() {
    if (this.big()) return;
    this.book.change([...this.cells()].filter(x => x.cell).map(({key,cell}) => {
      const {v,...format} = cell;
      return [key,Object.keys(format).length ? {...format,v:''} : undefined];
    }));
  }
  format(patch) {
    if (this.big()) return;
    this.book.change([...this.cells()].map(({key,cell}) => {
      const next = {v:'',...cell,...patch};
      for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
      return [key,next.v === '' && Object.keys(next).length === 1 ? undefined : next];
    }));
  }
  style(name) {
    const on = this.book.sheet.cells.get(keyOf(this.cur.c,this.cur.r))?.[name];
    this.format({[name]:on ? undefined : true});
  }
  number(n, d, sign) { this.format({n,d,sign}); }
  decimals(by) {
    const cell = this.book.sheet.cells.get(keyOf(this.cur.c,this.cur.r)), look = this.book.format(cell);
    if (look?.n?.startsWith('date')) return this.app.say('Dates have no decimals');
    const n = look?.n ?? 'number', d = look?.d ?? (n === 'currency' || (n === 'number' && look?.n) ? 2 : /\.(\d+)/.exec(this.book.text(this.cur.c,this.cur.r))?.[1].length ?? 0);
    this.number(n,clamp(d+by,0,10),look?.sign);
  }
  fill(way) {
    if (this.big()) return;
    const {c0,c1,r0,r1} = this.area, down = way === 'down', {book} = this, single = down ? r0 === r1 : c0 === c1;
    if (single && (down ? r0 : c0) === 0) return this.app.say(`Select the cell to copy and the ones ${down ? 'below' : 'to its right'}`);
    const edits = [];
    for (let i = down ? c0 : r0; i <= (down ? c1 : r1); i++) {
      const start = (down ? r0 : c0)-(single ? 1 : 0), end = down ? r1 : c1;
      const at = k => down ? [i,k] : [k,i], first = book.sheet.cells.get(keyOf(...at(start))), second = book.sheet.cells.get(keyOf(...at(start+1)));
      // Two numbers in a row set the step for the rest.
      const a = first && literal(first.v), b = second && literal(second.v);
      const series = !single && end-start > 1 && typeof a?.value === 'number' && typeof b?.value === 'number' && first.v[0] !== '=' && second.v[0] !== '=';
      for (let k = start+(series ? 2 : 1); k <= end; k++) {
        const n = k-start;
        let next = first;
        if (series) next = {...first,v:show(Number((a.value+(b.value-a.value)*n).toPrecision(14)),a.auto?.n.startsWith('date') ? a.auto : undefined)};
        else if (first?.v[0] === '=') next = {...first,v:'='+shift(first.v.slice(1),down ? 0 : n,down ? n : 0)};
        if (series && a.auto && !a.auto.n.startsWith('date')) Object.assign(next,first.n ? {} : a.auto);
        edits.push([keyOf(...at(k)),next]);
      }
    }
    book.change(edits);
  }

  copy(isCut = false) {
    if (this.big()) return {text:''};
    const range = this.area, {book} = this;
    this.clip = {sheet:book.sheet,range,cut:isCut};
    const rows = [], cells = [];
    for (let r = range.r0; r <= range.r1; r++) {
      rows.push([]);
      cells.push([]);
      for (let c = range.c0; c <= range.c1; c++) { rows.at(-1).push(book.text(c,r)); cells.at(-1).push(book.sheet.cells.get(keyOf(c,r))); }
    }
    return {text:toCsv(book,{range,separator:'\t',eol:'\n',shown:true}),kind:'cells',rows,cells,from:{c:range.c0,r:range.r0},source:this,cut:isCut,sheet:book.sheet};
  }
  cut() { return this.copy(true); }
  paste(data) {
    if (this.edit && data.text) return this.editKey({name:'paste',text:data.text});
    const {c0,r0,c1,r1} = this.area, {book} = this, edits = new Map();
    let block = data.cells;
    if (!block) {
      const text = data.rows ? undefined : data.text.replace(/\n$/,'');
      const separator = !text ? undefined : text.includes('\t') ? '\t' : /\n/.test(text) && sniff(text) === ',' && /^[^\s,]+(,[^\s,]+)+$/m.test(text) ? ',' : '\t';
      const rows = data.rows ?? parseDelimited(text,separator);
      block = rows.map(row => row.map(v => v === '' ? undefined : {v:imported(v)}));
    }
    if (!block.length) return;
    const h = block.length, w = Math.max(...block.map(row => row.length));
    if (r0+h > ROWS || c0+w > COLS) return this.app.say('There is not enough room to paste here');
    // Fill a larger selection when it holds a whole number of copies.
    const down = (r1-r0+1)%h === 0 && !data.cut ? (r1-r0+1)/h : 1, across = (c1-c0+1)%w === 0 && !data.cut ? (c1-c0+1)/w : 1;
    if (data.cut && data.source === this && data.sheet === book.sheet) block.forEach((row,r) => row.forEach((_,c) => edits.set(keyOf(data.from.c+c,data.from.r+r),undefined)));
    for (let a = 0; a < down; a++) for (let b = 0; b < across; b++) block.forEach((row,r) => { for (let c = 0; c < w; c++) {
      const cell = row[c], x = c0+b*w+c, y = r0+a*h+r;
      const v = cell?.v[0] === '=' && data.from && !data.cut ? '='+shift(cell.v.slice(1),x-data.from.c-c,y-data.from.r-r) : cell?.v;
      edits.set(keyOf(x,y),cell && (v === cell.v ? cell : {...cell,v}));
    } });
    book.change(edits);
    this.anchor = {c:c0,r:r0};
    this.cur = {c:c0+w*across-1,r:r0+h*down-1};
    this.clip = undefined;
    if (data.cut) return 'moved';
  }

  search(query) {
    this.found = undefined;
    if (!query) return '';
    const needle = query.toLowerCase(), {book} = this;
    this.found = [...book.sheet.cells].filter(([key,cell]) => cell.v !== '' && (cell.v.toLowerCase().includes(needle) || book.text(key%COLS,Math.floor(key/COLS)).toLowerCase().includes(needle)))
      .map(([key]) => key).sort((a,b) => a-b);
    const here = keyOf(this.cur.c,this.cur.r);
    this.at = Math.max(0,this.found.findIndex(key => key >= here))-1;
    return this.step(1);
  }
  step(by) {
    const {found} = this;
    if (!found) return '';
    if (!found.length) return 'No matches';
    this.at = (this.at+by+found.length)%found.length;
    this.move(found[this.at]%COLS,Math.floor(found[this.at]/COLS));
    return `${this.at+1} of ${found.length}`;
  }
  endSearch() { this.found = undefined; }

  async goto() {
    const parse = text => {
      const m = /^([a-z]{1,3})(\d{1,6})(?::([a-z]{1,3})(\d{1,6}))?$/i.exec(text.trim());
      if (!m) return;
      const spot = {c:columnIndex(m[1]),r:m[2]-1}, end = m[3] ? {c:columnIndex(m[3]),r:m[4]-1} : spot;
      return [spot,end].every(p => p.c < COLS && p.r >= 0 && p.r < ROWS) ? [spot,end] : undefined;
    };
    const result = await this.app.ask({title:'Go to cell',action:'Go',fields:[{id:'cell',label:'Cell or range',placeholder:'B12 or A1:C9'}],check:({cell}) => parse(cell) ? undefined : 'Use a cell such as B12'});
    if (!result) return;
    this.finish();
    const [a,b] = parse(result.cell);
    this.move(b.c,b.r);
    this.anchor = a;
  }
  async sort(down) {
    const {book} = this, end = book.used(), many = this.many && this.range.r1 !== ROWS-1;
    let range = many ? this.area : {c0:0,r0:book.sheet.freeze.r,c1:end.c,r1:end.r};
    if (range.r1 <= range.r0) return this.app.say('There is nothing to sort');
    const column = clamp(this.cur.c,range.c0,range.c1);
    // Text over numbers, or over dates, is a heading.
    const first = book.value(column,range.r0), next = book.value(column,range.r0+1);
    const others = Array.from({length:range.c1-range.c0+1},(_,i) => [book.value(range.c0+i,range.r0),book.value(range.c0+i,range.r0+1)]);
    const header = typeof first === 'string' && (typeof next === 'number' || others.every(([v]) => v === null || typeof v === 'string') && others.some(([,v]) => typeof v === 'number'));
    if (header) range = {...range,r0:range.r0+1};
    if (book.sort(range,column,down)) this.app.say(`Sorted by column ${columnName(column)}${header ? ', keeping the heading' : ''}`);
  }
  addChart(type) {
    const {book} = this;
    let range = this.area;
    if (!this.many) {
      // Start from the block of data around the cursor.
      const {c,r} = this.cur, end = book.used(), row = y => { for (let x = 0; x <= end.c; x++) if (book.raw(x,y)) return true; return false; };
      if (!row(r)) return this.app.say('Select the numbers to chart first');
      range = {c0:0,c1:end.c,r0:r,r1:r};
      while (range.r0 > 0 && row(range.r0-1)) range.r0--;
      while (range.r1 < end.r && row(range.r1+1)) range.r1++;
    }
    if (!chartFrom(book,{type,range}).series.some(s => s.values.some(v => v !== undefined))) return this.app.say('Select some numbers to chart');
    this.chart = book.sheet.charts.length;
    book.change([],{meta:{charts:[...book.sheet.charts,{type,title:'',range}]}});
    if (this.app.prefs.charts === false) this.app.setPref('charts',true);
  }
  async chartMenu() {
    const {book} = this, {charts} = book.sheet, chart = charts[this.chart], set = patch => book.change([],{meta:{charts:charts.map(c => c === chart ? {...c,...patch} : c)}});
    const item = await this.app.pick({title:'Chart',items:[
      ...chartTypes.map(type => ({label:`Show as ${type} chart`,run:() => set({type}),off:type === chart.type,detail:type === chart.type ? 'current' : ''})),
      {label:'Title…',run:async () => { const r = await this.app.ask({title:'Chart title',fields:[{id:'title',label:'Title',value:chart.title}]}); if (r) set({title:r.title}); }},
      {label:'Use selected cells',detail:`${cellName(this.range.c0,this.range.r0)}:${cellName(this.area.c1,this.area.r1)}`,off:!this.many,run:() => set({range:this.area})},
      {label:'Copy for Write or Deck',run:() => { this.app.copy({text:'',kind:'chart',chart:chartFrom(book,chart)}); this.app.say('Copied. Paste it into a document or slide.'); }},
      {label:'Delete chart',run:() => book.change([],{meta:{charts:charts.filter(c => c !== chart)}})},
    ]});
    await item?.run();
  }
  async sheetMenu() {
    const {book} = this, item = await this.app.pick({title:book.sheet.name,items:[
      {label:'Rename…',run:async () => {
        const r = await this.app.ask({title:'Rename sheet',fields:[{id:'name',label:'Name',value:book.sheet.name}]});
        if (r && r.name !== book.sheet.name && !book.renameSheet(r.name.trim())) this.app.say('Use a different name, up to 40 characters');
      }},
      {label:'Delete sheet',off:book.sheets.length === 1,run:() => { book.removeSheet(); this.app.say('Deleted the sheet. Ctrl+Z brings it back.'); }},
      {label:'New sheet',run:() => book.addSheet()},
    ]});
    await item?.run();
  }
  resize(by) {
    const {c0,c1} = this.area, widths = new Map(this.book.sheet.widths);
    for (let c = c0; c <= Math.min(c1,c0+200); c++) widths.set(c,clamp(this.width(c)+by,3,60));
    this.book.change([],{meta:{widths}});
  }
  structure(axis, insert) {
    const {c0,c1,r0,r1} = this.range, row = axis === 'row', at = row ? r0 : c0, n = row ? r1-r0+1 : c1-c0+1;
    if (n >= (row ? ROWS : COLS)) return this.app.say(`Select part of a ${row ? 'column' : 'row'} first`);
    if (!this.book.restructure(axis,at,insert ? n : -n)) return this.app.say('The sheet is full');
    this.move(row ? this.cur.c : c0,row ? r0 : this.cur.r);
  }

  tools() {
    const cell = this.book.sheet.cells.get(keyOf(this.cur.c,this.cur.r)), n = this.book.format(cell)?.n;
    return [
      this.inspect.tool(), {gap:true},
      {label:'B',bold:true,on:cell?.b,run:() => this.style('b')}, {label:'I',italic:true,on:cell?.i,run:() => this.style('i')}, {label:this.app.encoding === 'cp437' ? 'Color v' : 'Color ▾',run:() => this.colorMenu()}, {gap:true},
      {label:'$',on:n === 'currency',run:() => this.number(n === 'currency' ? undefined : 'currency',undefined,undefined)}, {label:'%',on:n === 'percent',run:() => this.number(n === 'percent' ? undefined : 'percent')},
      {label:',',on:n === 'comma',run:() => this.number(n === 'comma' ? undefined : 'comma')}, {label:'.0+',run:() => this.decimals(1)}, {label:'.0-',run:() => this.decimals(-1)}, {gap:true},
      {label:'Σ Sum',run:() => this.sum()}, {label:this.app.encoding === 'cp437' ? 'Sort +' : '↑ Sort',run:() => this.sort(false)}, {label:this.app.encoding === 'cp437' ? 'Sort -' : '↓ Sort',run:() => this.sort(true)}, {gap:true},
      {label:this.app.encoding === 'cp437' ? 'Chart v' : 'Chart ▾',run:async () => { const item = await this.app.pick({title:'New chart',items:chartTypes.map(type => ({label:type[0].toUpperCase()+type.slice(1),type}))}); if (item) this.addChart(item.type); }},
    ];
  }
  async colorMenu() {
    const item = await this.app.pick({title:'Cell color',items:fillNames.map((label,i) => ({label,i}))});
    if (item) this.format({fill:item.i || undefined});
  }
  /** Add totals below a selection, or below the numbers above the cursor. */
  sum() {
    const {book} = this, edits = [];
    if (this.many) {
      const {c0,c1,r0,r1} = this.area;
      const blank = Array.from({length:c1-c0+1},(_,i) => book.raw(c0+i,r1)).every(v => !v), last = blank ? r1-1 : r1, row = blank ? r1 : r1+1;
      for (let c = c0; c <= c1; c++) {
        let any = false;
        for (let r = r0; r <= last; r++) if (typeof book.value(c,r) === 'number') any = true;
        if (!any) continue;
        if (book.raw(c,row)) return this.app.say('The row below the selection is not empty');
        edits.push([keyOf(c,row),{...book.sheet.cells.get(keyOf(c,row)),v:`=SUM(${cellName(c,r0)}:${cellName(c,last)})`}]);
      }
      if (!edits.length) return this.app.say('There are no numbers to add up');
      book.change(edits);
      return this.move(this.cur.c < c0 ? c0 : this.cur.c,row);
    }
    const {c,r} = this.cur;
    let top = r;
    while (top > 0 && typeof book.value(c,top-1) === 'number') top--;
    if (top === r) return this.begin('=SUM(','edit');
    this.begin(`=SUM(${cellName(c,top)}:${cellName(c,r-1)})`,'edit');
  }
  commands() {
    const {app,book} = this, {freeze} = book.sheet;
    return [
      {label:'Go to cell…',key:'Ctrl+G',id:'goto',run:() => this.goto()}, {label:'Edit cell',key:'F2',run:() => this.begin(book.raw(this.cur.c,this.cur.r),'edit')},
      ...this.inspect.commands(),
      {label:'Fill down',key:'Ctrl+D',words:'copy series',run:() => this.fill('down')}, {label:'Fill right',key:'Ctrl+R',words:'copy series',run:() => this.fill('right')},
      {label:'Sum',words:'total add autosum',run:() => this.sum()}, {label:'Sort ascending',words:'order a-z',run:() => this.sort(false)}, {label:'Sort descending',words:'order z-a',run:() => this.sort(true)},
      ...chartTypes.map(type => ({label:`Chart: ${type}`,words:'graph plot insert',run:() => this.addChart(type)})),
      ...(book.sheet.charts.length ? [{label:'Chart options…',run:() => this.chartMenu()},{label:`${app.prefs.charts === false ? 'Show' : 'Hide'} charts`,run:() => app.setPref('charts',app.prefs.charts === false)}] : []),
      {label:'Insert rows above',run:() => this.structure('row',true)}, {label:'Insert columns before',run:() => this.structure('column',true)},
      {label:'Delete rows',words:'remove',run:() => this.structure('row',false)}, {label:'Delete columns',words:'remove',run:() => this.structure('column',false)},
      {label:'Bold',key:'Ctrl+B',run:() => this.style('b')}, {label:'Italic',key:'Ctrl+T',run:() => this.style('i')}, {label:'Cell color…',words:'fill highlight background',run:() => this.colorMenu()},
      ...[['Plain number','number',2],['Thousands','comma',0],['Currency $','currency',2],['Currency €','currency',2,'€'],['Currency £','currency',2,'£'],['Percent','percent',0],['Date','date'],['Date and time','datetime'],['Automatic']]
        .map(([label,n,d,sign]) => ({label:`Format: ${label}`,words:'number',run:() => this.number(n,d,sign)})),
      {label:'More decimals',run:() => this.decimals(1)}, {label:'Fewer decimals',run:() => this.decimals(-1)},
      ...['start','center','end'].map((al,i) => ({label:`Align ${['left','center','right'][i]}`,run:() => this.format({al})})),
      {label:'Clear formatting',run:() => this.format({n:undefined,d:undefined,sign:undefined,b:undefined,i:undefined,al:undefined,fill:undefined})},
      {label:'Wider column',run:() => this.resize(3)}, {label:'Narrower column',run:() => this.resize(-3)}, {label:'Fit columns to content',words:'auto width',run:() => { const {c0,c1} = this.area; fitWidths(book,new Set(Array.from({length:c1-c0+1},(_,i) => c0+i))); }},
      {label:freeze.r || freeze.c ? 'Unfreeze' : 'Freeze above and left of cell',words:'lock header rows',run:() => {
        const on = freeze.r || freeze.c, next = on ? {r:0,c:0} : {r:Math.min(20,this.cur.r),c:Math.min(8,this.cur.c)};
        if (!on && !next.r && !next.c) return app.say('Move below the rows and right of the columns to keep in view');
        book.change([],{meta:{freeze:next}});
      }},
      {label:'New sheet',run:() => book.addSheet()}, {label:'Sheet options…',words:'rename delete tab',run:() => this.sheetMenu()},
      {label:'Function list…',duringEdit:true,words:'formula help reference',run:async () => {
        const item = await app.pick({title:'Functions',items:Object.entries(signatures).map(([name,label]) => ({label,name}))});
        if (!item) return;
        if (!this.edit) this.begin('=','edit');
        this.edit.chars.splice(this.edit.pos,0,...item.name,'(');
        this.edit.pos += item.name.length+1;
      }},
    ];
  }
  inspector(w,h) {
    this.sync();
    return this.inspect.layout(w,h);
  }
  describe() {
    const {c,r} = this.cur, {c0,c1,r0,r1} = this.range;
    const location = this.many ? cellName(c0,r0)+':'+cellName(c1,r1) : cellName(c,r);
    const value = this.edit ? 'Editing' : this.book.text(c,r).slice(0,80) || 'Blank';
    return `Grid, ${this.book.sheet.name}, ${location}, ${value}`.replace(/[\x00-\x1f\x7f-\x9f\ud800-\udfff]/gu,' ');
  }
  summary() {
    const {c0,c1,r0,r1} = this.area, {book} = this;
    if ((c1-c0+1)*(r1-r0+1) > 200000) return {message:'Select up to 200,000 cells'};
    const key = [c0,c1,r0,r1,book.version,book.active].join();
    if (this.statKey !== key) {
      const range = cellName(c0,r0)+(c0 === c1 && r0 === r1 ? '' : ':'+cellName(c1,r1));
      function* values() {
        for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) yield book.value(c,r);
      }
      this.stat = summarize(values(),{title:'Selection '+range,scope:`${r1-r0+1} row${r1 === r0 ? '' : 's'} x ${c1-c0+1} column${c1 === c0 ? '' : 's'}`});
      this.statKey = key;
    }
    return this.stat;
  }
  status() {
    if (this.edit) return this.pointing ? 'Arrows or a click choose a cell' : 'Enter keeps it   Esc cancels';
    if (!this.many) return '';
    const {sum,n,count,message} = this.summary();
    if (message) return message;
    const look = this.book.format(this.book.sheet.cells.get(keyOf(this.cur.c,this.cur.r)));
    const say = (v,width) => Number.isFinite(v) ? show(Number(v.toPrecision(12)),look?.n?.startsWith('date') ? undefined : look,width) : 'Overflow';
    return n ? `Sum ${say(sum,14)}   Average ${say(sum/n,9)}   Count ${count}` : count ? `Count ${count}` : '';
  }
}
