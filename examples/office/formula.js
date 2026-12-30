// Spreadsheet formulas: tokens, a small parser and an evaluator. It never uses
// eval and has no way to reach files or the network.
import { sparkline } from './charts.js';

export const COLS = 702, ROWS = 100000; // A to ZZ
export class CellError {
  constructor(code) { this.code = code; }
  toString() { return this.code; }
}
const fail = code => { throw new CellError(code); };
const E = {div:'#DIV/0!',value:'#VALUE!',ref:'#REF!',name:'#NAME?',na:'#N/A',num:'#NUM!',cycle:'#CYCLE!'};

export function columnName(c) {
  let name = '';
  for (c++; c > 0; c = Math.floor((c-1)/26)) name = String.fromCharCode(65+(c-1)%26)+name;
  return name;
}
export const columnIndex = name => [...name.toUpperCase()].reduce((n,ch) => n*26+ch.charCodeAt(0)-64,0)-1;
export const cellName = (c,r) => columnName(c)+(r+1);

// A rectangular block of values. `ref` remembers where a range came from.
class Block {
  constructor(rows, cols, at, ref) { Object.assign(this,{rows,cols,at,ref}); }
  *[Symbol.iterator]() { for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) yield this.at(r,c); }
}

const pattern = {
  ref:/(?:('(?:[^']|'')+'|[A-Za-z_][\w.]*)!)?(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})(?![\w(.!])/y,
  column:/(?:('(?:[^']|'')+'|[A-Za-z_][\w.]*)!)?(\$?)([A-Za-z]{1,3}):(\$?)([A-Za-z]{1,3})(?![\w(!])/y,
  row:/(?:('(?:[^']|'')+'|[A-Za-z_][\w.]*)!)?(\$?)(\d{1,7}):(\$?)(\d{1,7})(?![\w.])/y,
  number:/(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/y,
  string:/"(?:[^"]|"")*"/y,
  error:/#(?:DIV\/0!|VALUE!|REF!|NAME\?|N\/A|NUM!|CYCLE!)/y,
  name:/[A-Za-z_][\w.]*/y,
  op:/<>|<=|>=|[-+*/^&=<>%(),;:{}]/y,
};
const sheetName = text => text?.startsWith("'") ? text.slice(1,-1).replaceAll("''","'") : text;

/** Split a formula (without "=") into tokens that keep their source positions. */
export function tokenize(source) {
  const tokens = [];
  for (let i = 0; i < source.length;) {
    if (/\s/.test(source[i])) { i++; continue; }
    const start = i;
    let token;
    for (const type of ['string','error','row','column','ref','number','name','op']) {
      const rule = pattern[type];
      rule.lastIndex = i;
      const m = rule.exec(source);
      if (!m) continue;
      if (type === 'ref') {
        const c = columnIndex(m[3]), r = Number(m[5])-1;
        if (c >= COLS || r < 0) continue;
        token = {type,sheet:sheetName(m[1]),prefix:m[1] ? m[1]+'!' : '',c,r,ca:!!m[2],ra:!!m[4]};
      } else if (type === 'column' || type === 'row') {
        const read = type === 'column' ? columnIndex : n => Number(n)-1;
        token = {type,sheet:sheetName(m[1]),prefix:m[1] ? m[1]+'!' : '',a:read(m[3]),aa:!!m[2],b:read(m[5]),ba:!!m[4]};
      } else token = {type,text:m[0]};
      i = rule.lastIndex;
      break;
    }
    if (!token) fail(E.name);
    tokens.push({...token,start,end:i});
  }
  return tokens;
}

const power = {'=':1,'<>':1,'<':1,'>':1,'<=':1,'>=':1,'&':2,'+':3,'-':3,'*':4,'/':4,'^':6};

export function parseFormula(source) {
  const tokens = tokenize(source);
  let i = 0, depth = 0;
  const next = text => tokens[i]?.type === 'op' && tokens[i].text === text && ++i;
  function expression(min) {
    if (++depth > 200) fail(E.value);
    let left = unary();
    for (;;) {
      const token = tokens[i], level = token?.type === 'op' && power[token.text];
      if (!level || level < min) break;
      i++;
      left = {type:'binary',op:token.text,left,right:expression(level+1)};
    }
    depth--;
    return left;
  }
  function unary() {
    // As in other spreadsheets, -2^2 is 4.
    if (next('-')) return {type:'negate',value:unary()};
    if (next('+')) return unary();
    let value = primary();
    while (next('%')) value = {type:'percent',value};
    return value;
  }
  function primary() {
    const token = tokens[i++];
    if (!token) fail(E.value);
    if (token.type === 'number') return {type:'value',value:Number(token.text)};
    if (token.type === 'string') return {type:'value',value:token.text.slice(1,-1).replaceAll('""','"')};
    if (token.type === 'error') return {type:'value',value:new CellError(token.text)};
    if (token.type === 'column') return {type:'range',sheet:token.sheet,c0:Math.min(token.a,token.b),c1:Math.max(token.a,token.b),r0:0,r1:ROWS-1};
    if (token.type === 'row') return {type:'range',sheet:token.sheet,r0:Math.min(token.a,token.b),r1:Math.max(token.a,token.b),c0:0,c1:COLS-1};
    if (token.type === 'ref') {
      const end = tokens[i]?.text === ':' && tokens[i+1]?.type === 'ref' ? tokens[i+1] : undefined;
      if (!end) return {type:'ref',sheet:token.sheet,c:token.c,r:token.r};
      i += 2;
      return {type:'range',sheet:token.sheet,c0:Math.min(token.c,end.c),c1:Math.max(token.c,end.c),r0:Math.min(token.r,end.r),r1:Math.max(token.r,end.r)};
    }
    if (token.type === 'name') {
      const name = token.text.toUpperCase();
      if (next('(')) {
        const args = [];
        if (!next(')')) {
          do {
            const empty = [',',';',')'].includes(tokens[i]?.text);
            args.push(empty ? {type:'value',value:null} : expression(1));
          } while (next(',') || next(';'));
          // Forgive missing closing brackets at the end, as people expect.
          if (!next(')') && i < tokens.length) fail(E.value);
        }
        return {type:'call',name,args};
      }
      if (name === 'TRUE' || name === 'FALSE') return {type:'value',value:name === 'TRUE'};
      fail(E.name);
    }
    if (token.text === '(') {
      const value = expression(1);
      if (!next(')') && i < tokens.length) fail(E.value);
      return value;
    }
    fail(E.value);
  }
  const tree = expression(1);
  if (i < tokens.length) fail(E.value);
  return tree;
}

/** Write function names and cell names in capitals, as they are shown. */
export function tidyFormula(source) {
  let tokens;
  try { tokens = tokenize(source); } catch { return source; }
  let out = '', at = 0;
  tokens.forEach((t,i) => {
    const word = t.type === 'name' && (tokens[i+1]?.text === '(' || /^(true|false)$/i.test(t.text));
    const text = source.slice(t.start,t.end), cut = t.prefix?.length ?? 0;
    out += source.slice(at,t.start)+(word || ['ref','column'].includes(t.type) ? text.slice(0,cut)+text.slice(cut).toUpperCase() : text);
    at = t.end;
  });
  return out+source.slice(at);
}

/** Every cell or range a formula can read. */
export function references(tree, out = []) {
  if (tree.type === 'ref') out.push({sheet:tree.sheet,c0:tree.c,c1:tree.c,r0:tree.r,r1:tree.r});
  else if (tree.type === 'range') out.push(tree);
  else if (tree.type === 'binary') { references(tree.left,out); references(tree.right,out); }
  else if (tree.type === 'call') tree.args.forEach(arg => references(arg,out));
  else if (tree.value?.type) references(tree.value,out);
  return out;
}

/**
 * Rewrite the references in a formula without touching anything else.
 * `move(token)` returns {c,r} for a cell or {a,b} for whole rows or columns, or undefined for #REF!.
 */
export function rewrite(source, move) {
  let tokens;
  try { tokens = tokenize(source); } catch { return source; }
  let out = '', at = 0;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (!['ref','column','row'].includes(token.type)) continue;
    const pair = token.type === 'ref' && tokens[i+1]?.text === ':' && tokens[i+2]?.type === 'ref' ? tokens[i+2] : undefined;
    const to = move(token,pair), last = pair ?? token;
    if (pair) i += 2;
    out += source.slice(at,token.start);
    at = last.end;
    const cell = (t,c,r) => (t.ca ? '$' : '')+columnName(c)+(t.ra ? '$' : '')+(r+1);
    if (!to) out += E.ref;
    else if (token.type === 'ref') out += token.prefix+cell(token,to.c,to.r)+(pair ? ':'+cell(pair,to.c1,to.r1) : '');
    else {
      const name = token.type === 'column' ? columnName : n => n+1;
      out += token.prefix+(token.aa ? '$' : '')+name(to.a)+':'+(token.ba ? '$' : '')+name(to.b);
    }
  }
  return out+source.slice(at);
}
/** Shift relative references, as copying a formula does. */
export const shift = (source, dc, dr) => rewrite(source,(t,end) => {
  if (t.type !== 'ref') {
    const by = t.type === 'column' ? dc : dr, limit = t.type === 'column' ? COLS : ROWS;
    const a = t.a+(t.aa ? 0 : by), b = t.b+(t.ba ? 0 : by);
    return Math.min(a,b) < 0 || Math.max(a,b) >= limit ? undefined : {a,b};
  }
  const place = x => ({c:x.c+(x.ca ? 0 : dc),r:x.r+(x.ra ? 0 : dr)});
  const a = place(t), b = end ? place(end) : a;
  if ([a,b].some(({c,r}) => c < 0 || r < 0 || c >= COLS || r >= ROWS)) return;
  return {...a,c1:b.c,r1:b.r};
});

const DAY = 86400000, EPOCH = Date.UTC(1899,11,30);
export const toSerial = ms => (ms-EPOCH)/DAY;
export const fromSerial = n => new Date(Math.round(EPOCH/1000+n*86400)*1000);
export const dateSerial = (y,m,d) => {
  const date = new Date(0);
  date.setUTCFullYear(y,m-1,d);
  return toSerial(date.getTime());
};

export const plain = v => v === null || v === undefined ? '' : v === true ? 'TRUE' : v === false ? 'FALSE' :
  typeof v === 'number' ? String(Number(v.toPrecision(15))) : String(v);
const scalar = v => {
  if (v instanceof Block) v = v.rows === 1 && v.cols === 1 ? v.at(0,0) : fail(E.value);
  if (v instanceof CellError) throw v;
  return v ?? null;
};
const num = v => {
  v = scalar(v);
  if (v === null) return 0;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number') return v;
  const text = v.trim();
  return text && Number.isFinite(Number(text)) ? Number(text) : fail(E.value);
};
const str = v => plain(scalar(v));
const bool = v => {
  v = scalar(v);
  if (typeof v !== 'string') return !!v;
  return /^true$/i.test(v) ? true : /^false$/i.test(v) ? false : fail(E.value);
};
const all = args => args.flatMap(v => v instanceof Block ? [...v] : [v ?? null]);
// Numbers inside a range count. Text and blanks there are skipped.
const nums = args => args.flatMap(v => {
  if (!(v instanceof Block)) return [num(v)];
  const out = [];
  for (const x of v) {
    if (x instanceof CellError) throw x;
    if (typeof x === 'number') out.push(x);
  }
  return out;
});
const finite = n => Number.isFinite(n) ? n : fail(E.num);
const rank = v => typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2;
export function compare(a, b) {
  if (a === null) a = typeof b === 'string' ? '' : typeof b === 'boolean' ? false : 0;
  if (b === null) b = typeof a === 'string' ? '' : typeof a === 'boolean' ? false : 0;
  if (rank(a) !== rank(b)) return rank(a)-rank(b);
  if (typeof a === 'string') { a = a.toLowerCase(); b = b.toLowerCase(); }
  return a < b ? -1 : a > b ? 1 : 0;
}

function wildcard(text) {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '~' && '*?~'.includes(text[i+1] ?? '-')) out += '\\'+text[++i];
    else out += ch === '*' ? '[^]*?' : ch === '?' ? '[^]' : ch.replace(/[.+^${}()|[\]\\/]/g,'\\$&');
  }
  return new RegExp('^'+out+'$','i');
}
function criterion(rule) {
  rule = scalar(rule);
  if (typeof rule !== 'string') return v => typeof v === typeof rule && compare(v,rule) === 0;
  const [,op,text] = /^(<>|<=|>=|=|<|>)?([^]*)$/.exec(rule);
  const value = text.trim() !== '' && Number.isFinite(Number(text)) ? Number(text) : text;
  if (typeof value === 'number') {
    return v => {
      if (v instanceof CellError) return false;
      if (typeof v !== 'number') return op === '<>';
      const n = v-value;
      return op === '<>' ? n !== 0 : op === '<' ? n < 0 : op === '>' ? n > 0 : op === '<=' ? n <= 0 : op === '>=' ? n >= 0 : n === 0;
    };
  }
  if (op && op !== '=' && op !== '<>') return v => typeof v === 'string' && ({'<':n => n < 0,'>':n => n > 0,'<=':n => n <= 0,'>=':n => n >= 0})[op](compare(v,text));
  const match = wildcard(text);
  return v => !(v instanceof CellError) && (match.test(plain(v)) === (op !== '<>'));
}
const area = v => v instanceof Block ? v : new Block(1,1,() => v);
function filtered(target, pairs) {
  const tests = [];
  for (let i = 0; i < pairs.length; i += 2) {
    const range = area(pairs[i]);
    if (range.rows !== target.rows || range.cols !== target.cols) fail(E.value);
    tests.push([range,criterion(pairs[i+1])]);
  }
  const out = [];
  for (let r = 0; r < target.rows; r++) for (let c = 0; c < target.cols; c++)
    if (tests.every(([range,test]) => test(range.at(r,c)))) out.push(target.at(r,c));
  return out;
}
const onlyNumbers = list => list.filter(v => { if (v instanceof CellError) throw v; return typeof v === 'number'; });
const sum = list => {
  // Compensated, so ten times 0.1 is 1.
  let total = 0, lost = 0;
  for (const v of list) {
    const y = v-lost, t = total+y;
    lost = (t-total)-y;
    total = t;
  }
  return total;
};
const mean = list => list.length ? sum(list)/list.length : fail(E.div);
const variance = (list,less) => {
  if (list.length <= less) fail(E.div);
  const m = mean(list);
  return sum(list.map(v => (v-m)**2))/(list.length-less);
};
const sorted = list => [...list].sort((a,b) => a-b);
const round = (n,d,how = Math.round) => {
  const sign = Math.sign(n), size = Number(Math.abs(n)+'e'+d);
  // toPrecision removes the binary tail, so 1.005 rounds as it reads.
  const value = Number.isFinite(size) ? how(Number(size.toPrecision(15))) : Math.abs(n)*10**d;
  return sign*Number(value+'e'+(-d)) || 0;
};
const line = v => area(v);
function find(value, range, mode) {
  value = scalar(value);
  const list = [...range];
  if (mode === 0) {
    const test = typeof value === 'string' && /[*?~]/.test(value) ? criterion(value) : v => v !== null && !(v instanceof CellError) && rank(v) === rank(value) && compare(v,value) === 0;
    return list.findIndex(test);
  }
  let best = -1;
  list.forEach((v,i) => {
    if (v === null || v instanceof CellError || rank(v) !== rank(value)) return;
    const n = compare(v,value);
    if (mode > 0 ? n <= 0 && (best < 0 || compare(v,list[best]) >= 0) : n >= 0 && (best < 0 || compare(v,list[best]) <= 0)) best = i;
  });
  return best;
}
const months = (n,by) => {
  const d = fromSerial(Math.floor(n)), y = d.getUTCFullYear(), m = d.getUTCMonth()+by;
  return {y,m,d:d.getUTCDate(),last:new Date(Date.UTC(y,m+1,0)).getUTCDate()};
};
const pay = (rate,n,pv,fv = 0,due = 0) => rate ? -rate*(pv*(1+rate)**n+fv)/(((1+rate)**n-1)*(1+rate*due)) : -(pv+fv)/n;

// name: [minimum arguments, maximum, function, signature]
const f = {
  SUM:[1,99,a => sum(nums(a)),'number, …'], AVERAGE:[1,99,a => mean(nums(a)),'number, …'],
  MIN:[1,99,a => nums(a).reduce((x,y) => Math.min(x,y),Infinity),'number, …'], MAX:[1,99,a => nums(a).reduce((x,y) => Math.max(x,y),-Infinity),'number, …'],
  COUNT:[1,99,a => all(a).filter(v => typeof v === 'number').length,'value, …',true],
  COUNTA:[1,99,a => all(a).filter(v => v !== null).length,'value, …',true],
  COUNTBLANK:[1,1,([a]) => all([a]).filter(v => v === null || v === '').length,'range',true],
  COUNTIF:[2,2,([a,b]) => filtered(area(a),[a,b]).length,'range, criterion'],
  COUNTIFS:[2,99,a => filtered(area(a[0]),a).length,'range, criterion, …'],
  SUMIF:[2,3,([a,b,c]) => sum(onlyNumbers(filtered(area(c ?? a),[a,b]))),'range, criterion, [sum_range]'],
  SUMIFS:[3,99,([a,...b]) => sum(onlyNumbers(filtered(area(a),b))),'sum_range, range, criterion, …'],
  AVERAGEIF:[2,3,([a,b,c]) => mean(onlyNumbers(filtered(area(c ?? a),[a,b]))),'range, criterion, [average_range]'],
  AVERAGEIFS:[3,99,([a,...b]) => mean(onlyNumbers(filtered(area(a),b))),'average_range, range, criterion, …'],
  PRODUCT:[1,99,a => nums(a).reduce((x,y) => x*y,1),'number, …'],
  SUMPRODUCT:[1,99,a => {
    const blocks = a.map(area), [first] = blocks;
    if (blocks.some(b => b.rows !== first.rows || b.cols !== first.cols)) fail(E.value);
    const lists = blocks.map(b => [...b]);
    return sum(lists[0].map((_,i) => lists.reduce((n,list) => { const v = list[i]; if (v instanceof CellError) throw v; return n*(typeof v === 'number' ? v : v === true ? 1 : 0); },1)));
  },'range, …'],
  MEDIAN:[1,99,a => { const s = sorted(nums(a)), m = s.length/2; return s.length ? s.length%2 ? s[m|0] : (s[m-1]+s[m])/2 : fail(E.num); },'number, …'],
  MODE:[1,99,a => { const n = new Map(); let best = fail; for (const v of nums(a)) { n.set(v,(n.get(v) ?? 0)+1); if (n.get(v) > 1 && (best === fail || n.get(v) > n.get(best))) best = v; } return best === fail ? fail(E.na) : best; },'number, …'],
  STDEV:[1,99,a => Math.sqrt(variance(nums(a),1)),'number, …'], VAR:[1,99,a => variance(nums(a),1),'number, …'],
  STDEVP:[1,99,a => Math.sqrt(variance(nums(a),0)),'number, …'],
  LARGE:[2,2,([a,k]) => sorted(nums([a])).at(-Math.trunc(num(k))) ?? fail(E.num),'range, k'],
  SMALL:[2,2,([a,k]) => num(k) < 1 ? fail(E.num) : sorted(nums([a]))[Math.trunc(num(k))-1] ?? fail(E.num),'range, k'],
  RANK:[2,3,([v,a,up]) => { const n = num(v), list = nums([a]); return list.includes(n) ? 1+list.filter(x => up !== undefined && num(up) ? x < n : x > n).length : fail(E.na); },'number, range, [ascending]'],
  ROUND:[1,2,([a,d = 0]) => round(num(a),Math.trunc(num(d))),'number, [digits]'],
  ROUNDUP:[1,2,([a,d = 0]) => round(num(a),Math.trunc(num(d)),Math.ceil),'number, [digits]'],
  ROUNDDOWN:[1,2,([a,d = 0]) => round(num(a),Math.trunc(num(d)),Math.floor),'number, [digits]'],
  INT:[1,1,([a]) => Math.floor(num(a)),'number'], TRUNC:[1,2,([a,d = 0]) => round(num(a),Math.trunc(num(d)),Math.floor),'number, [digits]'],
  MOD:[2,2,([a,b]) => { const y = num(b), x = num(a); return y ? x-y*Math.floor(x/y) : fail(E.div); },'number, divisor'],
  ABS:[1,1,([a]) => Math.abs(num(a)),'number'], SIGN:[1,1,([a]) => Math.sign(num(a)),'number'],
  SQRT:[1,1,([a]) => finite(Math.sqrt(num(a))),'number'], POWER:[2,2,([a,b]) => finite(num(a)**num(b)),'number, power'],
  EXP:[1,1,([a]) => finite(Math.exp(num(a))),'number'], LN:[1,1,([a]) => finite(Math.log(num(a))),'number'],
  LOG10:[1,1,([a]) => finite(Math.log10(num(a))),'number'], LOG:[1,2,([a,b = 10]) => finite(num(b) === 10 ? Math.log10(num(a)) : Math.log(num(a))/Math.log(num(b))),'number, [base]'],
  PI:[0,0,() => Math.PI,''], SIN:[1,1,([a]) => Math.sin(num(a)),'radians'], COS:[1,1,([a]) => Math.cos(num(a)),'radians'], TAN:[1,1,([a]) => Math.tan(num(a)),'radians'],
  ASIN:[1,1,([a]) => finite(Math.asin(num(a))),'number'], ACOS:[1,1,([a]) => finite(Math.acos(num(a))),'number'], ATAN:[1,1,([a]) => Math.atan(num(a)),'number'], ATAN2:[2,2,([x,y]) => Math.atan2(num(y),num(x)),'x, y'],
  RADIANS:[1,1,([a]) => num(a)*Math.PI/180,'degrees'], DEGREES:[1,1,([a]) => num(a)*180/Math.PI,'radians'],
  CEILING:[1,2,([a,b = 1]) => num(b) ? round(Math.ceil(round(num(a)/num(b),10))*num(b),10) : 0,'number, [multiple]'],
  FLOOR:[1,2,([a,b = 1]) => num(b) ? round(Math.floor(round(num(a)/num(b),10))*num(b),10) : fail(E.div),'number, [multiple]'],
  RAND:[0,0,(a,x) => x.random(),''], RANDBETWEEN:[2,2,([a,b],x) => { const lo = Math.ceil(num(a)), hi = Math.floor(num(b)); return hi < lo ? fail(E.num) : lo+Math.floor(x.random()*(hi-lo+1)); },'low, high'],
  AND:[1,99,a => all(a).filter(v => v !== null).every(bool),'condition, …'], OR:[1,99,a => all(a).filter(v => v !== null).some(bool),'condition, …'],
  XOR:[1,99,a => all(a).filter(bool).length%2 === 1,'condition, …'], NOT:[1,1,([a]) => !bool(a),'condition'],
  CONCAT:[1,99,a => all(a).map(str).join(''),'text, …'], TEXTJOIN:[3,99,([d,skip,...a]) => all(a).map(str).filter(v => v || !bool(skip)).join(str(d)),'separator, skip_blanks, text, …'],
  LEFT:[1,2,([a,n = 1]) => num(n) < 0 ? fail(E.value) : [...str(a)].slice(0,num(n)).join(''),'text, [count]'],
  RIGHT:[1,2,([a,n = 1]) => { const c = [...str(a)], k = Math.trunc(num(n)); return k < 0 ? fail(E.value) : k ? c.slice(-k).join('') : ''; },'text, [count]'],
  MID:[3,3,([a,s,n]) => num(s) < 1 || num(n) < 0 ? fail(E.value) : [...str(a)].slice(num(s)-1,num(s)-1+num(n)).join(''),'text, start, count'],
  LEN:[1,1,([a]) => [...str(a)].length,'text'], UPPER:[1,1,([a]) => str(a).toUpperCase(),'text'], LOWER:[1,1,([a]) => str(a).toLowerCase(),'text'],
  PROPER:[1,1,([a]) => str(a).toLowerCase().replace(/(^|[^\p{L}'])(\p{L})/gu,(_,x,y) => x+y.toUpperCase()),'text'], TRIM:[1,1,([a]) => str(a).trim().replace(/ +/g,' '),'text'],
  FIND:[2,3,([a,b,s = 1]) => { const i = str(b).indexOf(str(a),num(s)-1); return i < 0 ? fail(E.value) : i+1; },'needle, text, [start]'],
  SEARCH:[2,3,([a,b,s = 1]) => { const i = str(b).toLowerCase().indexOf(str(a).toLowerCase(),num(s)-1); return i < 0 ? fail(E.value) : i+1; },'needle, text, [start]'],
  SUBSTITUTE:[3,4,([a,from,to,n]) => { const s = str(a), x = str(from), y = str(to); if (!x) return s; if (n === undefined) return s.split(x).join(y); let i = -1; for (let k = 0; k < num(n); k++) { i = s.indexOf(x,i+1); if (i < 0) return s; } return s.slice(0,i)+y+s.slice(i+x.length); },'text, old, new, [which]'],
  REPLACE:[4,4,([a,s,n,b]) => { const c = [...str(a)]; c.splice(num(s)-1,num(n),str(b)); return c.join(''); },'text, start, count, new'],
  REPT:[2,2,([a,n]) => { const k = Math.trunc(num(n)), s = str(a); return k < 0 || k*s.length > 32767 ? fail(E.value) : s.repeat(k); },'text, times'],
  VALUE:[1,1,([a]) => { const n = Number(str(a).replace(/[$€£,\s]/g,'').replace(/%$/,'')); return Number.isFinite(n) ? /%\s*$/.test(str(a)) ? n/100 : n : fail(E.value); },'text'],
  EXACT:[2,2,([a,b]) => str(a) === str(b),'text, text'], CHAR:[1,1,([a]) => { const n = num(a); return n >= 32 && n < 0x110000 && !(n >= 127 && n < 160) && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : fail(E.value); },'code'],
  CODE:[1,1,([a]) => str(a).codePointAt(0) ?? fail(E.value),'text'],
  TEXT:[2,2,([a,p],x) => x.format(scalar(a),str(p)),'value, format'],
  TODAY:[0,0,(a,x) => Math.floor(x.now()),''], NOW:[0,0,(a,x) => x.now(),''],
  DATE:[3,3,([y,m,d]) => dateSerial(num(y),Math.trunc(num(m)),Math.trunc(num(d))),'year, month, day'],
  YEAR:[1,1,([a]) => fromSerial(num(a)).getUTCFullYear(),'date'], MONTH:[1,1,([a]) => fromSerial(num(a)).getUTCMonth()+1,'date'], DAY:[1,1,([a]) => fromSerial(num(a)).getUTCDate(),'date'],
  HOUR:[1,1,([a]) => fromSerial(num(a)).getUTCHours(),'time'], MINUTE:[1,1,([a]) => fromSerial(num(a)).getUTCMinutes(),'time'],
  WEEKDAY:[1,2,([a,t = 1]) => { const d = fromSerial(num(a)).getUTCDay(); return num(t) === 2 ? (d+6)%7+1 : num(t) === 3 ? (d+6)%7 : d+1; },'date, [type]'],
  DAYS:[2,2,([a,b]) => Math.floor(num(a))-Math.floor(num(b)),'end, start'],
  EDATE:[2,2,([a,n]) => { const {y,m,d,last} = months(num(a),Math.trunc(num(n))); return toSerial(Date.UTC(y,m,Math.min(d,last))); },'date, months'],
  EOMONTH:[2,2,([a,n]) => { const {y,m,last} = months(num(a),Math.trunc(num(n))); return toSerial(Date.UTC(y,m,last)); },'date, months'],
  VLOOKUP:[3,4,([v,t,c,near = true]) => { const b = area(t), k = num(c)-1; if (k < 0 || k >= b.cols) fail(E.ref); const i = find(v,new Block(b.rows,1,r => b.at(r,0)),bool(near) ? 1 : 0); return i < 0 ? fail(E.na) : b.at(i,k); },'value, table, column, [approximate]'],
  HLOOKUP:[3,4,([v,t,c,near = true]) => { const b = area(t), k = num(c)-1; if (k < 0 || k >= b.rows) fail(E.ref); const i = find(v,new Block(1,b.cols,(r,x) => b.at(0,x)),bool(near) ? 1 : 0); return i < 0 ? fail(E.na) : b.at(k,i); },'value, table, row, [approximate]'],
  XLOOKUP:[3,4,([v,a,b,none]) => { const i = find(v,line(a),0), to = line(b); return i < 0 ? none ?? fail(E.na) : to.rows === 1 ? to.at(0,i) : to.at(i,0); },'value, search_range, result_range, [if_missing]'],
  MATCH:[2,3,([v,a,m = 1]) => { const i = find(v,line(a),Math.sign(num(m))); return i < 0 ? fail(E.na) : i+1; },'value, range, [type]'],
  INDEX:[2,3,([a,r,c]) => { const b = area(a); let y = num(r)-1, x = c === undefined ? 0 : num(c)-1; if (c === undefined && b.rows === 1) { x = y; y = 0; } return y < 0 || x < 0 || y >= b.rows || x >= b.cols ? fail(E.ref) : b.at(y,x); },'range, row, [column]'],
  ROW:[0,1,([a],x) => a === undefined ? x.r+1 : (a.ref?.r0 ?? fail(E.value))+1,'[cell]'], COLUMN:[0,1,([a],x) => a === undefined ? x.c+1 : (a.ref?.c0 ?? fail(E.value))+1,'[cell]'],
  ROWS:[1,1,([a]) => a.ref ? a.ref.r1-a.ref.r0+1 : area(a).rows,'range'], COLUMNS:[1,1,([a]) => a.ref ? a.ref.c1-a.ref.c0+1 : area(a).cols,'range'],
  PMT:[3,5,([r,n,p,v = 0,t = 0]) => finite(pay(num(r),num(n),num(p),num(v),num(t))),'rate, periods, present, [future], [due]'],
  FV:[3,5,([r,n,p,v = 0,t = 0]) => { const i = num(r), k = num(n); return finite(i ? -(num(v)*(1+i)**k+num(p)*(1+i*num(t))*((1+i)**k-1)/i) : -(num(v)+num(p)*k)); },'rate, periods, payment, [present], [due]'],
  PV:[3,5,([r,n,p,v = 0,t = 0]) => { const i = num(r), k = num(n); return finite(i ? -(num(v)+num(p)*(1+i*num(t))*((1+i)**k-1)/i)/(1+i)**k : -(num(v)+num(p)*k)); },'rate, periods, payment, [future], [due]'],
  NPV:[2,99,([r,...a]) => sum(nums(a).map((v,i) => v/(1+num(r))**(i+1))),'rate, value, …'],
  ISBLANK:[1,1,([a]) => all([a])[0] === null,'value',true], ISNUMBER:[1,1,([a]) => typeof all([a])[0] === 'number','value',true],
  ISTEXT:[1,1,([a]) => typeof all([a])[0] === 'string','value',true], ISERROR:[1,1,([a]) => all([a])[0] instanceof CellError,'value',true],
  SPARK:[1,1,([a]) => { const list = [...area(a)].map(v => typeof v === 'number' ? v : NaN); return list.some(Number.isFinite) ? sparkline(list) : ''; },'range'],
  BAR:[2,3,([v,m,w = 10]) => { const k = Math.min(100,Math.max(1,Math.trunc(num(w)))), n = num(m) > 0 ? Math.max(0,Math.min(1,num(v)/num(m))) : fail(E.div); return '█'.repeat(Math.round(n*k))+'░'.repeat(k-Math.round(n*k)); },'value, maximum, [width]'],
};
f.AVG = f.AVERAGE; f.CONCATENATE = f.CONCAT;
// These decide which arguments to evaluate.
const lazy = {
  IF:[2,3,(a,get) => bool(get(a[0])) ? get(a[1]) : a[2] ? get(a[2]) : false,'condition, then, [else]'],
  IFS:[2,99,(a,get) => { for (let i = 0; i+1 < a.length; i += 2) if (bool(get(a[i]))) return get(a[i+1]); return fail(E.na); },'condition, value, …'],
  IFERROR:[2,2,(a,get) => { const v = get(a[0]); return v instanceof CellError ? get(a[1]) : v; },'value, if_error'],
  SWITCH:[3,99,(a,get) => { const v = scalar(get(a[0])); let i = 1; for (; i+1 < a.length; i += 2) if (compare(v,scalar(get(a[i]))) === 0) return get(a[i+1]); return i < a.length ? get(a[i]) : fail(E.na); },'value, case, result, …, [default]'],
  CHOOSE:[2,99,(a,get) => { const i = Math.trunc(num(get(a[0]))); return i < 1 || i >= a.length ? fail(E.value) : get(a[i]); },'index, value, …'],
};
export const signatures = Object.fromEntries(Object.entries({...f,...lazy}).map(([name,[,,,text]]) => [name,`${name}(${text})`]).sort());

const operators = {
  '+':(a,b) => num(a)+num(b), '-':(a,b) => num(a)-num(b), '*':(a,b) => num(a)*num(b),
  '/':(a,b) => num(b) === 0 ? fail(E.div) : num(a)/num(b), '^':(a,b) => num(a)**num(b), '&':(a,b) => str(a)+str(b),
  '=':(a,b) => compare(scalar(a),scalar(b)) === 0, '<>':(a,b) => compare(scalar(a),scalar(b)) !== 0,
  '<':(a,b) => compare(scalar(a),scalar(b)) < 0, '>':(a,b) => compare(scalar(a),scalar(b)) > 0,
  '<=':(a,b) => compare(scalar(a),scalar(b)) <= 0, '>=':(a,b) => compare(scalar(a),scalar(b)) >= 0,
};
const guard = fn => { try { return fn(); } catch (error) { if (error instanceof CellError) return error; throw error; } };

/** Evaluate a tree. `x` supplies cell(ref), block(range), now, random and format. */
export function evaluate(tree, x) {
  const get = node => guard(() => {
    switch (node.type) {
      case 'value': return node.value;
      case 'ref': {
        const value = x.cell(node);
        return new Block(1,1,() => value,{r0:node.r,r1:node.r,c0:node.c,c1:node.c});
      }
      case 'range': return x.block(node,Block);
      case 'negate': return lift(a => -num(a),get(node.value));
      case 'percent': return lift(a => num(a)/100,get(node.value));
      case 'binary': return lift(operators[node.op],get(node.left),get(node.right));
      case 'call': {
        const special = lazy[node.name], entry = special ?? f[node.name];
        if (!entry) fail(E.name);
        const [min,max,fn,,tolerant] = entry, {args} = node;
        if (args.length < min || args.length > max) fail(E.value);
        if (special) return fn(args,get);
        const values = args.map(get);
        for (const v of values) if (v instanceof CellError && !tolerant) return v;
        const result = fn(values.map(v => v === null ? null : v),x);
        return typeof result === 'number' ? finite(result) : result;
      }
    }
  });
  const result = get(tree);
  return guard(() => result instanceof CellError ? result : typeof result === 'number' ? finite(result) : scalar(result));
}
// Apply an operator to every value when either side is a range.
function lift(fn, ...args) {
  const big = args.find(v => v instanceof Block && v.rows*v.cols > 1);
  if (!big) return fn(...args);
  if (args.some(v => v instanceof Block && v.rows*v.cols > 1 && (v.rows !== big.rows || v.cols !== big.cols))) fail(E.value);
  const single = v => v instanceof Block && v.rows*v.cols > 1;
  return new Block(big.rows,big.cols,(r,c) => guard(() => fn(...args.map(v => single(v) ? v.at(r,c) : v))));
}
