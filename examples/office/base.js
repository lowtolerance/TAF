// Base: browse, edit and query SQLite databases. Records save as you go.
import { fork } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strWidth } from '@lowtolerance/taf/term/width';
import { BOLD, Screen } from '@lowtolerance/taf/term/screen';
import { block } from './markdown.js';
import { cut, flow } from './flow.js';
import { Pane } from './pane.js';
import { Inspector, summarize } from './inspect.js';
import { Rich } from './rich.js';
import { literal, parseDelimited, sniff } from './workbook.js';

const editHint = 'Enter saves the field. Esc cancels.';
const shortName = name => name.slice(0,64).replace(/[\x00-\x1f\x7f-\x9f\ud800-\udfff]/gu,' ');
const clamp = (n,min,max) => Math.max(min,Math.min(max,n));
const types = {text:'TEXT',string:'TEXT',number:'REAL',decimal:'REAL',real:'REAL',money:'REAL',integer:'INTEGER',int:'INTEGER',whole:'INTEGER',date:'DATE',yes:'BOOLEAN',boolean:'BOOLEAN',bool:'BOOLEAN'};
const isNumber = type => /int|real|num|dec|doub|floa|money/i.test(type) || /^bool/i.test(type);

/** "name text, price number" becomes typed columns. */
export function parseColumns(text) {
  const out = [], seen = new Set();
  for (const part of text.split(',').map(s => s.trim()).filter(Boolean)) {
    const words = part.split(/\s+/), type = words.length > 1 ? types[words.at(-1).toLowerCase().replace(/\/.*/,'')] : undefined;
    const name = (type ? words.slice(0,-1) : words).join(' ');
    if (!name || name.length > 60 || /[\x00-\x1f"]/.test(name)) throw Error(`“${part}” is not a column name`);
    if (seen.has(name.toLowerCase())) throw Error(`There are two columns called “${name}”`);
    seen.add(name.toLowerCase());
    out.push({name,type:type ?? 'TEXT'});
  }
  if (!out.length) throw Error('Name at least one column');
  return out;
}
export function display(value, column) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') return value.blob !== undefined ? `${value.blob} bytes` : value.text+'…';
  if (/^bool/i.test(column?.type ?? '') && (value === 0 || value === 1)) return value ? '■ yes' : '□ no';
  return String(value);
}
/** Read typed text as the column expects it. */
export function parseValue(text, column) {
  if (text === '') return null;
  if (/^bool/i.test(column.type)) return /^(1|y|yes|true|on)$/i.test(text.trim()) ? 1 : /^(0|n|no|false|off)$/i.test(text.trim()) ? 0 : (() => { throw Error(`${column.name} takes yes or no`); })();
  if (isNumber(column.type)) {
    const clean = text.replace(/[$€£,\s]/g,'');
    if (/^[-+]?\d+$/.test(clean)) return Number.isSafeInteger(Number(clean)) ? Number(clean) : BigInt(clean);
    if (Number.isFinite(Number(clean)) && clean) return Number(clean);
    throw Error(`${column.name} takes a number`);
  }
  return text;
}

function connect(source) {
  let child, pending, serial = 0, opened;
  const settle = (error,result) => {
    if (!pending) return;
    const {resolve,reject,timer} = pending;
    clearTimeout(timer);
    pending = undefined;
    error ? reject(Error(error)) : resolve(result);
  };
  function start() {
    const proc = child = fork(new URL('./base-runner.js',import.meta.url),[],{serialization:'advanced',execArgv:['--disable-warning=ExperimentalWarning'],stdio:['ignore','ignore','ignore','ipc']});
    proc.on('message',data => { if (proc === child && data.id === serial) settle(data.error,data.result); });
    const gone = () => { if (proc === child) { child = opened = undefined; settle('The database process stopped. Try that again.'); } };
    proc.on('error',gone);
    proc.on('exit',gone);
  }
  function send(method, options, ms) {
    if (!child) start();
    return new Promise((resolve,reject) => {
      const timer = setTimeout(() => { const old = child; child = opened = undefined; old?.kill('SIGKILL'); settle('That took too long, so it was stopped. Try a smaller query.'); },ms);
      pending = {resolve,reject,timer};
      child.send({id:++serial,method,options});
    });
  }
  let queue = Promise.resolve();
  return {
    request(method, options = {}, ms = 8000) {
      const work = queue.then(async () => {
        if (!child || !opened) {
          await send('open',{...source,...(source.used ? {create:false,setup:undefined} : {})},ms);
          opened = source.used = true;
        }
        return send(method,options,ms);
      });
      queue = work.catch(() => {});
      return work;
    },
    /** Resolves once the process is gone. Windows keeps the file locked until then. */
    close() {
      const old = child;
      child = opened = undefined;
      settle('Closed');
      if (!old || old.exitCode !== null || old.signalCode !== null) return Promise.resolve();
      return new Promise(resolve => {
        // A process stuck in a long query cannot answer, so stop it.
        const timer = setTimeout(() => old.kill('SIGKILL'),1000);
        old.once('exit',() => { clearTimeout(timer); resolve(); });
        if (old.connected) old.disconnect();
      });
    },
  };
}

export class Base {
  kind = 'base';
  inspect = new Inspector(this);
  summaries = new WeakMap();
  dirty = false; // every change is written at once
  constructor(app, {name = 'Untitled.db', path, setup, create} = {}) {
    Object.assign(this,{app,name,path,mode:'table',focus:'grid',tables:[],pick:0,row:0,col:0,top:0,left:0,filter:'',past:[],future:[],labels:{}});
    if (!path) this.temporary = mkdtempSync(join(tmpdir(),'taf-office-'));
    this.file = path ?? join(this.temporary,'data.db');
    this.db = connect({file:this.file,create:create || !path,setup});
    this.sql = new Rich({blocks:[block('p','')],links:['']},{plain:true});
    this.sqlPane = new Pane(app,this.sql,(w,active) => flow(this.sql.blocks,w,{colors:app.colors('base'),active,Screen,gap:() => 0}));
  }
  async start() {
    const [major,minor] = process.versions.node.split('.').map(Number);
    if (major < 22 || (major === 22 && minor < 13)) { await this.close(); throw Error('Base needs Node.js 22.13 or newer'); }
    try { await this.refresh(); }
    catch (error) { await this.close(); throw error; }
    return this;
  }
  async close() {
    await this.db.close();
    // A virus scanner may still hold the temporary copy. The system clears it later.
    if (this.temporary) try { rmSync(this.temporary,{recursive:true,force:true,maxRetries:3}); } catch { /* left in the temporary folder */ }
  }
  async refresh(name = this.table?.name) {
    this.tables = await this.db.request('tables');
    this.pick = Math.max(0,this.tables.findIndex(t => t.name === name));
    this.page = undefined;
    if (this.tables.length) await this.open(this.pick,true);
    else { this.table = undefined; this.count = 0; }
  }
  async open(index, keep = false) {
    this.pick = index;
    this.mode = this.mode === 'query' && keep ? 'query' : 'table';
    if (this.table?.name !== this.tables[index].name) Object.assign(this,{filter:'',sort:undefined,row:0,col:0,top:0,left:0,labels:{}});
    await this.load(this.row,true);
  }
  // Keep a window of rows around the cursor. The rest stays in the file.
  async load(row = this.row, force = false) {
    if (!this.tables.length) return;
    const {page} = this;
    if (!force && page && row >= page.offset && row < page.offset+page.rows.length && (this.top < page.offset ? page.offset === 0 : this.top+60 <= page.offset+page.rows.length || page.offset+page.rows.length >= page.count)) return;
    const next = await this.db.request('rows',{name:this.tables[this.pick].name,offset:Math.max(0,row-80),filter:this.filter,sort:this.sort});
    this.page = next;
    this.table = next.table;
    this.count = next.count;
    this.row = clamp(row,0,Math.max(0,this.count-(this.editable ? 0 : 1)));
    this.col = clamp(this.col,0,Math.max(0,this.table.columns.length-1));
    for (const c of this.table.columns) if (c.link?.to) {
      const i = this.table.columns.indexOf(c), values = next.rows.map(r => r.values[i]).filter(v => v !== null);
      try { this.labels[c.name] = await this.db.request('labels',{table:c.link.table,to:c.link.to,values}); } catch { /* a missing parent table just shows the raw value */ }
    }
  }
  get editable() { return !!this.table?.id; }
  record(row = this.row) { return this.page?.rows[row-this.page.offset]; }
  column() { return this.table?.columns[this.col]; }

  async attempt(fn) {
    try { return await fn(); }
    catch (error) {
      const text = error.message, m = /^(NOT NULL|UNIQUE|FOREIGN KEY|CHECK) constraint failed:?\s*(.*)$/.exec(text);
      this.app.say(m ? {'NOT NULL':`${m[2].split('.').pop()} cannot be empty`,UNIQUE:`Another record already has that ${m[2].split('.').pop()}`,'FOREIGN KEY':'Another table depends on this value',CHECK:'That value is not allowed here'}[m[1]] : text,true);
      return false;
    }
  }
  async change(changes) {
    return this.attempt(async () => {
      this.past.push(await this.db.request('batch',{changes}));
      if (this.past.length > 200) this.past.shift();
      this.future = [];
      await this.load(this.row,true);
      return true;
    });
  }
  async travel(from, to, word) {
    const changes = from.pop();
    if (!changes) return false;
    const done = await this.attempt(async () => {
      to.push(await this.db.request('batch',{changes}));
      const at = this.tables.findIndex(t => t.name === changes[0]?.name);
      if (at >= 0 && at !== this.pick) await this.open(at);
      else await this.load(this.row,true);
      return true;
    });
    if (done) this.app.say(word);
    return true;
  }
  undo() { return this.edit ? (this.edit = undefined, true) : this.travel(this.past,this.future,'Undone'); }
  redo() { return this.travel(this.future,this.past,'Redone'); }

  paint(w, h) {
    const colors = this.app.colors('base'), screen = new Screen(w,h);
    screen.clear({bg:colors.paper});
    const side = this.side = w >= 78 ? 24 : 0, x = side, width = w-side;
    this.h = h;
    if (!side && this.focus === 'list') this.focus = 'grid';
    if (side) {
      screen.fill(0,0,side,h,' ',{bg:colors.desk});
      screen.put(2,1,'Tables',{fg:colors.dim,bg:colors.desk});
      const room = h-6;
      this.listTop = clamp(this.listTop ?? 0,Math.max(0,this.pick-room+1),this.pick);
      this.tables.slice(this.listTop,this.listTop+room).forEach((t,i) => {
        const index = i+this.listTop, on = index === this.pick && this.mode !== 'query', hot = on && this.focus === 'list', bg = hot ? colors.accent : on ? colors.raised : colors.desk;
        screen.fill(1,i+3,side-2,1,' ',{bg});
        const symbol = t.type === 'view' ? ['V','◇'] : ['T','▤'];
        screen.put(2,i+3,symbol[this.app.encoding === 'cp437' ? 0 : 1],{fg:hot ? colors.onAccent : colors.accent,bg});
        screen.put(4,i+3,strWidth(t.name) > side-7 ? cut(t.name,side-7) : t.name,{fg:hot ? colors.onAccent : on ? colors.head : colors.soft,bg,at:on ? BOLD : 0});
      });
      screen.put(2,h-3,'+ New table',{fg:colors.accent,bg:colors.desk});
      const on = this.mode === 'query';
      if (on) screen.fill(1,h-2,side-2,1,' ',{bg:colors.raised});
      screen.put(2,h-2,'SQL query',{fg:on ? colors.head : colors.accent,bg:on ? colors.raised : colors.desk});
    }
    this.lists = [];
    if (this.mode === 'query') return this.paintQuery(screen,x,width,h,colors);
    if (!this.table) {
      screen.put(x+3,2,'This database is empty',{fg:colors.head,bg:colors.paper,at:BOLD});
      ['Create a table to start adding records,','or import a CSV file from the command list.'].forEach((line,i) => screen.put(x+3,4+i,cut(line+' ',width-4),{fg:colors.soft,bg:colors.paper}));
      screen.put(x+3,7,' + New table ',{fg:colors.onAccent,bg:colors.accent});
      return screen;
    }
    if (this.mode === 'form') this.paintForm(screen,x,width,h,colors);
    else this.paintRows(screen,x,0,width,h,colors,{columns:this.table.columns,count:this.count,at:row => this.record(row)?.values,more:this.editable,state:this,active:this.focus === 'grid'});
    return screen;
  }
  // Used for tables and for query results.
  paintRows(screen, x, y, w, h, colors, {columns,count,at,more,state,active}) {
    const gutter = Math.max(5,String(count).length+2), rows = h-1, last = count-(more ? 0 : 1);
    state.row = clamp(state.row,0,Math.max(0,last));
    state.top = clamp(state.top,Math.max(0,state.row-rows+1),Math.min(state.row,Math.max(0,last-rows+1)));
    const widths = columns.map((c,i) => {
      let n = strWidth(c.name)+4;
      for (let r = state.top; r < Math.min(count,state.top+rows); r++) n = Math.max(n,Math.min(34,strWidth(this.show(at(r)?.[i],c).split('\n')[0])+3));
      return clamp(n,7,36);
    });
    const span = from => { const out = []; let cx = x+gutter; for (let i = from; i < columns.length && cx < x+w; i++) { out.push({i,x:cx,w:Math.min(widths[i],x+w-cx),full:cx+widths[i] <= x+w}); cx += widths[i]; } return out; };
    state.left = Math.min(state.left,state.col);
    while (state.left < state.col && !span(state.left).some(c => c.i === state.col && c.full)) state.left++;
    const cols = span(state.left);
    screen.fill(x,y,w,1,' ',{bg:colors.code});
    for (const c of cols) {
      const column = columns[c.i], on = c.i === state.col && active, sorted = state === this && this.sort?.column === c.i ? this.sort.down ? ' ↓' : ' ↑' : '';
      const name = (column.pk ? '# ' : column.link ? '→ ' : '')+column.name+sorted;
      if (c.w > 1) screen.put(c.x,y,strWidth(name) > c.w-1 ? cut(name,c.w-1) : name,{fg:on ? colors.accent : colors.soft,bg:colors.code,at:BOLD});
    }
    for (let k = 0; k < rows; k++) {
      const r = state.top+k, cy = y+1+k, on = r === state.row && active, values = at(r), bg = on ? colors.raised : r%2 ? colors.alt : colors.paper;
      if (r > last) break;
      screen.fill(x,cy,w,1,' ',{bg});
      if (r === count) {
        screen.put(x+gutter-3,cy,'+',{fg:colors.accent,bg});
        if (!on) screen.put(cols[0]?.x ?? x+gutter,cy,'New record',{fg:colors.dim,bg});
      } else screen.put(x+gutter-2-String(r+1).length,cy,String(r+1),{fg:colors.dim,bg});
      for (const c of cols) {
        const main = on && c.i === state.col, column = columns[c.i], value = values?.[c.i], room = c.w-1;
        if (room < 1) continue;
        const cell = main ? colors.accent : bg;
        if (main) screen.fill(c.x-(c.x > x+gutter ? 1 : 0),cy,r === count ? Math.max(c.w,12) : c.w,1,' ',{bg:cell});
        if (main && r === count) screen.put(c.x,cy,'New record',{fg:colors.onAccent,bg:cell});
        if (!values) continue;
        const empty = value === null || value === undefined, text = this.show(value,column).split('\n')[0], number = typeof value === 'number' || typeof value === 'bigint';
        const fitted = strWidth(text) > room ? cut(text,room) : text, right = number && !column.link && !/^bool/i.test(column.type) && !column.pk;
        screen.put(right ? c.x+room-1-strWidth(fitted)+(strWidth(fitted) === room ? 1 : 0) : c.x,cy,empty ? '·' : fitted,{fg:main ? colors.onAccent : empty ? colors.rule : colors.ink,bg:cell});
      }
      if (on && this.edit && state === this) {
        const c = cols.find(v => v.i === state.col);
        if (c) this.paintEdit(screen,c.x-(c.x > x+gutter ? 1 : 0),cy,Math.min(x+w-c.x,Math.max(c.w,strWidth(this.edit.chars.join(''))+3)),colors);
      }
    }
    this.lists.push({x,y,w,h,gutter,cols,state,last});
  }
  show(value, column) {
    const name = column?.link && value !== null ? this.labels[column.name]?.[String(value)] : undefined;
    if (this.app.encoding === 'cp437' && /^bool/i.test(column?.type) && (value === 0 || value === 1)) return value ? '[x] yes' : '[ ] no';
    return name ? `${value}  ${name}` : display(value,column).replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g,' ');
  }
  paintEdit(screen, x, y, w, colors) {
    const {chars,pos} = this.edit;
    screen.fill(x,y,w,1,' ',{bg:colors.name === 'day' ? colors.find : colors.bar});
    const bg = screen.get(x,y).bg;
    let from = 0, cx = x+1;
    while (strWidth(chars.slice(from,pos).join('')) > w-3) from++;
    for (let i = from; i <= chars.length && cx < x+w; i++) {
      const ch = chars[i] === '\n' ? (this.app.encoding === 'cp437' ? '|' : '↵') : chars[i] ?? ' ';
      screen.put(cx,y,ch,{fg:i === pos ? colors.onAccent : colors.head,bg:i === pos ? colors.accent : bg});
      cx += strWidth(ch);
    }
  }
  paintForm(screen, x, w, h, colors) {
    const {columns} = this.table, values = this.record()?.values, label = Math.min(24,Math.max(...columns.map(c => strWidth(c.name)))+2), room = Math.max(1,Math.floor((h-3)/2));
    this.formTop = clamp(this.formTop ?? 0,Math.max(0,this.col-room+1),this.col);
    screen.put(x+3,1,this.row >= this.count ? 'New record' : `Record ${(this.row+1).toLocaleString('en')} of ${this.count.toLocaleString('en')}`,{fg:colors.head,bg:colors.paper,at:BOLD});
    this.fields = [];
    columns.slice(this.formTop,this.formTop+room).forEach((c,k) => {
      const i = k+this.formTop, y = 3+k*2, on = i === this.col, fx = x+3+label, fw = Math.min(64,w-label-6), value = values?.[i];
      screen.put(x+3,y,cut(c.name+' ',label),{fg:on ? colors.accent : colors.soft,bg:colors.paper,at:on ? BOLD : 0});
      screen.fill(fx,y,fw,1,' ',{bg:on ? colors.accent : colors.code});
      const text = values ? this.show(value,c).replaceAll('\n',this.app.encoding === 'cp437' ? ' | ' : ' ↵ ') : '';
      screen.put(fx+1,y,strWidth(text) > fw-2 ? cut(text,fw-2) : text || (c.needed ? 'required' : ''),{fg:on ? colors.onAccent : text ? colors.ink : colors.dim,bg:on ? colors.accent : colors.code});
      if (on && this.edit) this.paintEdit(screen,fx,y,fw,colors);
      this.fields.push({y,i});
    });
  }
  paintQuery(screen, x, w, h, colors) {
    const top = clamp(Math.floor(h*0.36),4,12);
    screen.fill(x,0,w,top,' ',{bg:colors.paper});
    this.sqlArea = {x:x+2,y:1,w:w-4,h:top-1};
    this.sqlPane.paint(screen,{...this.sqlArea,colors,active:this.focus === 'sql'});
    if (!this.sql.blocks.some(b => b.chars.length) && this.tables.length) screen.put(x+3,1,cut(`Try: SELECT * FROM ${this.tables[0].name}   then press F5 `,w-6),{fg:colors.dim,bg:colors.paper});
    const {results} = this;
    if (!results) screen.fill(x,top,w,h-top,' ',{bg:colors.code});
    if (results?.message) { screen.fill(x,top,w,h-top,' ',{bg:colors.code}); results.message.match(new RegExp(`[^\\n]{1,${Math.max(10,w-6)}}`,'g'))?.forEach((line,i) => screen.put(x+3,top+1+i,line,{fg:results.bad ? colors.bad : colors.ink,bg:colors.code})); }
    else if (results) this.paintRows(screen,x,top,w,h-top,colors,{columns:results.columns,count:results.rows.length,at:r => results.rows[r]?.values,more:false,state:results,active:this.focus === 'results'});
    this.sqlHeight = top;
    return screen;
  }

  begin(text) {
    // A sorted or filtered row number is not a record identity.
    const chars = [...text];
    this.edit = {chars,pos:chars.length,table:this.table.name,column:this.column().name,
      rowid:this.record()?.id,insert:this.row === this.count};
  }
  async startEdit(typed) {
    const column = this.column(), record = this.record();
    if (!this.editable) return this.app.say(this.table?.type === 'view' ? 'A view is read only. Edit the tables behind it.' : 'This table has no row numbers, so it can only be read here');
    if (column.fixed) return this.app.say(`${column.name} is calculated`);
    if (this.row === this.count && typed === undefined) return this.addRecord();
    if (column.link?.to && typed === undefined) return this.choose(column);
    if (/^bool/i.test(column.type) && record && (typed === undefined || typed === ' ')) return this.set(record.values[this.col] === 1 ? 0 : 1);
    if (typed !== undefined) return this.begin(typed);
    let value = record.values[this.col];
    if (value?.blob !== undefined) return this.app.say('Binary values cannot be edited here');
    if (value?.cut) value = await this.db.request('whole',{name:this.table.name,id:this.table.id,rowid:record.id,column:column.name});
    if (typeof value === 'object' && value) return this.app.say('This text is too long to edit here');
    this.begin(value === null ? '' : String(value).replace(/\t/g,'    ').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g,''));
  }
  async choose(column) {
    const list = await this.attempt(() => this.db.request('choices',{table:column.link.table,to:column.link.to}));
    if (!list) return;
    const now = this.record()?.values[this.col];
    const item = await this.app.pick({title:`${column.name}: choose from ${column.link.table}`,items:[...(column.needed ? [] : [{label:'None',value:null}]),...list.map(r => ({label:r.label || String(r.value),detail:String(r.value),value:r.value}))],
      selected:list.findIndex(r => r.value === now)+(column.needed ? 0 : 1)});
    if (item) await this.set(item.value);
  }
  async set(value) {
    const {table} = this, column = this.column();
    if (this.row === this.count) {
      const missing = table.columns.filter(c => c.needed && c.fallback === null && !c.pk && c !== column);
      if (missing.length) return this.addRecord({[column.name]:value});
      return this.change([{op:'insert',name:table.name,id:table.id,values:{[column.name]:value}}]);
    }
    if (this.record().values[this.col] === value) return true;
    return this.change([{op:'set',name:table.name,id:table.id,rowid:this.record().id,column:column.name,value}]);
  }
  async finish() {
    const {edit} = this;
    if (!edit) return true;
    const column = this.column(), insert = this.row === this.count;
    if (!this.editable || this.table.name !== edit.table || !column || column.name !== edit.column || column.fixed ||
        insert !== edit.insert || (!insert && (edit.rowid == null || this.record()?.id !== edit.rowid))) {
      this.app.say('Field changed. Esc cancels this edit.',true);
      return false;
    }
    this.edit = undefined;
    const done = await this.attempt(() => this.set(parseValue(edit.chars.join(''),column)));
    if (!done) this.edit = edit;
    return done === true;
  }
  async addRecord(start = {}) {
    if (!this.editable) { this.app.say('Records cannot be added here'); return false; }
    const {table} = this, columns = table.columns.filter(c => !c.fixed);
    const auto = c => c.pk && /^integer$/i.test(c.type), fields = columns.filter(c => !auto(c));
    let values;
    const result = await this.app.ask({title:`New record in ${table.name}`,action:'Add',fields:fields.map((c,i) => ({id:'f'+i,label:`${c.name}${c.needed ? '' : '  (optional)'}${c.link ? `  → ${c.link.table}` : ''}`,value:start[c.name] === undefined || start[c.name] === null ? '' : String(start[c.name]),
      placeholder:/^bool/i.test(c.type) ? 'yes or no' : /date/i.test(c.type) ? 'YYYY-MM-DD' : c.fallback ?? ''})),check:entered => {
      try {
        values = {};
        fields.forEach((c,i) => {
          const value = parseValue(entered['f'+i],c);
          if (value === null && c.needed && c.fallback === null) throw Error(`${c.name} cannot be empty`);
          if (value !== null) values[c.name] = value;
        });
      } catch (error) { return error.message; }
    }});
    if (!result) {
      if (Object.keys(start).length) this.app.say('Draft kept. Enter retries. Esc cancels.');
      return false;
    }
    if (!(await this.change([{op:'insert',name:table.name,id:table.id,values}]))) return false;
    this.row = Math.max(0,this.count-1);
    await this.load(this.row);
    return true;
  }
  async removeRecord() {
    if (!this.editable || !this.record()) return;
    if (await this.change([{op:'remove',name:this.table.name,id:this.table.id,rowids:[this.record().id]}])) this.app.say('Deleted the record. Ctrl+Z brings it back.');
  }

  async go(row, col = this.col) {
    this.row = clamp(row,0,Math.max(0,this.count-(this.editable ? 0 : 1)));
    this.col = clamp(col,0,Math.max(0,this.table.columns.length-1));
    this.top = clamp(this.top,Math.max(0,this.row-this.h+2),this.row);
    await this.attempt(() => this.load(this.row));
  }
  async key(key) {
    const {name,ctrl} = key;
    if (name === 'f3') return this.inspect.toggle();
    if (this.edit && (name === 'f5' || ctrl && name === 'r')) { this.app.say(editHint); return true; }
    if (name === 'f5' || (ctrl && name === 'r')) { if (this.mode === 'query') { await this.run(); return true; } await this.attempt(() => this.refresh()); this.app.say('Reloaded'); return true; }
    if (name === 'f4') { await this.setMode(this.mode === 'form' ? 'table' : 'form'); return true; }
    if (this.edit) return ctrl ? false : this.editKey(key);
    if (this.mode === 'query') return this.queryKey(key);
    if (ctrl) return false;
    if (this.focus === 'list') {
      const by = {up:-1,down:1}[name];
      if (by && this.tables[this.pick+by]) await this.attempt(() => this.open(this.pick+by));
      else if (['enter','right','tab'].includes(name)) this.focus = 'grid';
      else return !!by;
      return true;
    }
    if (!this.table) { if (name === 'enter' || key.ch === 'n') await this.newTable(); else return false; return true; }
    const form = this.mode === 'form', page = Math.max(1,this.h-3), {row,col} = this;
    const to = form ? {up:[row,col-1],down:[row,col+1],left:[row-1,col],right:[row+1,col],pageup:[row-1,col],pagedown:[row+1,col],tab:[row,col+1],backtab:[row,col-1],home:[row,0],end:[row,Infinity]}[name]
      : {up:[row-1,col],down:[row+1,col],left:[row,col-1],right:[row,col+1],pageup:[row-page,col],pagedown:[row+page,col],home:[row,0],end:[row,Infinity],tab:[row,col+1],backtab:[row,col-1]}[name];
    if (to) {
      if (!form && name === 'left' && !col && this.side) this.focus = 'list';
      else await this.go(...to);
      return true;
    }
    switch (name) {
      case 'enter': case 'f2': await this.startEdit(); return true;
      case 'delete': case 'backspace': if (this.record() && this.editable && !this.column().fixed) await this.set(null); return true;
      case 'escape': if (form) { this.mode = 'table'; return true; } if (this.filter) { this.filter = ''; await this.attempt(() => this.load(0,true)); return true; } return false;
      case 'char': if (key.alt) return false; await this.startEdit(key.ch); return true;
      case 'paste': if (this.editable) { await this.startEdit(''); if (this.edit) return this.editKey(key); } return true;
    }
    return false;
  }
  async editKey(key) {
    const {edit} = this, {chars,pos} = edit, {name} = key;
    const put = text => { const list = [...text]; chars.splice(pos,0,...list); edit.pos += list.length; };
    switch (name) {
      case 'escape': this.edit = undefined; return true;
      case 'enter': if (await this.finish()) this.mode === 'form' ? await this.go(this.row,this.col+1) : await this.go(this.row+1); return true;
      case 'tab': if (await this.finish()) await this.go(this.row,this.col+1); return true;
      case 'backtab': if (await this.finish()) await this.go(this.row,this.col-1); return true;
      case 'up': case 'down': if (await this.finish()) await this.go(...(this.mode === 'form' ? [this.row,this.col+(name === 'up' ? -1 : 1)] : [this.row+(name === 'up' ? -1 : 1)])); return true;
      case 'left': edit.pos = Math.max(0,pos-1); return true;
      case 'right': edit.pos = Math.min(chars.length,pos+1); return true;
      case 'home': edit.pos = 0; return true;
      case 'end': edit.pos = chars.length; return true;
      case 'backspace': if (pos) { chars.splice(pos-1,1); edit.pos--; } return true;
      case 'delete': chars.splice(pos,1); return true;
      case 'char': if (key.alt) return false; put(key.ch); return true;
      case 'paste': put(key.text.replace(/\r\n?/g,'\n').replace(/\t/g,'    ').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f\ud800-\udfff]/gu,'').replace(/\n$/,'')); return true;
    }
    return false;
  }
  async queryKey(key) {
    const {name,ctrl} = key;
    if (this.focus === 'results' && this.results?.rows) {
      const r = this.results, by = {up:[-1,0],down:[1,0],left:[0,-1],right:[0,1],pageup:[-10,0],pagedown:[10,0]}[name];
      if (by) { if (name === 'up' && !r.row) this.focus = 'sql'; r.row = clamp(r.row+by[0],0,Math.max(0,r.rows.length-1)); r.col = clamp(r.col+by[1],0,r.columns.length-1); return true; }
      if (name === 'tab' || name === 'backtab' || name === 'escape') { this.focus = 'sql'; return true; }
      return false;
    }
    if (name === 'tab' && this.results?.rows?.length) { this.focus = 'results'; return true; }
    if (name === 'escape' && !this.sql.range) { await this.setMode('table'); return true; }
    if (ctrl && !['b','t','i','e','u'].includes(name)) return false;
    return this.sqlPane.key(key);
  }
  async setMode(mode) {
    if (!(await this.finish())) return;
    if (mode === 'form' && !this.table) return;
    this.mode = mode;
    this.focus = mode === 'query' ? 'sql' : 'grid';
  }
  async run() {
    const sql = this.sql.blocks.map(b => b.chars.join('')).join('\n').trim();
    if (!sql) return this.app.say('Type a query first');
    try {
      let result = await this.db.request('query',{sql});
      if (result.needsWrite) {
        const answer = await this.app.choose({title:'Run this change?',message:'This statement changes the database.\nCtrl+Z cannot undo it.',answers:[{label:'Cancel',value:'no'},{label:'Run',value:'yes'}]});
        if (answer !== 'yes') return;
        result = await this.db.request('query',{sql,write:true});
        const {focus} = this;
        this.past = [];
        this.future = [];
        await this.refresh();
        Object.assign(this,{mode:'query',focus});
      }
      this.results = result.columns ? {...result,row:0,col:0,top:0,left:0,message:result.rows.length ? undefined : 'The query found no records'} : {message:`Done. ${result.changes} record${result.changes === 1 ? '' : 's'} changed.`};
      if (result.more) this.app.say(`Showing the first ${result.rows.length} records`);
      if (result.rows?.length) this.focus = 'results';
    } catch (error) { this.results = {message:error.message,bad:true}; }
  }

  async pointer(e) {
    if (this.edit && e.action === 'wheel') return this.app.say(editHint);
    const {col,row} = e;
    if (col < this.side) {
      if (e.action === 'wheel') return;
      if (!(await this.finish())) return;
      if (row === this.h-3) return this.newTable();
      if (row === this.h-2) return this.setMode('query');
      const at = row-3+this.listTop;
      if (row >= 3 && row < this.h-3 && this.tables[at]) { this.focus = 'grid'; this.mode = 'table'; await this.attempt(() => this.open(at)); }
      return;
    }
    if (this.mode === 'query' && row < this.sqlHeight) { if (e.action === 'wheel') this.sqlPane.wheel(e.deltaRows); else { this.focus = 'sql'; this.sqlPane.click(col,row,e); } return; }
    if (!this.table && this.mode !== 'query') { if (e.action === 'click') await this.newTable(); return; }
    if (this.mode === 'form') {
      if (e.action === 'wheel') return this.go(this.row+e.deltaRows);
      const field = this.fields.find(f => f.y === row);
      if (field && await this.finish()) { const again = field.i === this.col; this.col = field.i; if (again || e.double) await this.startEdit(); }
      return;
    }
    const list = this.lists.find(l => row >= l.y && row < l.y+l.h);
    if (!list) return;
    const {state} = list, target = state.top+row-list.y-1, c = list.cols.find(v => col >= v.x && col < v.x+v.w);
    if (e.action === 'wheel') {
      if (state === this) return this.go(this.row+e.deltaRows*3);
      state.row = clamp(state.row+e.deltaRows*3,0,Math.max(0,list.last));
      return;
    }
    if (!(await this.finish())) return;
    this.focus = state === this ? 'grid' : 'results';
    if (row === list.y) { if (c && state === this) await this.sortBy(c.i); return; }
    if (target > list.last) return;
    const again = target === state.row && c?.i === state.col;
    if (state === this) { await this.go(target,c?.i); if (e.double && again || target === this.count) await this.startEdit(); }
    else { state.row = target; if (c) state.col = c.i; }
  }
  async sortBy(column) {
    this.col = column;
    this.sort = this.sort?.column !== column ? {column,down:false} : this.sort.down ? undefined : {column,down:true};
    await this.attempt(() => this.load(0,true));
  }

  async data() {
    if (this.mode === 'query' && this.results?.rows) return {columns:this.results.columns,rows:this.results.rows.map(r => r.values)};
    if (!this.table) return;
    const rows = [];
    for (let offset = 0; offset < this.count && rows.length < 100000;) {
      const page = await this.db.request('rows',{name:this.table.name,offset,limit:5000,filter:this.filter,sort:this.sort},30000);
      if (!page.rows.length) break;
      rows.push(...page.rows.map(r => r.values));
      offset += page.rows.length;
    }
    return {columns:this.table.columns,rows};
  }
  static text(v) { return v === null || v === undefined ? '' : typeof v === 'object' ? v.text ?? '' : String(v); }
  async copy() {
    if (this.mode === 'query' && this.focus === 'sql') return {text:this.sql.copy()};
    if (this.mode === 'query' && this.results?.rows) return {text:'',kind:'rows',rows:[this.results.columns.map(c => c.name),...this.results.rows.map(r => r.values.map(Base.text))]};
    const record = this.record();
    return {text:record ? Base.text(record.values[this.col]) : ''};
  }
  async cut() {
    const data = await this.copy();
    if (this.mode === 'query') this.sql.removeSelection();
    else if (this.record() && this.editable) await this.set(null);
    return data;
  }
  async paste({text}) {
    if (this.mode === 'query') { this.focus = 'sql'; return this.sql.paste(text); }
    if (this.edit) return this.editKey({name:'paste',text});
    await this.startEdit('');
    if (this.edit) { await this.editKey({name:'paste',text}); await this.finish(); }
  }
  async search(query) {
    if (this.edit) { this.app.say(editHint); return editHint; }
    if (this.mode === 'query') return 'Search works in tables';
    this.filter = query;
    await this.attempt(() => this.load(0,true));
    return query ? `${this.count} record${this.count === 1 ? '' : 's'}` : '';
  }
  step(by) {
    if (this.edit) return editHint;
    this.row = clamp(this.row+by,0,Math.max(0,this.count-1));
    return `${this.count ? this.row+1 : 0} of ${this.count}`;
  }
  endSearch() { if (this.filter) this.app.say('Showing matches only. Esc shows everything.'); }

  async newTable() {
    let columns;
    const taken = new Set(this.tables.map(t => t.name.toLowerCase()));
    const r = await this.app.ask({title:'New table',action:'Create',note:'Types: text, number, integer, date, yes/no. Text is the default.',fields:[{id:'name',label:'Table name',placeholder:'contacts'},{id:'columns',label:'Columns, separated by commas',placeholder:'name, email, joined date, active yes/no'}],
      check:({name,columns:list}) => {
        if (!name.trim() || name.length > 60 || /^sqlite_/i.test(name)) return 'Give the table a name';
        if (taken.has(name.trim().toLowerCase())) return 'There is already a table with that name';
        try { columns = parseColumns(list); } catch (error) { return error.message; }
      }});
    if (!r) return;
    if (!columns.some(c => c.name.toLowerCase() === 'id')) columns.unshift({name:'id',type:'INTEGER PRIMARY KEY'});
    await this.attempt(async () => { await this.db.request('create',{name:r.name.trim(),columns}); this.mode = 'table'; this.focus = 'grid'; await this.refresh(r.name.trim()); });
  }
  async importText(text, name) {
    const rows = parseDelimited(text,sniff(text)).filter(row => row.some(v => v !== ''));
    if (rows.length < 1) throw Error('That file has no records');
    const seen = new Set(), width = Math.max(...rows.map(r => r.length));
    const columns = Array.from({length:Math.min(width,1000)},(_,i) => {
      const base = (rows[0][i] ?? '').replace(/[\x00-\x1f"]/g,' ').trim().slice(0,60) || `Column ${i+1}`;
      let label = base, n = 2;
      while (seen.has(label.toLowerCase())) label = `${base} ${n++}`;
      seen.add(label.toLowerCase());
      const values = rows.slice(1).map(row => row[i] ?? '').filter(v => v !== '').map(v => literal(v.trim()).value);
      const type = values.length && values.every(v => typeof v === 'number') && !rows.slice(1).some(row => /^\d{4}-\d/.test(row[i] ?? '')) ? values.every(Number.isInteger) ? 'INTEGER' : 'REAL' : 'TEXT';
      return {name:label,type};
    });
    const data = rows.slice(1).map(row => columns.map((c,i) => { const v = row[i] ?? ''; return v === '' ? null : c.type === 'TEXT' ? v : literal(v.trim()).value; }));
    const taken = new Set(this.tables.map(t => t.name.toLowerCase()));
    let table = name.replace(/\.[^.]*$/,'').replace(/[^\p{L}\p{N}_ -]/gu,'').trim() || 'imported', n = 2;
    const base = table;
    while (taken.has(table.toLowerCase())) table = `${base} ${n++}`;
    await this.db.request('import',{name:table,columns,rows:data},60000);
    this.mode = 'table';
    this.focus = 'grid';
    await this.refresh(table);
    this.app.say(`Imported ${data.length.toLocaleString('en')} records into ${table}`);
  }

  tools() {
    return [
      this.inspect.tool(), {gap:true},
      {label:'Table',on:this.mode === 'table',run:() => this.setMode('table')}, {label:'Form',on:this.mode === 'form',run:() => this.setMode('form')}, {label:'SQL',on:this.mode === 'query',run:() => this.setMode('query')}, {gap:true},
      ...(this.mode === 'query' ? [{label:this.app.encoding === 'cp437' ? '> Run' : '▶ Run',accent:true,run:() => this.run()},{label:'Save as view',run:() => this.saveView()}]
        : [{label:'+ Record',accent:true,run:() => this.addRecord()},{label:'Delete',run:() => this.removeRecord()},{label:'Filter',on:!!this.filter,run:() => this.app.startFind()},{label:'Sort',on:!!this.sort,run:() => this.table && this.sortBy(this.col)}]), {gap:true},
      {label:'Open in Grid',run:() => this.app.toGrid(this)},
    ];
  }
  async saveView() {
    const sql = this.sql.blocks.map(b => b.chars.join('')).join('\n').trim();
    if (!sql) return this.app.say('Type a query first');
    const r = await this.app.ask({title:'Save query as a view',note:'A view works like a table that is always up to date.',fields:[{id:'name',label:'Name'}],check:({name}) => !name.trim() ? 'Give the view a name' : this.tables.some(t => t.name.toLowerCase() === name.trim().toLowerCase()) ? 'That name is taken' : undefined});
    if (r) await this.attempt(async () => { await this.db.request('view',{name:r.name.trim(),sql}); this.mode = 'table'; this.focus = 'grid'; await this.refresh(r.name.trim()); });
  }
  commands() {
    const {app,table} = this, real = table?.type === 'table', column = this.column();
    const structure = (label,words,run) => ({label,words,run:() => this.attempt(async () => { if (await run() !== false) { this.past = []; this.future = []; } })});
    return [
      {label:'New record…',words:'add row insert',run:() => this.addRecord()}, {label:'Delete record',words:'remove row',run:() => this.removeRecord()},
      {label:this.mode === 'form' ? 'Table view' : 'Form view',key:'F4',run:() => this.setMode(this.mode === 'form' ? 'table' : 'form')}, {label:'SQL query',run:() => this.setMode('query')},
      ...this.inspect.commands(),
      ...(this.tables.length ? [{label:'Switch table or view…',words:'browse open tables',run:() => this.switchTable()}] : []),
      {label:'Run query',key:'F5',run:() => this.run()}, {label:'Save query as a view…',run:() => this.saveView()},
      {label:'New table…',words:'create',run:() => this.newTable()},
      {label:'Import CSV…',words:'csv tsv spreadsheet load',run:() => app.importCsv(this)}, {label:'Open in Grid',words:'spreadsheet export csv',run:() => app.toGrid(this)},
      ...(table ? [structure(`Rename ${table.type}…`,'',async () => {
        const r = await app.ask({title:`Rename ${table.name}`,fields:[{id:'name',label:'Name',value:table.name}],check:({name}) => name.trim() ? undefined : 'Give it a name'});
        if (!r || r.name.trim() === table.name) return false;
        if (table.type === 'view') { app.say('Save the query under a new name instead'); return false; }
        await this.db.request('rename',{name:table.name,to:r.name.trim()});
        await this.refresh(r.name.trim());
      }),structure(`Delete ${table.type} ${table.name}…`,'drop remove',async () => {
        const answer = await app.choose({title:`Delete ${table.name}?`,message:table.type === 'view' ? 'The records behind it stay.' : `This deletes ${this.count.toLocaleString('en')} record${this.count === 1 ? '' : 's'}${this.filter ? ' and any hidden by the filter' : ''}.\nIt cannot be undone.`,answers:[{label:'Cancel',value:'no'},{label:'Delete',value:'yes'}]});
        if (answer !== 'yes') return false;
        await this.db.request('drop',{name:table.name,type:table.type});
        this.table = undefined;
        await this.refresh();
      })] : []),
      ...(real ? [structure('Add column…','field new',async () => {
        const r = await app.ask({title:'Add column',action:'Add',note:'Types: text, number, integer, date, yes/no.',fields:[{id:'column',label:'Name and type',placeholder:'due date'}],check:({column:c}) => { try { if (parseColumns(c).length > 1) return 'Add one column at a time'; } catch (error) { return error.message; } }});
        if (!r) return false;
        await this.db.request('addColumn',{name:table.name,column:parseColumns(r.column)[0]});
        await this.load(this.row,true);
      }),structure(`Rename column ${column?.name}…`,'field',async () => {
        const r = await app.ask({title:'Rename column',fields:[{id:'to',label:'Name',value:column.name}],check:({to}) => to.trim() ? undefined : 'Give it a name'});
        if (!r || r.to === column.name) return false;
        await this.db.request('renameColumn',{name:table.name,from:column.name,to:r.to.trim()});
        await this.load(this.row,true);
      }),structure(`Delete column ${column?.name}…`,'field drop remove',async () => {
        const answer = await app.choose({title:`Delete ${column.name}?`,message:'Its values are deleted from every record.\nIt cannot be undone.',answers:[{label:'Cancel',value:'no'},{label:'Delete',value:'yes'}]});
        if (answer !== 'yes') return false;
        await this.db.request('dropColumn',{name:table.name,column:column.name});
        await this.load(this.row,true);
      })] : []),
      {label:'Reload',key:'F5',words:'refresh',run:() => this.attempt(() => this.refresh())},
    ];
  }
  async switchTable() {
    const item = await this.app.pick({title:'Tables and views',selected:this.pick,
      items:this.tables.map((t,index) => ({label:shortName(t.name),detail:t.type,index}))});
    if (item && await this.finish()) {
      this.focus = 'grid';
      await this.attempt(() => this.open(item.index));
    }
  }
  inspector(w,h) { return this.inspect.layout(w,h); }
  describe() {
    if (this.mode === 'query') {
      if (this.focus !== 'results' || !this.results?.rows?.length) return 'SQL editor, F5 runs the query';
      const {columns,col,row,rows} = this.results;
      return `Query results, ${shortName(columns[col].name)}, row ${row+1} of ${rows.length}`;
    }
    if (!this.table) return 'Base, empty database';
    const where = this.row >= this.count ? 'New record' : `Record ${this.row+1} of ${this.count}`;
    return `${shortName(this.table.name)}, ${where}, ${shortName(this.column().name)}`;
  }
  // Summarize only the page returned by the isolated worker. Never rerun a
  // query, fetch another page, or commit an edit in response to inspection.
  summary() {
    const query = this.mode === 'query', page = query ? this.results : this.page;
    if (!page?.rows || (!query && !this.table)) return {message:query ? 'Run a query first' : 'Open a table first'};
    const i = query ? page.col : this.col, column = (query ? page.columns : page.table.columns)[i];
    const cached = this.summaries.get(page);
    if (cached?.i === i) return cached.stat;
    const length = page.rows.length, start = page.offset ?? 0;
    const scope = query ? `${page.more ? 'First ' : ''}${length} result${length === 1 ? '' : 's'}` :
      !length ? 'No rows' : `Rows ${start+1}-${start+length} of ${page.count}`;
    const stat = summarize(page.rows.map(r => r.values[i]),{title:'Field '+shortName(column.name),scope,field:true});
    this.summaries.set(page,{i,stat});
    return stat;
  }
  status() {
    if (this.mode === 'query') return this.results?.rows ? `${this.results.rows.length} result${this.results.rows.length === 1 ? '' : 's'}` : 'F5 runs the query';
    if (!this.table) return '';
    return `${this.filter ? `Filter “${this.filter}”   ` : ''}${this.count.toLocaleString('en')} record${this.count === 1 ? '' : 's'}`;
  }
  /** A finished copy at a new place. */
  async saveCopy(path) { await this.db.request('copy',{file:path},30000); }
}
