// A workbook of sparse sheets with undo, recalculation, CSV and a native format.
import {
  COLS, ROWS, CellError, columnName, dateSerial, evaluate, fromSerial, parseFormula, plain, references, rewrite, shift, toSerial,
} from './formula.js';

export const keyOf = (c,r) => r*COLS+c;
export const colOf = key => key%COLS, rowOf = key => Math.floor(key/COLS);
export const defaultWidth = 10;
const pad = (n,size = 2) => String(n).padStart(size,'0');

/** What a person typed: a formula, number, date, boolean or text. */
export function literal(text) {
  if (text === '') return {value:null};
  if (text[0] === "'") return {value:text.slice(1)};
  const t = text.trim();
  if (/^(true|false)$/i.test(t)) return {value:t.toLowerCase() === 'true'};
  const m = /^([-+]?)\s*([$€£]?)\s*((?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d*)?(?:e[-+]?\d+)?)\s*(%?)$/i.exec(t);
  if (m && /\d/.test(m[3])) {
    const digits = m[3].replaceAll(',','');
    // Codes such as 00123 and long card-like numbers are text, not amounts.
    if (/^0\d/.test(digits) || digits.replace(/[^\d]/g,'').length > 15) return {value:text};
    const value = Number(m[1]+digits)/(m[4] ? 100 : 1);
    if (!Number.isFinite(value)) return {value:text};
    const decimals = /\.(\d*)/.exec(digits)?.[1].length ?? 0;
    return {value,auto:m[4] ? {n:'percent',d:decimals} : m[2] ? {n:'currency',d:decimals,sign:m[2]} : m[3].includes(',') ? {n:'comma',d:decimals} : undefined};
  }
  const d = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(t);
  if (d) {
    const [,y,mo,day,hour = 0,minute = 0,second = 0] = d.map((v,i) => i && v !== undefined ? Number(v) : v);
    const serial = dateSerial(y,mo,day), date = fromSerial(serial);
    if (date.getUTCMonth() === mo-1 && date.getUTCDate() === day && hour < 24 && minute < 60)
      return {value:serial+(hour*3600+minute*60+second)/86400,auto:{n:d[4] === undefined ? 'date' : 'datetime'}};
  }
  return {value:text};
}

const grouped = (n,d) => n.toFixed(d).replace(/\B(?=(\d{3})+(?!\d))/g,(m,_,at,all) => all.includes('.') && at > all.indexOf('.') ? '' : ',');
export function dateText(n, time = false) {
  if (!(n > -693594 && n < 2958466)) return '#####';
  const d = fromSerial(n), day = `${pad(d.getUTCFullYear(),4)}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())}`;
  return time ? `${day} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` : day;
}
export function show(value, format, width) {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'number') return plain(value);
  const {n,d,sign = '$'} = format ?? {};
  const minus = value < 0 && Number(Math.abs(value).toFixed(d ?? 2)) !== 0 ? '-' : '', size = Math.abs(value);
  if (size < 1e21) switch (n) {
    case 'number': return (Number(value.toFixed(d ?? 2)) < 0 ? '-' : '')+size.toFixed(d ?? 2);
    case 'comma': return (Number(value.toFixed(d ?? 0)) < 0 ? '-' : '')+grouped(size,d ?? 0);
    case 'currency': return minus+sign+grouped(size,d ?? 2);
    case 'percent': return (Number((value*100).toFixed(d ?? 0)) < 0 ? '-' : '')+(size*100).toFixed(d ?? 0)+'%';
    case 'date': return dateText(value);
    case 'datetime': return dateText(value,true);
  }
  const text = String(Number(value.toPrecision(12)));
  if (width === undefined || text.length <= width || !text.includes('.')) return text;
  // Drop decimals before giving up on the column width.
  const whole = Math.trunc(value).toString().length+(value < 0 && value > -1 ? 1 : 0);
  if (/e/.test(text) || whole > width) return size && size < 1 ? value.toExponential(Math.max(0,width-7)) : text;
  return String(Number(value.toFixed(Math.max(0,width-whole-1))));
}
const pattern = (value,text) => {
  if (/[ymdh]/i.test(text) && !/[0#]/.test(text)) {
    if (typeof value !== 'number') return plain(value);
    const d = fromSerial(value), names = ['January','February','March','April','May','June','July','August','September','October','November','December'];
    const days = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
    return text.replace(/yyyy|yy|mmmm|mmm|mm|m|dddd|ddd|dd|d|hh|h/gi,(m,at) => {
      const k = m.toLowerCase();
      if (k === 'mm' && /h:?$/i.test(text.slice(0,at))) return pad(d.getUTCMinutes());
      return {yyyy:pad(d.getUTCFullYear(),4),yy:pad(d.getUTCFullYear()%100),mmmm:names[d.getUTCMonth()],mmm:names[d.getUTCMonth()].slice(0,3),mm:pad(d.getUTCMonth()+1),m:d.getUTCMonth()+1,
        dddd:days[d.getUTCDay()],ddd:days[d.getUTCDay()].slice(0,3),dd:pad(d.getUTCDate()),d:d.getUTCDate(),hh:pad(d.getUTCHours()),h:d.getUTCHours()}[k];
    });
  }
  const m = /^([^0#]*)([#0,]*)(?:\.(0+))?([^0#]*)$/.exec(text);
  if (!m || typeof value !== 'number') return plain(value);
  const n = Math.abs(m[4].includes('%') ? value*100 : value), d = m[3]?.length ?? 0;
  const digits = m[2].includes(',') ? grouped(n,d) : n.toFixed(d).padStart((m[2].match(/0/g)?.length ?? 0)+(d ? d+1 : 0),'0');
  return (value < 0 ? '-' : '')+m[1]+digits+m[4];
};

const freshSheet = name => ({name,cells:new Map(),widths:new Map(),freeze:{r:0,c:0},charts:[]});

export class Workbook {
  constructor(sheets = [freshSheet('Sheet 1')], {now = () => toSerial(Date.now()-new Date().getTimezoneOffset()*60000), random = Math.random} = {}) {
    this.sheets = sheets;
    this.active = 0;
    this.now = now;
    this.random = random;
    this.past = [];
    this.future = [];
    this.trees = new WeakMap();
    this.values = new Map();
    this.version = 0;
  }
  get sheet() { return this.sheets[this.active]; }
  raw(c, r, sheet = this.sheet) { return sheet.cells.get(keyOf(c,r))?.v ?? ''; }
  used(sheet = this.sheet) {
    if (this.extent?.sheet === sheet && this.extent.version === this.version) return this.extent;
    let c = -1, r = -1;
    for (const [key,cell] of sheet.cells) if (cell.v !== '') { c = Math.max(c,colOf(key)); r = Math.max(r,rowOf(key)); }
    return this.extent = {sheet,version:this.version,c,r};
  }

  // Undo keeps the cells that changed, never a copy of the sheet.
  change(edits, {sheet = this.sheet, meta} = {}) {
    const undo = [], redo = [];
    for (const [key,next] of edits) {
      const old = sheet.cells.get(key);
      if (old === next || (!old && !next) || (old && next && JSON.stringify(old) === JSON.stringify(next))) continue;
      undo.push([key,old]);
      redo.push([key,next]);
    }
    if (!undo.length && !meta) return false;
    const step = {sheet,undo,redo,at:this.active};
    if (meta) {
      step.metaUndo = Object.fromEntries(Object.keys(meta).map(k => [k,sheet[k]]));
      step.metaRedo = meta;
    }
    this.record(step);
    return true;
  }
  record(step) {
    this.past.push(step);
    if (this.past.length > 300) this.past.shift();
    this.future = [];
    this.apply(step,'redo');
  }
  apply(step, side) {
    if (step.sheets) {
      this.sheets = step.sheets[side];
      this.active = Math.min(step.sheets[side+'At'],this.sheets.length-1);
    }
    for (const {sheet,undo,redo} of step.steps ?? (step.sheet ? [step] : [])) {
      for (const [key,cell] of side === 'undo' ? undo : redo) cell ? sheet.cells.set(key,cell) : sheet.cells.delete(key);
    }
    if (step.sheet) {
      Object.assign(step.sheet,side === 'undo' ? step.metaUndo : step.metaRedo);
      const at = this.sheets.indexOf(step.sheet);
      if (at >= 0) this.active = at;
    }
    this.values.clear();
    this.version++;
  }
  undo() { const step = this.past.pop(); if (!step) return false; this.future.push(step); this.apply(step,'undo'); return true; }
  redo() { const step = this.future.pop(); if (!step) return false; this.past.push(step); this.apply(step,'redo'); return true; }

  enter(c, r, text) {
    const old = this.sheet.cells.get(keyOf(c,r));
    const {v,...format} = old ?? {};
    const next = text === '' && !Object.keys(format).length ? undefined : {...format,v:text};
    return this.change([[keyOf(c,r),next]]);
  }

  tree(cell) {
    if (cell?.v[0] !== '=' || cell.v.length < 2) return;
    let tree = this.trees.get(cell);
    if (!tree) {
      try { tree = parseFormula(cell.v.slice(1)); }
      catch (error) {
        if (!(error instanceof CellError)) throw error;
        tree = {type:'value',value:error};
      }
      tree.reads = references(tree);
      this.trees.set(cell,tree);
    }
    return tree;
  }
  named(name, home) { return name === undefined ? home : this.sheets.find(s => s.name.toLowerCase() === name.toLowerCase()); }
  known(sheet) {
    let map = this.values.get(sheet);
    if (!map) this.values.set(sheet,map = new Map());
    return map;
  }

  /** The value of a cell. Works through long chains without deep recursion. */
  value(c, r, sheet = this.sheet) {
    const start = keyOf(c,r), first = sheet.cells.get(start);
    if (!first) return null;
    const memo = this.known(sheet);
    if (memo.has(start)) return memo.get(start);
    const stack = [{sheet,key:start,cell:first}], open = new Map();
    while (stack.length) {
      const item = stack.at(-1), values = this.known(item.sheet);
      if (values.has(item.key)) { stack.pop(); continue; }
      const tree = this.tree(item.cell);
      if (!tree) { values.set(item.key,literal(item.cell.v).value); stack.pop(); continue; }
      const id = item.sheet.name+'!'+item.key;
      if (!open.has(id)) {
        open.set(id,true);
        const waiting = [];
        for (const range of tree.reads) {
          const target = this.named(range.sheet,item.sheet);
          if (target) this.each(range,target,(key,cell) => {
            if (cell.v[0] !== '=' || this.known(target).has(key)) return;
            waiting.push({sheet:target,key,cell});
          });
        }
        const loop = waiting.find(w => open.has(w.sheet.name+'!'+w.key));
        if (loop) {
          // Every cell between the two ends of the loop depends on itself.
          let i = stack.length-1;
          const target = loop.sheet.name+'!'+loop.key;
          for (; i >= 0; i--) {
            const at = stack[i];
            if (open.get(at.sheet.name+'!'+at.key)) this.known(at.sheet).set(at.key,new CellError('#CYCLE!'));
            if (at.sheet.name+'!'+at.key === target) break;
          }
          continue;
        }
        if (waiting.length) { for (const w of waiting) stack.push(w); continue; }
      }
      values.set(item.key,evaluate(tree,this.context(item)));
      stack.pop();
    }
    return memo.get(start);
  }
  each({c0,c1,r0,r1}, sheet, fn) {
    if ((c1-c0+1)*(r1-r0+1) <= sheet.cells.size) {
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
        const cell = sheet.cells.get(keyOf(c,r));
        if (cell) fn(keyOf(c,r),cell);
      }
    } else for (const [key,cell] of sheet.cells) {
      const c = colOf(key), r = rowOf(key);
      if (c >= c0 && c <= c1 && r >= r0 && r <= r1) fn(key,cell);
    }
  }
  context({sheet,key}) {
    const read = (target,c,r) => {
      const cell = target.cells.get(keyOf(c,r));
      if (!cell || cell.v === '') return null;
      const memo = this.known(target), k = keyOf(c,r);
      if (memo.has(k)) return memo.get(k);
      const value = cell.v[0] === '=' && cell.v.length > 1 ? new CellError('#CYCLE!') : literal(cell.v).value;
      if (cell.v[0] !== '=') memo.set(k,value);
      return value;
    };
    const target = name => { const found = this.named(name,sheet); if (!found) throw new CellError('#REF!'); return found; };
    return {
      c:colOf(key), r:rowOf(key), random:this.random, now:this.now, format:pattern,
      cell:ref => read(target(ref.sheet),ref.c,ref.r),
      block:(range,Block) => {
        const from = target(range.sheet), {c0,r0} = range;
        // Whole columns stop at the last used row.
        const wide = range.r1 === ROWS-1 || range.c1 === COLS-1, end = wide ? this.used(from) : undefined;
        const r1 = range.r1 === ROWS-1 ? Math.max(r0,end.r) : range.r1, c1 = range.c1 === COLS-1 ? Math.max(c0,end.c) : range.c1;
        return new Block(r1-r0+1,c1-c0+1,(r,c) => read(from,c0+c,r0+r),range);
      },
    };
  }

  format(cell) {
    if (cell?.n) return cell;
    if (!cell) return;
    if (cell.v[0] !== '=') return literal(cell.v).auto;
    // A formula takes the look of what it reads, so totals of money are money.
    const tree = this.tree(cell);
    if (/^=\s*(TODAY|DATE|EDATE|EOMONTH)\s*\(/i.test(cell.v)) return {n:'date'};
    if (/^=\s*NOW\s*\(/i.test(cell.v)) return {n:'datetime'};
    if (/^=\s*(COUNT|LEN|ROW|COLUMN|YEAR|MONTH|DAY|WEEKDAY|RANK|MATCH|FIND|SEARCH|HOUR|MINUTE|CODE)/i.test(cell.v) || tree?.op === '/') return;
    for (const {sheet:name,c0,r0} of tree?.reads ?? []) {
      const near = this.named(name)?.cells.get(keyOf(c0,r0)) ?? (name === undefined ? this.sheet.cells.get(keyOf(c0,r0)) : undefined);
      if (near && near !== cell && near.v[0] !== '=') {
        const look = near.n ? near : literal(near.v).auto;
        if (look && !(look.n?.startsWith('date') && tree.type !== 'ref' && !/^=\s*(MIN|MAX)/i.test(cell.v))) return look;
      } else if (near?.n) return near;
    }
  }
  text(c, r, width) {
    const cell = this.sheet.cells.get(keyOf(c,r));
    if (!cell) return '';
    return show(this.value(c,r),this.format(cell),width);
  }

  /** Replace formulas everywhere after rows or columns of one sheet moved. */
  restructure(axis, at, count) {
    const {sheet} = this, row = axis === 'row', steps = [], limit = row ? ROWS : COLS;
    const end = this.used(sheet);
    if (count > 0 && (row ? end.r : end.c)+count >= limit) return false;
    const map = n => n < at ? n : count < 0 && n < at-count ? undefined : n+count;
    const move = home => (t,pair) => {
      if (this.named(t.sheet,home) !== sheet) return pair ? {c:t.c,r:t.r,c1:pair.c,r1:pair.r} : t;
      const span = (a,b) => {
        const lo = Math.min(a,b), hi = Math.max(a,b), first = map(lo) ?? at, last = hi === limit-1 ? hi : map(hi) ?? at-1;
        return last < first ? undefined : a <= b ? [first,last] : [last,first];
      };
      if (t.type === (row ? 'row' : 'column')) { const s = span(t.a,t.b); return s && {a:s[0],b:s[1]}; }
      if (t.type !== 'ref') return t;
      const s = pair ? span(row ? t.r : t.c,row ? pair.r : pair.c) : [map(row ? t.r : t.c)];
      if (!s || s[0] === undefined || s[0] >= limit) return;
      return row ? {c:t.c,r:s[0],c1:pair?.c,r1:s[1]} : {c:s[0],r:t.r,c1:s[1],r1:pair?.r};
    };
    for (const home of this.sheets) {
      const undo = [], redo = [], moved = new Map();
      for (const [key,cell] of home.cells) {
        let c = colOf(key), r = rowOf(key);
        if (home === sheet) { if (row) r = map(r); else c = map(c); }
        const v = cell.v[0] === '=' ? '='+rewrite(cell.v.slice(1),move(home)) : cell.v;
        if (r !== undefined && c !== undefined) moved.set(keyOf(c,r),v === cell.v ? cell : {...cell,v});
      }
      for (const [key,cell] of home.cells) if (moved.get(key) !== cell) { undo.push([key,cell]); redo.push([key,moved.get(key)]); }
      for (const [key,cell] of moved) if (!home.cells.has(key)) { undo.push([key,undefined]); redo.push([key,cell]); }
      if (undo.length) steps.push({sheet:home,undo,redo});
    }
    const charts = sheet.charts.map(chart => {
      const {c0,r0,c1,r1} = chart.range, t = move(sheet)({type:'ref',c:c0,r:r0},{c:c1,r:r1});
      return t && {...chart,range:{c0:t.c,r0:t.r,c1:t.c1,r1:t.r1}};
    }).filter(Boolean);
    const widths = row ? sheet.widths : new Map([...sheet.widths].map(([c,w]) => [map(c),w]).filter(([c]) => c !== undefined));
    const meta = {charts,widths};
    this.record({sheet,steps,metaUndo:{charts:sheet.charts,widths:sheet.widths},metaRedo:meta});
    return true;
  }

  setSheets(sheets, active) {
    this.record({sheets:{undo:this.sheets,redo:sheets,undoAt:this.active,redoAt:active}});
  }
  addSheet() {
    let n = this.sheets.length+1;
    while (this.named(`Sheet ${n}`)) n++;
    this.setSheets([...this.sheets,freshSheet(`Sheet ${n}`)],this.sheets.length);
  }
  removeSheet() {
    if (this.sheets.length === 1) return false;
    this.setSheets(this.sheets.filter(s => s !== this.sheet),Math.max(0,this.active-1));
    return true;
  }
  renameSheet(name) {
    if (!name || name.length > 40 || /[\x00-\x1f!]/.test(name) || this.sheets.some(s => s !== this.sheet && s.name.toLowerCase() === name.toLowerCase())) return false;
    const old = this.sheet, ref = /^[A-Za-z_][\w.]*$/.test(name) && !/^[A-Za-z]{1,3}\d+$/.test(name) ? name : "'"+name.replaceAll("'","''")+"'";
    const sheets = this.sheets.map(s => ({...s,name:s === old ? name : s.name,cells:new Map([...s.cells].map(([key,cell]) => {
      if (cell.v[0] !== '=') return [key,cell];
      const v = cell.v.replace(/"(?:[^"]|"")*"|('(?:[^']|'')+'|[A-Za-z_][\w.]*)!/g,(m,n) => n && (n[0] === "'" ? n.slice(1,-1).replaceAll("''","'") : n).toLowerCase() === old.name.toLowerCase() ? ref+'!' : m);
      return [key,v === cell.v ? cell : {...cell,v}];
    }))}));
    this.setSheets(sheets,this.active);
    return true;
  }

  sort({c0,c1,r0,r1}, column, down) {
    const rows = [];
    for (let r = r0; r <= r1; r++) rows.push({r,value:this.value(column,r)});
    const blank = v => v === null || v === '';
    const rank = v => typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : typeof v === 'boolean' ? 2 : 3;
    const order = [...rows].sort((a,b) => {
      // Blank cells stay at the bottom either way.
      if (blank(a.value) || blank(b.value)) return blank(a.value)-blank(b.value) || a.r-b.r;
      const n = rank(a.value)-rank(b.value) || (typeof a.value === 'string' ? a.value.localeCompare(b.value,undefined,{sensitivity:'base',numeric:true}) :
        a.value instanceof CellError ? 0 : a.value-b.value);
      return (down ? -n : n) || a.r-b.r;
    });
    const edits = [];
    order.forEach(({r:from},i) => {
      for (let c = c0; c <= c1; c++) {
        const cell = this.sheet.cells.get(keyOf(c,from));
        edits.push([keyOf(c,r0+i),cell?.v[0] === '=' ? {...cell,v:'='+shift(cell.v.slice(1),0,r0+i-from)} : cell]);
      }
    });
    return this.change(edits);
  }
}

export function parseDelimited(text, separator) {
  const rows = [];
  let row = [], value = '', quoted = false, i = 0, wasQuoted = false;
  if (text.charCodeAt(0) === 0xfeff) i = 1;
  for (; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') value += ch;
      else if (text[i+1] === '"') { value += '"'; i++; }
      else quoted = false;
    } else if (ch === '"' && value === '') quoted = wasQuoted = true;
    else if (ch === separator) { row.push(value); value = ''; wasQuoted = false; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i+1] === '\n') i++;
      row.push(value);
      rows.push(row);
      row = [];
      value = '';
      wasQuoted = false;
    } else value += ch;
  }
  if (value !== '' || row.length || wasQuoted) { row.push(value); rows.push(row); }
  return rows;
}
export function sniff(text) {
  const line = text.slice(0,4000).split(/\r?\n/).find(l => l.trim()) ?? '';
  const bare = line.replace(/"(?:[^"]|"")*"/g,'');
  return ['\t',';',','].map(ch => [ch,bare.split(ch).length]).sort((a,b) => b[1]-a[1])[0][1] > 1
    ? ['\t',';',','].map(ch => [ch,bare.split(ch).length]).sort((a,b) => b[1]-a[1])[0][0] : ',';
}
/** Keep a value from a data file as data, unless it is clearly a formula. */
export const imported = value => value[0] === "'" && !/^'[=+\-@]/.test(value) ? "'"+value : value;

export function fromCsv(text, {separator = sniff(text), ...options} = {}) {
  const rows = parseDelimited(text,separator);
  if (rows.length > ROWS || rows.some(row => row.length > COLS)) throw Error(`This file is larger than ${ROWS.toLocaleString('en')} rows by ${COLS} columns`);
  const sheet = freshSheet('Sheet 1');
  rows.forEach((row,r) => row.forEach((value,c) => {
    if (value !== '') sheet.cells.set(keyOf(c,r),{v:imported(value.replace(/\r\n?/g,'\n').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g,' '))});
  }));
  const book = new Workbook([sheet],options);
  Object.assign(book,{separator,eol:text.includes('\r\n') ? '\r\n' : '\n',bom:text.charCodeAt(0) === 0xfeff});
  fitWidths(book);
  return book;
}
export function fitWidths(book, columns) {
  const {sheet} = book, longest = new Map(), {r} = book.used();
  for (const [key,cell] of sheet.cells) {
    const c = colOf(key);
    if ((columns && !columns.has(c)) || cell.v === '' || rowOf(key) > Math.min(r,2000)) continue;
    longest.set(c,Math.max(longest.get(c) ?? 0,[...book.text(c,rowOf(key)).split('\n')[0]].length));
  }
  const widths = new Map(sheet.widths);
  for (const [c,n] of longest) widths.set(c,Math.max(5,Math.min(36,n+2)));
  if (columns) book.change([],{meta:{widths}});
  else sheet.widths = widths;
}
export function toCsv(book, {range, separator = book.separator ?? ',', eol = book.eol ?? '\n', shown = false} = {}) {
  const end = book.used(), {c0 = 0,r0 = 0,c1 = end.c,r1 = end.r} = range ?? {}, out = [];
  for (let r = r0; r <= r1; r++) {
    const row = [];
    for (let c = c0; c <= c1; c++) {
      const cell = book.sheet.cells.get(keyOf(c,r)), raw = cell?.v ?? '';
      // Typed values keep their own text. Only formulas are written as results.
      let text = raw[0] === '=' || shown ? raw[0] === '=' && !shown && !cell.n ? plainResult(book,c,r) : book.text(c,r) : raw[0] === "'" ? raw.slice(1) : raw;
      if (raw[0] === "'" && /^[=+\-@]/.test(text)) text = "'"+text;
      row.push(text.includes(separator) || /["\r\n]/.test(text) ? '"'+text.replaceAll('"','""')+'"' : text);
    }
    if (!range) while (row.length > 1 && row.at(-1) === '') row.pop();
    out.push(row.join(separator));
  }
  return (book.bom && !range ? '\ufeff' : '')+out.join(eol)+(out.length && !range ? eol : '');
}
function plainResult(book, c, r) {
  const look = book.format(book.sheet.cells.get(keyOf(c,r))), value = book.value(c,r);
  return look?.n?.startsWith('date') ? show(value,look) : plain(value);
}

const fields = ['v','n','d','sign','b','i','al','fill'];
export function saveBook(book) {
  return JSON.stringify({grid:1,active:book.active,sheets:book.sheets.map(sheet => ({
    name:sheet.name, freeze:sheet.freeze, widths:Object.fromEntries([...sheet.widths].map(([c,w]) => [columnName(c),w])), charts:sheet.charts,
    cells:Object.fromEntries([...sheet.cells].sort(([a],[b]) => a-b).map(([key,cell]) => {
      const names = Object.keys(cell);
      return [columnName(colOf(key))+(rowOf(key)+1),names.length === 1 ? cell.v : cell];
    })),
  }))},null,1)+'\n';
}
export function loadBook(text, options) {
  const bad = why => { throw Error(`Not a Grid workbook: ${why}`); };
  let data;
  try { data = JSON.parse(text); } catch { bad('it is not valid JSON'); }
  if (data?.grid !== 1 || !Array.isArray(data.sheets) || !data.sheets.length || data.sheets.length > 100) bad('unknown version');
  const place = name => {
    const m = /^([A-Z]{1,2})([1-9]\d{0,5})$/.exec(name);
    if (!m) bad(`cell ${name}`);
    const c = [...m[1]].reduce((n,ch) => n*26+ch.charCodeAt(0)-64,0)-1, r = Number(m[2])-1;
    return r < ROWS ? [c,r] : bad(`cell ${name}`);
  };
  const whole = (n,max) => Number.isInteger(n) && n >= 0 && n <= max;
  const seen = new Set();
  const sheets = data.sheets.map(item => {
    if (typeof item?.name !== 'string' || !item.name || /[\x00-\x1f\x7f!]/.test(item.name) || seen.has(item.name.toLowerCase())) bad('sheet name');
    seen.add(item.name.toLowerCase());
    const sheet = freshSheet(item.name);
    for (const [name,value] of Object.entries(item.cells ?? {})) {
      const cell = typeof value === 'string' ? {v:value} : value;
      if (typeof cell?.v !== 'string' || cell.v.length > 32767 || /[\x00-\x09\x0b-\x1f\x7f-\x9f]/.test(cell.v)) bad(`cell ${name}`);
      const clean = {};
      for (const k of fields) if (cell[k] !== undefined) clean[k] = cell[k];
      if (clean.n !== undefined && !['number','comma','currency','percent','date','datetime'].includes(clean.n) || clean.d !== undefined && !whole(clean.d,10) ||
          clean.fill !== undefined && !whole(clean.fill,7) || clean.al !== undefined && !['start','center','end'].includes(clean.al) ||
          clean.sign !== undefined && !['$','€','£'].includes(clean.sign)) bad(`format of ${name}`);
      for (const k of ['b','i']) if (clean[k] !== undefined) clean[k] = !!clean[k];
      sheet.cells.set(keyOf(...place(name)),clean);
    }
    for (const [name,w] of Object.entries(item.widths ?? {})) whole(w,60) && w > 2 ? sheet.widths.set(place(name+'1')[0],w) : bad('column width');
    if (item.freeze && whole(item.freeze.r,50) && whole(item.freeze.c,20)) sheet.freeze = {r:item.freeze.r,c:item.freeze.c};
    for (const chart of item.charts ?? []) {
      const {type,title = '',range:q} = chart ?? {};
      if (!['column','bar','line'].includes(type) || typeof title !== 'string' || /[\x00-\x1f]/.test(title) || !q || !whole(q.c1,COLS-1) || !whole(q.r1,ROWS-1) || !whole(q.c0,q.c1) || !whole(q.r0,q.r1)) bad('chart');
      sheet.charts.push({type,title,range:{c0:q.c0,r0:q.r0,c1:q.c1,r1:q.r1}});
    }
    return sheet;
  });
  const book = new Workbook(sheets,options);
  book.active = whole(data.active,sheets.length-1) ? data.active : 0;
  return book;
}

/** Turn a selected range into a chart. Text in the first row or column labels it. */
export function chartFrom(book, {type,title,range}) {
  const {r:lastRow,c:lastCol} = book.used(), c0 = range.c0, r0 = range.r0, c1 = Math.min(range.c1,lastCol), r1 = Math.min(range.r1,lastRow);
  const isText = (c,r) => typeof book.value(c,r) === 'string';
  const isDate = (c,r) => book.format(book.sheet.cells.get(keyOf(c,r)))?.n?.startsWith('date');
  let labelled = c1 > c0, header = r1 > r0;
  if (labelled) for (let r = Math.min(r0+1,r1); r <= r1 && labelled; r++) if (typeof book.value(c0,r) === 'number' && !isDate(c0,r)) labelled = false;
  if (header) {
    header = false;
    for (let c = labelled ? c0+1 : c0; c <= c1; c++) if (isText(c,r0)) header = true;
  }
  const labels = [], series = [], left = labelled ? c0+1 : c0, top = header ? r0+1 : r0;
  const amount = (c,r) => { const v = book.value(c,r); return typeof v === 'number' ? v : undefined; };
  // The longer side runs along the axis.
  if (header && c1-left > r1-top) {
    for (let c = left; c <= c1; c++) labels.push(book.text(c,r0) || columnName(c));
    for (let r = top; r <= r1; r++) series.push({name:labelled ? book.text(c0,r) : '',values:labels.map((_,i) => amount(left+i,r))});
  } else {
    for (let r = top; r <= r1; r++) labels.push(labelled ? book.text(c0,r) || String(r+1) : String(r+1));
    for (let c = left; c <= c1; c++) series.push({name:header ? book.text(c,r0) : '',values:labels.map((_,i) => amount(c,top+i))});
  }
  for (let i = series.length-1; i >= 0; i--) if (!series[i].values.some(v => v !== undefined)) series.splice(i,1);
  return {type,title,labels,series:series.length ? series : [{name:'',values:[]}]};
}
