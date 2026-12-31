import {deflateSync} from 'node:zlib';
export {advertised,probe} from './negotiation.mjs';

const width = 320, height = 200, area = width*height;
const raw = -32768, vectorBytes = 520;
const defaults = [0,-1,1,-16,16,-width,width];

function field(n) {
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw RangeError('placement or ID');
  return n;
}

export function wrap(payload,{id=1,cols=80,rows=25}={}) {
  let header = 'a=T,i='+field(id)+',C=1,f=1001,o=z,s=320,v=200,c='+field(cols)+',r='+field(rows)+',';
  if (!(payload instanceof Uint8Array || payload instanceof Uint8ClampedArray || payload instanceof ArrayBuffer)
      || payload.byteLength < 1 || payload.byteLength > 65290) throw RangeError('IDX1 payload size');
  const body = deflateSync(payload,{level:1}).toString('base64');
  let out = '';
  for (let i=0; i<body.length; i+=4096) {
    out += '\x1b_G'+header+'q=2,m='+(i+4096<body.length?1:0)+';'+body.slice(i,i+4096)+'\x1b\\';
    header = '';
  }
  return out;
}

// Check lengths before copying. Buffer.from(ArrayBuffer) alone would alias the caller.
function plane(input,size) {
  if (input instanceof ArrayBuffer) input = new Uint8Array(input);
  if (!(input instanceof Uint8Array || input instanceof Uint8ClampedArray || Array.isArray(input))
      || input.length !== size) throw RangeError('IDX1 frame size');
  if (!Array.isArray(input)) return Buffer.from(input);
  const copy = Buffer.alloc(size);
  for (let i=0; i<size; i++) {
    const v = input[i];
    if (!Number.isInteger(v) || v < 0 || v > 255) throw RangeError('IDX1 byte');
    copy[i] = v;
  }
  return copy;
}

function candidates(offsets) {
  if (offsets === undefined) return defaults;
  if (!(Array.isArray(offsets) || offsets instanceof Int16Array) || offsets.length > 64)
    throw RangeError('offsets');
  const copy = new Int16Array(offsets.length);
  for (let i=0; i<copy.length; i++) {
    const d = offsets[i];
    if (!Number.isInteger(d) || Math.abs(d) > 32767) throw RangeError('offset');
    copy[i] = d;
  }
  return copy;
}

// As in TAF Quake, sparse 2x2 matches suggest offsets. Collisions can only
// change the search order or ratio. Each proposed tile is scored in full.
function hash(frame,i) {
  const block = frame[i] | frame[i+1]<<8 | frame[i+width]<<16 | frame[i+width+1]<<24;
  return Math.imul(block,0x327e319d) >>> 17;
}

function predict(output,pixels,prior,offsets,table) {
  if (table) {
    table.fill(0);
    for (let i=0; i<area-width-1; i+=3) table[hash(prior,i)] = i+1;
  }
  let k = 0;
  for (let y=0; y<height; y+=16) for (let x=0; x<width; x+=16) {
    const rows = Math.min(16,height-y);
    const start = y*width+x, end = start+width*(rows-1)+16;
    let best = raw, hits = 0;
    // Seven default offsets, then at most two neighbours and ten hash probes.
    for (let n=0; n<offsets.length+(table?12:0); n++) {
      const extra = n-offsets.length;
      let d;
      if (extra < 0) d = offsets[n];
      else if (extra === 0) d = x ? output.readInt16LE(k-2) : raw;
      else if (extra === 1) d = y ? output.readInt16LE(k-40) : raw;
      else {
        const trial = extra-2;
        const i = start+(trial*7)%15+width*((trial*11)%(rows-1));
        const pos = table[hash(pixels,i)];
        if (!pos) continue;
        d = pos-1-i;
      }
      if (d === best || d <= raw || d > 32767 || start+d < 0 || end+d > area) continue;
      let score = 0;
      for (let j=start; j<end; j+=width) {
        for (let i=j; i<j+16; i++) score += Number(pixels[i] === prior[i+d]);
      }
      if (score > hits) {
        hits = score;
        best = d;
        if (hits === rows*16) break;
      }
    }
    // Avoid a noisy vector table and decorrelated bytes on scene cuts.
    if (table && hits < rows*6) best = raw;
    output.writeInt16LE(best,k);
    k += 2;
    for (let j=start; j<end; j+=width) for (let i=j; i<j+16; i++) {
      const v = pixels[i], p = best === raw ? 0 : prior[i+best];
      output[vectorBytes+i] = v === p ? 0 : v + Number(v < p);
    }
  }
}

// One encoder per image per session. Commit only after ordered enqueue.
export class Encoder {
  #prev;
  #epoch = 0;
  #placement;
  #motion;
  #table;

  constructor({id=1,cols=80,rows=25,motion=false}={}) {
    this.#placement = {id:field(id),cols:field(cols),rows:field(rows)};
    if (typeof motion !== 'boolean') throw TypeError('motion');
    this.#motion = motion;
  }

  reset() {
    this.#prev = this.#table = undefined;
    this.#epoch++;
  }

  prepare(rgb,indices,{key=false,motion=this.#motion,offsets}={}) {
    if (typeof motion !== 'boolean' || typeof key !== 'boolean') throw TypeError('motion or key');
    const search = candidates(offsets);
    const colors = plane(rgb,768), pixels = plane(indices,area);
    const old = this.#prev, epoch = this.#epoch;
    const seq = key || !old || old.seq === 29 ? 0 : old.seq+1;
    const palette = !seq || !old.colors.equals(colors);
    const changed = !seq || !old.pixels.equals(pixels);
    const offset = (seq ? 2 : 1) + (palette ? 768 : 0);
    const payload = Buffer.alloc(offset + (changed ? area + (seq ? vectorBytes : 0) : 0));
    payload[0] = seq;
    if (seq) payload[1] = Number(palette) + 2*Number(changed);
    if (palette) colors.copy(payload,offset-768);
    if (!seq) pixels.copy(payload,offset);
    else if (changed) {
      const table = motion && offsets === undefined ? (this.#table ??= new Uint16Array(32768)) : null;
      predict(payload.subarray(offset),pixels,old.pixels,search,table);
    }
    const wire = wrap(payload,this.#placement);
    return Object.freeze({wire,seq,commit:() => {
      if (epoch !== this.#epoch) throw Error('stale candidate');
      this.#prev = {seq,colors,pixels};
      this.#epoch++;
    }});
  }
}
