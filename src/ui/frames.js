import { parseUniqueJSON } from '../services/json.js';
import { measure } from '../term/measure.js';
import { BOLD, DEFAULT } from '../term/screen.js';

const maxBytes = 1024*1024;
const maxFrames = 127; // Reserve the 128th timeline key for the final hold.
const profile = {width:'grapheme',encoding:'utf8'};
const positive = n => Number.isInteger(n) && n > 0;
const palette = n => Number.isInteger(n) && n >= DEFAULT && n <= 15;

// Shared by trusted procedural generators and data-only assets. Check the
// entire sequence before allocating even the first destination surface.
export function validateSequence(cols,rows,durationsMs) {
  if (!positive(cols) || cols > 1024 || !positive(rows) || rows > 512 ||
      !Array.isArray(durationsMs) || !durationsMs.length || durationsMs.length > maxFrames ||
      cols*rows*durationsMs.length > 262144)
    throw RangeError('Invalid frame dimensions, count or cell budget');
  let durationMs = 0;
  for (const ms of durationsMs) {
    if (!positive(ms) || (durationMs += ms) > 600000) throw RangeError('Invalid frame duration');
  }
  return durationMs;
}

function parse(source) {
  if (source instanceof Uint8Array) {
    if (source.byteLength > maxBytes) throw RangeError('Frame sheet exceeds 1 MiB');
    try { source = new TextDecoder('utf-8',{fatal:true}).decode(source); }
    catch { throw TypeError('Expected UTF-8 frame data'); }
  }
  if (typeof source !== 'string') return source;
  if (source.length > maxBytes || Buffer.byteLength(source) > maxBytes)
    throw RangeError('Frame sheet exceeds 1 MiB');

  // A sheet has only a root, a single array and its frame records. Bound
  // nesting and container count before parsing even a malformed document.
  let quoted = false, depth = 0, count = 0, separators = 0;
  for (let i=0; i<source.length; i++) {
    const c = source[i];
    if (quoted && c === '\\') i++;
    else if (c === '"') quoted = !quoted;
    else if (!quoted && (c === '{' || c === '[')) {
      if (++depth > 3 || ++count > maxFrames+2) throw RangeError('Excessive frame sheet structure');
    } else if (!quoted && (c === '}' || c === ']')) depth--;
    // Four root commas, three per sprite record and one between records.
    else if (!quoted && c === ',' && ++separators > 3+4*maxFrames)
      throw RangeError('Excessive frame sheet fields');
  }
  try { return parseUniqueJSON(source.replace(/^\uFEFF/,''),'Duplicate frame field'); }
  catch { throw TypeError('Invalid frame sheet JSON'); }
}

// Copy a fixed set of own data properties. Never invoke a getter or toJSON
// on a supplied object. Neither imported data nor its keys enter diagnostics.
function record(input,fields) {
  if (!input || typeof input !== 'object' || ![Object.prototype,null].includes(Object.getPrototypeOf(input)))
    throw TypeError('Expected a frame sheet record');
  const result = Object.create(null);
  for (const key of Reflect.ownKeys(input)) {
    const descriptor = Object.getOwnPropertyDescriptor(input,key);
    if (!fields.includes(key) || !Object.hasOwn(descriptor,'value')) throw TypeError('Invalid frame field');
    result[key] = descriptor.value;
  }
  return result;
}

function readSheet(source) {
  const {version,kind,cols,rows,frames} = record(parse(source),['version','kind','cols','rows','frames']);
  if (version !== 1 || !['sprite','ansi'].includes(kind)) throw TypeError('Unsupported frame sheet');
  if (!Array.isArray(frames) || !frames.length || frames.length > maxFrames ||
      Reflect.ownKeys(frames).length !== frames.length+1)
    throw RangeError('Expected 1 to 127 frames');
  const ansi = kind === 'ansi';
  const fields = ansi ? ['durationMs','data'] : ['durationMs','data','fg','bg'];
  let bytes = 0;
  const items = [];
  for (let i=0; i<frames.length; i++) {
    const frame = record(Object.getOwnPropertyDescriptor(frames,i)?.value,fields);
    const {durationMs,data,fg=DEFAULT,bg=DEFAULT} = frame;
    if (typeof data !== 'string' || !palette(fg) || !palette(bg)) throw TypeError('Invalid frame data or palette');
    if (data.length > maxBytes || (bytes += Buffer.byteLength(data)) > maxBytes)
      throw RangeError('Frame sheet exceeds 1 MiB');
    items.push({data,durationMs,fg,bg});
  }
  return {cols,rows,ansi,items};
}

// Only complete SGR tokens in ANSI frames can change style. No cursor
// movement, erase, mode switches, timing commands or raw output paths.
function walk({cols,rows,ansi},item,dest) {
  const {data} = item;
  let {fg,bg} = item, at = 0, x = 0, y = 0, commands = 0;
  const tokens = /[^\x1b\r\n]+|\r?\n|\x1b\[(?:\d{1,3}(?:;\d{1,3}){0,7})?m/y;
  while (tokens.lastIndex < data.length) {
    const part = tokens.exec(data)?.[0];
    if (!part) throw TypeError('Unsupported frame control');
    if (part.endsWith('\n')) {
      x = 0;
      if (++y > rows) throw RangeError('Too many frame rows');
    } else if (part[0] === '\x1b') {
      if (!ansi || ++commands > 4*cols*rows+16) throw RangeError('Unexpected or excessive frame controls');
      for (const param of part.slice(2,-1).split(';')) {
        const n = Number(param);
        if (n === 0) { fg = bg = DEFAULT; at = 0; }
        else if (n === 1) at = BOLD;
        else if (n === 22) at = 0;
        else if (n === 39) fg = DEFAULT;
        else if (n === 49) bg = DEFAULT;
        else if (n >= 30 && n <= 37) fg = n-30;
        else if (n >= 40 && n <= 47) bg = n-40;
        else if (n >= 90 && n <= 97) fg = n-90+8;
        else if (n >= 100 && n <= 107) bg = n-100+8;
        else throw TypeError('Unsupported frame style');
      }
    } else {
      if (y >= rows || part.length > 32*(cols-x)) throw RangeError('Frame text exceeds bounds');
      for (const {display,cells,start,end} of measure(part,profile)) {
        if (end-start > 32 || display !== part.slice(start,end)) throw TypeError('Invalid frame glyph');
        if (x+cells > cols) throw RangeError('Frame text exceeds bounds');
        if (dest) for (let j=0; j<cells; j++) {
          const i = y*cols+x+j;
          dest.ch[i] = j ? '' : display;
          dest.fg[i] = fg;
          dest.bg[i] = bg;
          dest.at[i] = at;
        }
        x += cells;
      }
    }
  }
}

export function decodeFrames(source) {
  const sheet = readSheet(source), {cols,rows,items} = sheet;
  const durationsMs = items.map(item=>item.durationMs);
  const durationMs = validateSequence(cols,rows,durationsMs);
  for (const item of items) walk(sheet,item);
  const size = cols*rows;
  const frames = items.map(item=>{
    const frame = {cols, rows, ch:new Array(size).fill(' '),
      fg:new Int32Array(size).fill(item.fg), bg:new Int32Array(size).fill(item.bg), at:new Uint8Array(size)};
    walk(sheet,item,frame);
    return frame;
  });
  return Object.freeze({cols,rows,frames:Object.freeze(frames),durationsMs:Object.freeze(durationsMs),durationMs});
}

export function frameTrack(target,{cols,rows,frames,durationsMs,durationMs},{atMs=0}={}) {
  if (validateSequence(cols,rows,durationsMs) !== durationMs ||
      !Array.isArray(frames) || frames.length !== durationsMs.length)
    throw RangeError('Inconsistent frame sequence');
  if (typeof target !== 'string' || !target.length || target.length > 256 ||
      !Number.isInteger(atMs) || atMs < 0 || atMs+durationMs > 0x7fffffff)
    throw RangeError('Invalid frame track target or offset');
  let offset = 0;
  const keyframes = durationsMs.map((ms,value)=>{
    const key = {atMs:offset,value};
    offset += ms;
    return key;
  });
  keyframes.push({atMs:offset,value:frames.length-1});
  return {target,property:'frame',atMs,durationMs,easing:'hold',keyframes};
}
export { prepareFrame } from './surface.js';
