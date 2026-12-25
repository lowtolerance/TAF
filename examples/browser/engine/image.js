// PNG, GIF and JPEG in plain JavaScript. A terminal needs a few hundred pixels at
// most, so large pictures are reduced while they decode.
import {inflateSync} from 'node:zlib';

const MAX_PIXELS = 24e6;
const bad = what=>new Error('Damaged '+what+' image');
function checked(width,height,kind) {
  if (!width || !height || width*height > MAX_PIXELS || width > 30000 || height > 30000) throw new Error(width && height ? 'Image is too large' : 'Damaged '+kind+' image');
}

function png(b) {
  let pos = 8, head, palette, alpha;
  const parts = [];
  while (pos+8 <= b.length) {
    const size = b.readUInt32BE(pos), type = b.toString('latin1',pos+4,pos+8), data = b.subarray(pos+8,pos+8+size);
    pos += size+12;
    if (type === 'IHDR') head = {w:data.readUInt32BE(0),h:data.readUInt32BE(4),depth:data[8],color:data[9],interlace:data[12]};
    else if (type === 'PLTE') palette = data;
    else if (type === 'tRNS') alpha = data;
    else if (type === 'IDAT') parts.push(data);
    else if (type === 'IEND') break;
  }
  if (!head) throw bad('PNG');
  const {w,h,depth,color,interlace} = head;
  checked(w,h,'PNG');
  const channels = {0:1,2:3,3:1,4:2,6:4}[color];
  if (!channels || ![1,2,4,8,16].includes(depth) || (color === 3 && !palette)) throw bad('PNG');
  const bits = channels*depth, step = Math.max(1,bits>>3);
  const passes = interlace ? [[0,0,8,8],[4,0,8,8],[0,4,4,8],[2,0,4,4],[0,2,2,4],[1,0,2,2],[0,1,1,2]] : [[0,0,1,1]];
  let need = 0;
  for (const [x,y,dx,dy] of passes) { const pw = Math.ceil((w-x)/dx), ph = Math.ceil((h-y)/dy); if (pw > 0 && ph > 0) need += ph*(1+Math.ceil(pw*bits/8)); }
  const raw = inflateSync(Buffer.concat(parts),{maxOutputLength:need+64,finishFlush:2});
  const out = new Uint8Array(w*h*4);
  let at = 0;
  for (const [x0,y0,dx,dy] of passes) {
    const pw = Math.ceil((w-x0)/dx), ph = Math.ceil((h-y0)/dy), stride = Math.ceil(pw*bits/8);
    if (pw <= 0 || ph <= 0) continue;
    let prior = new Uint8Array(stride);
    for (let y = 0; y < ph; y++) {
      if (at+1+stride > raw.length) return {width:w,height:h,cols:w,rows:h,data:out};
      const filter = raw[at++], line = raw.subarray(at,at+stride);
      at += stride;
      for (let i = 0; i < stride; i++) {
        const a = i >= step ? line[i-step] : 0, up = prior[i], c = i >= step ? prior[i-step] : 0;
        if (filter === 1) line[i] += a;
        else if (filter === 2) line[i] += up;
        else if (filter === 3) line[i] += (a+up)>>1;
        else if (filter === 4) { const p = a+up-c, pa = Math.abs(p-a), pb = Math.abs(p-up), pc = Math.abs(p-c); line[i] += pa <= pb && pa <= pc ? a : pb <= pc ? up : c; }
      }
      prior = line;
      for (let x = 0; x < pw; x++) {
        const o = ((y0+y*dy)*w+x0+x*dx)*4;
        const read = k=>{
          if (depth === 8) return line[x*channels+k];
          if (depth === 16) return line[(x*channels+k)*2];
          return line[x*depth>>3]>>(8-depth-(x*depth&7))&((1<<depth)-1);
        };
        if (color === 3) {
          const i = read(0);
          out[o] = palette[i*3]; out[o+1] = palette[i*3+1]; out[o+2] = palette[i*3+2]; out[o+3] = alpha && i < alpha.length ? alpha[i] : 255;
        } else if (color === 0 || color === 4) {
          const v = read(0);
          out[o] = out[o+1] = out[o+2] = depth < 8 ? v*255/((1<<depth)-1) : v;
          out[o+3] = color === 4 ? read(1) : alpha && depth <= 8 && v === alpha[1] ? 0 : 255;
        } else {
          out[o] = read(0); out[o+1] = read(1); out[o+2] = read(2);
          out[o+3] = color === 6 ? read(3) : alpha && depth === 8 && out[o] === alpha[1] && out[o+1] === alpha[3] && out[o+2] === alpha[5] ? 0 : 255;
        }
      }
    }
  }
  return {width:w,height:h,cols:w,rows:h,data:out};
}

// First frame only.
function gif(b) {
  const w = b.readUInt16LE(6), h = b.readUInt16LE(8), flags = b[10];
  checked(w,h,'GIF');
  let pos = 13, table = b.subarray(pos,pos+(flags&128 ? 3*(2<<(flags&7)) : 0)), clear = -1;
  pos += table.length;
  const out = new Uint8Array(w*h*4);
  while (pos < b.length) {
    const kind = b[pos++];
    if (kind === 0x21) {
      if (b[pos] === 0xf9 && b[pos+2]&1) clear = b[pos+5];
      pos++;
      while (b[pos]) pos += b[pos]+1;
      pos++;
    } else if (kind === 0x2c) {
      const x0 = b.readUInt16LE(pos), y0 = b.readUInt16LE(pos+2), fw = b.readUInt16LE(pos+4), fh = b.readUInt16LE(pos+6), f = b[pos+8];
      pos += 9;
      checked(fw,fh,'GIF');
      if (f&128) { table = b.subarray(pos,pos+3*(2<<(f&7))); pos += table.length; }
      const least = b[pos++], stop = 1<<least, parts = [];
      if (least > 11) throw bad('GIF');
      while (b[pos]) { parts.push(b.subarray(pos+1,pos+1+b[pos])); pos += b[pos]+1; }
      const data = Buffer.concat(parts), prefix = new Int16Array(4096), suffix = new Uint8Array(4096), stack = new Uint8Array(4097);
      for (let i = 0; i < stop; i++) suffix[i] = i;
      let size = least+1, next = stop+2, old = -1, first = 0, acc = 0, n = 0, i = 0;
      const total = fw*fh, rows = [];
      if (f&64) for (const [s,d] of [[0,8],[4,8],[2,4],[1,2]]) for (let y = s; y < fh; y += d) rows.push(y);
      for (const byte of data) {
        acc |= byte<<n;
        n += 8;
        while (n >= size) {
          let code = acc&((1<<size)-1);
          acc >>>= size;
          n -= size;
          if (code === stop) { size = least+1; next = stop+2; old = -1; continue; }
          if (code === stop+1 || i >= total) return {width:w,height:h,cols:w,rows:h,data:out};
          const given = code;
          let top = 0;
          if (old < 0) { if (code > stop) throw bad('GIF'); }
          else if (code >= next) { if (code > next) throw bad('GIF'); stack[top++] = first; code = old; }
          while (code >= stop) { stack[top++] = suffix[code]; code = prefix[code]; }
          first = suffix[code];
          stack[top++] = first;
          if (old >= 0 && next < 4096) { prefix[next] = old; suffix[next++] = first; if (next === 1<<size && size < 12) size++; }
          old = given;
          while (top && i < total) {
            const c = stack[--top], x = x0+i%fw, r = i/fw|0, y = y0+(rows.length ? rows[r] : r);
            i++;
            if (c === clear || x >= w || y >= h) continue;
            const o = (y*w+x)*4;
            out[o] = table[c*3]; out[o+1] = table[c*3+1]; out[o+2] = table[c*3+2]; out[o+3] = 255;
          }
        }
      }
      return {width:w,height:h,cols:w,rows:h,data:out};
    } else break;
  }
  throw bad('GIF');
}

const ZIGZAG = new Uint8Array([0,1,8,16,9,2,3,10,17,24,32,25,18,11,4,5,12,19,26,33,40,48,41,34,27,20,13,6,7,14,21,28,35,42,49,56,57,50,43,36,29,22,15,23,30,37,44,51,58,59,52,45,38,31,39,46,53,60,61,54,47,55,62,63]);
const COS = Float32Array.from({length:64},(_,i)=>{ const x = i>>3, u = i&7; return Math.cos((2*x+1)*u*Math.PI/16)*(u ? .5 : Math.SQRT1_2/2); });

// Huffman table as a flat lookup on up to 16 bits, split into 8 + 8.
function huffman(counts,symbols) {
  const fast = new Uint16Array(256), slow = new Map();
  let code = 0, k = 0;
  for (let bits = 1; bits <= 16; bits++) {
    for (let i = 0; i < counts[bits-1]; i++, code++, k++) {
      if (bits <= 8) for (let j = 0; j < 1<<(8-bits); j++) fast[(code<<(8-bits))+j] = bits<<8|symbols[k];
      else slow.set(bits<<16|code,symbols[k]);
    }
    code <<= 1;
  }
  return {fast,slow};
}

function jpeg(b,want) {
  let pos = 2, frame, restart = 0, adobe = -1;
  const quant = [], dc = [], ac = [];
  function scan(parts,ss,se,ah,al) {
    let acc = 0, n = 0, eob = 0, ended = false;
    const bit = count=>{
      while (n < count) {
        let byte = 0;
        if (!ended && pos < b.length) {
          byte = b[pos++];
          if (byte === 0xff) { const next = b[pos]; if (next === 0) pos++; else { pos--; ended = true; byte = 0; } }
        } else ended = true;
        acc = (acc<<8|byte)&0xffffff;
        n += 8;
      }
      n -= count;
      return acc>>n&((1<<count)-1);
    };
    const symbol = t=>{
      if (!t) throw bad('JPEG');
      const peek = bit(8), hit = t.fast[peek];
      if (hit) { n += 8-(hit>>8); return hit&255; }
      let code = peek;
      for (let bits = 9; bits <= 16; bits++) { code = code<<1|bit(1); const s = t.slow.get(bits<<16|code); if (s !== undefined) return s; }
      if (ended) return 0;
      throw bad('JPEG');
    };
    const extend = s=>{ if (!s) return 0; const v = s > 8 ? bit(s-8)<<8|bit(8) : bit(s); return v < 1<<(s-1) ? v-(1<<s)+1 : v; };
    function block(c,o) {
      const z = c.coef;
      if (!frame.progressive) {
        const t = symbol(dc[c.dc]);
        z[o] = c.last += extend(t);
        for (let k = 1; k < 64;) {
          const rs = symbol(ac[c.ac]), s = rs&15, r = rs>>4;
          if (!s) { if (r < 15) break; k += 16; continue; }
          k += r;
          if (k > 63) break;
          z[o+ZIGZAG[k++]] = extend(s);
        }
        return;
      }
      if (!ss) {
        if (!ah) z[o] = (c.last += extend(symbol(dc[c.dc])))*(1<<al);
        else if (bit(1)) z[o] |= 1<<al;
        return;
      }
      if (!ah) {
        if (eob) { eob--; return; }
        for (let k = ss; k <= se;) {
          const rs = symbol(ac[c.ac]), s = rs&15, r = rs>>4;
          if (!s) { if (r < 15) { eob = (1<<r)-1+(r ? bit(r) : 0); break; } k += 16; continue; }
          k += r;
          if (k > 63) break;
          z[o+ZIGZAG[k++]] = extend(s)*(1<<al);
        }
        return;
      }
      const plus = 1<<al;
      const refine = i=>{ if (bit(1) && !(z[i]&plus)) z[i] += z[i] < 0 ? -plus : plus; };
      let k = ss;
      if (!eob) for (; k <= se; k++) {
        const rs = symbol(ac[c.ac]), s = rs&15;
        let r = rs>>4, value = 0;
        if (s) value = bit(1) ? plus : -plus;
        else if (r < 15) { eob = (1<<r)+(r ? bit(r) : 0); break; }
        for (; k <= se; k++) {
          const i = o+ZIGZAG[k];
          if (z[i]) refine(i);
          else if (r-- === 0) { if (value) z[i] = value; break; }
        }
        if (ended && !n) return;
      }
      if (eob) { for (; k <= se; k++) { const i = o+ZIGZAG[k]; if (z[i]) refine(i); } eob--; }
    }
    const one = parts.length === 1, c0 = parts[0];
    const across = one ? Math.ceil(Math.ceil(frame.w*c0.h/frame.hMax)/8) : frame.mx, down = one ? Math.ceil(Math.ceil(frame.h*c0.v/frame.vMax)/8) : frame.my;
    for (let i = 0, total = across*down; i < total; i++) {
      if (restart && i && i%restart === 0) {
        n = 0; eob = 0; ended = false;
        while (pos < b.length-1 && !(b[pos] === 0xff && b[pos+1] >= 0xd0 && b[pos+1] <= 0xd9)) pos++;
        if (b[pos+1] === 0xd9) return;
        pos += 2;
        for (const c of parts) c.last = 0;
      }
      if (ended && n <= 0) return;
      const x = i%across, y = i/across|0;
      if (one) block(c0,(y*c0.bw+x)*64);
      else for (const c of parts) for (let v = 0; v < c.v; v++) for (let h = 0; h < c.h; h++) block(c,((y*c.v+v)*c.bw+x*c.h+h)*64);
    }
  }
  while (pos < b.length-3) {
    if (b[pos] !== 0xff) { pos++; continue; }
    const mark = b[pos+1];
    if (mark === 0xff) { pos++; continue; }
    pos += 2;
    if (mark === 0xd9) break;
    if (mark === 0 || mark === 1 || (mark >= 0xd0 && mark <= 0xd8)) continue;
    const size = b.readUInt16BE(pos), end = Math.min(b.length,pos+size);
    let p = pos+2;
    if (mark === 0xdb) while (p < end) {
      const t = b[p++], table = quant[t&15] = new Uint16Array(64);
      for (let i = 0; i < 64; i++) { table[ZIGZAG[i]] = t>>4 ? b.readUInt16BE(p) : b[p]; p += t>>4 ? 2 : 1; }
    } else if (mark === 0xc4) while (p+17 <= end) {
      const t = b[p++], counts = b.subarray(p,p+16);
      p += 16;
      const total = counts.reduce((x,y)=>x+y,0);
      (t>>4 ? ac : dc)[t&15] = huffman(counts,b.subarray(p,p+total));
      p += total;
    } else if (mark === 0xdd) restart = b.readUInt16BE(p);
    else if (mark === 0xee && b.toString('latin1',p,p+5) === 'Adobe') adobe = b[p+11];
    else if (mark === 0xc0 || mark === 0xc1 || mark === 0xc2) {
      if (frame) throw bad('JPEG');
      frame = {progressive:mark === 0xc2,h:b.readUInt16BE(p+1),w:b.readUInt16BE(p+3),parts:[]};
      checked(frame.w,frame.h,'JPEG');
      if (b[p] !== 8) throw new Error('Unsupported JPEG image');
      for (let i = 0; i < b[p+5]; i++) { const q = p+6+i*3; frame.parts.push({id:b[q],h:b[q+1]>>4,v:b[q+1]&15,q:b[q+2],last:0}); }
      if (![1,3,4].includes(frame.parts.length) || frame.parts.some(c=>!c.h || !c.v || c.h > 4 || c.v > 4)) throw bad('JPEG');
      frame.hMax = Math.max(...frame.parts.map(c=>c.h)); frame.vMax = Math.max(...frame.parts.map(c=>c.v));
      frame.mx = Math.ceil(frame.w/8/frame.hMax); frame.my = Math.ceil(frame.h/8/frame.vMax);
      for (const c of frame.parts) { c.bw = frame.mx*c.h; c.bh = frame.my*c.v; c.coef = new Int16Array(c.bw*c.bh*64); }
    } else if (mark > 0xc2 && mark < 0xd0 && mark !== 0xc8 && mark !== 0xcc) throw new Error('Unsupported JPEG image');
    else if (mark === 0xda) {
      if (!frame) throw bad('JPEG');
      const parts = [];
      for (let i = 0; i < b[p]; i++) { const c = frame.parts.find(c=>c.id === b[p+1+i*2]); if (!c) throw bad('JPEG'); c.dc = b[p+2+i*2]>>4; c.ac = b[p+2+i*2]&15; c.last = 0; parts.push(c); }
      if (!parts.length) throw bad('JPEG');
      const q = p+1+b[p]*2, spec = [b[q],b[q+1],b[q+2]>>4,b[q+2]&15];
      pos = end;
      scan(parts,...spec);
      continue;
    }
    pos = end;
  }
  if (!frame) throw bad('JPEG');
  // The first coefficient of a block is its average, so an eighth of the size is free.
  const small = Math.max(frame.w,frame.h*2)/8 >= want, unit = small ? 1 : 8;
  const cols = Math.ceil(frame.w*unit/8), rows = Math.ceil(frame.h*unit/8), out = new Uint8Array(cols*rows*4);
  const clamp = v=>v < 0 ? 0 : v > 255 ? 255 : v;
  for (const c of frame.parts) {
    const q = quant[c.q];
    if (!q) throw bad('JPEG');
    const stride = c.bw*unit, plane = c.plane = new Uint8ClampedArray(stride*c.bh*unit), tmp = new Float32Array(64), z = c.coef;
    for (let j = 0, o = 0; j < c.bh; j++) for (let i = 0; i < c.bw; i++, o += 64) {
      const flat = z[o]*q[0]/8+128;
      if (small) { plane[j*stride+i] = flat; continue; }
      let last = 63;
      while (last && !z[o+last]) last--;
      const base = j*8*stride+i*8;
      if (!last) { for (let y = 0; y < 8; y++) plane.fill(flat,base+y*stride,base+y*stride+8); continue; }
      const height = (last>>3)+1;
      for (let v = 0; v < height; v++) for (let x = 0; x < 8; x++) {
        let s = 0;
        for (let u = 0; u < 8; u++) { const k = z[o+v*8+u]; if (k) s += k*q[v*8+u]*COS[x*8+u]; }
        tmp[v*8+x] = s;
      }
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
        let s = 128;
        for (let v = 0; v < height; v++) s += tmp[v*8+x]*COS[y*8+v];
        plane[base+y*stride+x] = s;
      }
    }
    c.coef = undefined;
  }
  const [A,B,C,K] = frame.parts;
  const sample = (c,x,y)=>c.plane[(y*c.v/frame.vMax|0)*c.bw*unit+(x*c.h/frame.hMax|0)];
  const plain = adobe === 0 || (adobe < 0 && A.id === 82 && B?.id === 71);
  for (let y = 0, o = 0; y < rows; y++) for (let x = 0; x < cols; x++, o += 4) {
    let r = sample(A,x,y), g = r, bl = r;
    if (B) {
      const cb = sample(B,x,y), cr = sample(C,x,y);
      if (plain) { g = cb; bl = cr; }
      else { const Y = r; r = clamp(Y+1.402*(cr-128)); g = clamp(Y-.344136*(cb-128)-.714136*(cr-128)); bl = clamp(Y+1.772*(cb-128)); }
    }
    if (K) { const k = sample(K,x,y)/255; r *= k; g *= k; bl *= k; }
    out[o] = r; out[o+1] = g; out[o+2] = bl; out[o+3] = 255;
  }
  return {width:frame.w,height:frame.h,cols,rows,data:out};
}

/** Reduce to at most `want` columns by averaging whole blocks of pixels. */
function reduce(image,want) {
  const k = Math.max(1,Math.floor(Math.max(image.cols/want,image.rows/(want*2))));
  if (k === 1) return image;
  const {cols,rows,data} = image, w = Math.ceil(cols/k), h = Math.ceil(rows/k), out = new Uint8Array(w*h*4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, a = 0, n = 0;
    for (let j = y*k; j < Math.min(rows,(y+1)*k); j++) for (let i = x*k; i < Math.min(cols,(x+1)*k); i++) {
      const o = (j*cols+i)*4, v = data[o+3];
      r += data[o]*v; g += data[o+1]*v; b += data[o+2]*v; a += v; n++;
    }
    const o = (y*w+x)*4;
    if (a) { out[o] = r/a; out[o+1] = g/a; out[o+2] = b/a; out[o+3] = a/n; }
  }
  return {...image,cols:w,rows:h,data:out};
}

export function imageType(b) {
  if (b[0] === 0x89 && b[1] === 0x50) return 'png';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'gif';
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpeg';
}

/** Returns {width,height,cols,rows,data}. width and height describe the original. */
export function decodeImage(bytes,want = 400) {
  const b = Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength), type = imageType(b);
  if (!type) throw new Error('Unsupported image');
  return reduce(type === 'png' ? png(b) : type === 'gif' ? gif(b) : jpeg(b,want),want);
}
