import { deflateSync } from 'node:zlib';
import { presentation } from '../session/presentation.js';

const maxBytes = 1024 * 1024;
const maxPixels = 1024 * 1024;
const st = '\x1b\\';
const positive = n => Number.isSafeInteger(n) && n > 0 && n <= 8192;

// Most Sixel terminals have 256 registers. A host can assert fewer.
function sixelColors({sixelColors=256}) {
  return Number.isSafeInteger(sixelColors) && sixelColors >= 2 && sixelColors <= 256 ? sixelColors : 0;
}

// Host assertions only. Never infer graphics support from color depth or keyboard mode.
export function graphicsMode(caps = {}, request = 'text') {
  if (!caps || caps.plain || caps.cells || caps.encoding === 'cp437' || caps.color === 16) return 'text';
  if (caps.kittyGraphics === true && ['auto', 'kitty'].includes(request)) return 'kitty';
  if (caps.sixel === true && positive(caps.cellWidth) && positive(caps.cellHeight) && sixelColors(caps)
      && ['auto', 'sixel'].includes(request)) return 'sixel';
  return 'text';
}

function kitty(rgb, w, h, cols, rows, id) {
  const compressed = deflateSync(rgb, { level: 1 });
  if (4*Math.ceil(compressed.length/3) > maxBytes) return '';
  const data = compressed.toString('base64');
  let out = '';
  for (let i = 0; i < data.length; i += 4096) {
    const header = i ? '' : `a=T,i=${id},p=1,C=1,f=24,o=z,s=${w},v=${h},c=${cols},r=${rows},`;
    out += '\x1b_G' + header + 'q=2,m=' + Number(i + 4096 < data.length) + ';' + data.slice(i, i + 4096) + st;
  }
  return out;
}

// Pick up to `limit` colors for this image. An image with no more colors than
// that is exact. Otherwise repeatedly halve the most spread and used group.
// Works on distinct RGB565 values, so cost does not grow with display size.
// A photo or noise can hold tens of thousands. Group those by 4 bits a channel.
const coarse = 0b1111011110011110, centered = 0b0000100001000001;
function quantize({pixels,width,height,pitch=width},limit) {
  const counts = new Uint32Array(65536);
  let distinct = [];
  for (let y=0;y<height;y++) for (let i=y*pitch,end=i+width;i<end;i++)
    if (!counts[pixels[i]]++) distinct.push(pixels[i]);
  const every = distinct;
  if (every.length>4096) {
    distinct = [];
    const totals = new Map();
    for (const v of every) {
      const key = v&coarse;
      totals.set(key,(totals.get(key) ?? 0)+counts[v]);
    }
    for (const [key,total] of totals) {
      distinct.push(key);
      counts[key] = total;
    }
  }
  const middle = every===distinct ? 0 : centered;
  distinct.sort((a,b)=>a-b);
  const channel = [v=>(v>>11)*255/31,v=>((v>>5)&63)*255/63,v=>(v&31)*255/31];
  function group(values) {
    let axis = 0, spread = 0, total = 0;
    for (let k=0;k<3;k++) {
      let low = 255, high = 0;
      for (const v of values) {
        const c = channel[k](v);
        if (c<low) low = c;
        if (c>high) high = c;
      }
      if (high-low>spread) { spread = high-low; axis = k; }
    }
    for (const v of values) total += counts[v];
    // A small but distinct highlight still outranks a large, even area.
    return {values,axis,total,score:spread*spread*Math.sqrt(total)};
  }
  let groups;
  if (distinct.length<=limit) groups = distinct.map(v=>({values:[v]}));
  else {
    groups = [group(distinct)];
    while (groups.length<limit) {
      let at = 0;
      for (let i=1;i<groups.length;i++) if (groups[i].score>groups[at].score) at = i;
      const {values,axis,score} = groups[at];
      if (!score) break;
      const read = channel[axis];
      values.sort((a,b)=>read(a)-read(b) || a-b);
      let sum = 0, weight = 0;
      for (const v of values) { sum += read(v)*counts[v]; weight += counts[v]; }
      const mean = sum/weight;
      let cut = 1;
      while (cut<values.length-1 && read(values[cut])<=mean) cut++;
      groups[at] = group(values.slice(0,cut));
      groups.push(group(values.slice(cut)));
    }
  }
  const index = new Uint8Array(65536);
  const colors = groups.map(({values},i)=>{
    const sum = [0,0,0];
    let weight = 0;
    for (const v of values) {
      index[v] = i;
      weight += counts[v];
      for (let k=0;k<3;k++) sum[k] += channel[k](v|middle)*counts[v];
    }
    return sum.map(n=>Math.round(n/weight*100/255)).join(';');
  });
  if (every!==distinct) for (const v of every) index[v] = index[v&coarse];
  return {index,colors};
}

// Nearest-pixel scaling happens here, on palette entries. Reuse one strip of
// bit planes for each six scanlines and visit only the columns a color uses.
function sixel({pixels,width,height,pitch=width},{index,colors},w,h) {
  let out = '\x1bP0;0;0q"1;1;' + w + ';' + h;
  const n = colors.length;
  const plane = new Uint8Array(w*n), defined = new Uint8Array(n);
  const first = new Int32Array(n), last = new Int32Array(n);
  const columns = Int32Array.from({length:w},(_,x)=>Math.floor(x*width/w));
  for (let y=0;y<h;y+=6) {
    if (y) out += '-';
    const used = [];
    last.fill(-1);
    for (let row=0;row<6 && y+row<h;row++) {
      const base = Math.floor((y+row)*height/h)*pitch;
      for (let x=0;x<w;x++) {
        const c = index[pixels[base+columns[x]]];
        if (last[c]<0) {
          used.push(c);
          first[c] = last[c] = x;
        } else if (x<first[c]) first[c] = x;
        else if (x>last[c]) last[c] = x;
        plane[c*w+x] |= 1<<row;
      }
    }
    for (const c of used) {
      out += '$#' + c;
      if (!defined[c]) {
        out += ';2;' + colors[c];
        defined[c] = 1;
      }
      const start = c*w, end = start+last[c]+1;
      if (first[c]>0) out += first[c]>3 ? '!'+first[c]+'?' : '?'.repeat(first[c]);
      for (let i=start+first[c];i<end;) {
        const from = i, bits = plane[i++];
        while (i<end && plane[i]===bits) i++;
        const ch = String.fromCharCode(63+bits), count = i-from;
        out += count>3 ? '!'+count+ch : ch.repeat(count);
      }
      plane.fill(0,start+first[c],end);
      if (out.length>maxBytes) return '';
    }
  }
  return out + st;
}

function truecolor({pixels,width,height,pitch=width}) {
  const rgb = Buffer.alloc(width*height*3);
  for (let y=0,i=0;y<height;y++) for (let p=y*pitch,end=p+width;p<end;p++) {
    const v = pixels[p];
    rgb[i++] = (v >> 11)*255/31;
    rgb[i++] = ((v >> 5)&63)*255/63;
    rgb[i++] = (v&31)*255/31;
  }
  return rgb;
}

// Reserve a terminal row to avoid scrolling. Both modes fit the same cells.
// Kitty scales at placement. Sixel has no scaling, so send display pixels.
function encode(mode, id, cw, ch, limit, frame, cols, rows) {
  if (mode === 'text' || !frame || !positive(cols) || !positive(rows) || rows < 2) return '';
  const {pixels,width,height,pitch=width} = frame;
  if (!positive(width) || !positive(height) || width*height > 524288 ||
      !(pixels instanceof Uint16Array) || !Number.isSafeInteger(pitch) || pitch < width ||
      pixels.length < (height-1)*pitch + width) return '';
  const fit = Math.min(cols*cw/width, (rows-1)*ch/height);
  const place = (data,c,r) => data && data.length <= maxBytes ? '\x1b7\x1b[' + (1 + Math.floor((rows-r)/2)) + ';' +
    (1 + Math.floor((cols-c)/2)) + 'H' + data + '\x1b8' : '';
  if (mode === 'kitty') {
    const c = Math.max(1, Math.round(width*fit/cw)), r = Math.max(1, Math.round(height*fit/ch));
    return place(kitty(truecolor(frame),width,height,c,r,id),c,r);
  }
  const palette = quantize(frame,limit);
  // An enlargement can cross the pixel or packet budget on a big display.
  // Prefer a smaller sharp image over giving up on pixels.
  const enlarged = Math.min(fit,Math.sqrt(maxPixels/(width*height)));
  for (const scale of enlarged > 1 ? [enlarged,1] : [Math.min(1,fit)]) {
    const w = Math.floor(width*scale+1e-9), h = Math.floor(height*scale+1e-9);
    if (!w || !h) return '';
    const output = place(sixel(frame,palette,w,h),Math.ceil(w/cw),Math.ceil(h/ch));
    if (output) return output;
  }
  return '';
}

// One trusted host, one exclusive fullscreen image. The session stores only
// the active owner's cleanup and dimensions, never the frame or encoded data.
export function bitmapSurface(caps, request, id = 731) {
  const mode = graphicsMode(caps, request);
  if (!positive(id)) throw new RangeError('image id');
  const cw = mode === 'sixel' ? caps.cellWidth : 8;
  const ch = mode === 'sixel' ? caps.cellHeight : 16;
  const limit = mode === 'sixel' ? sixelColors(caps) : 0;
  const cleanup = mode === 'kitty' ? '\x1b_Ga=d,d=I,q=2,i=' + id + ';' + st : '\x1b[2J';
  let active = false;

  function release(session) {
    const output = presentation.get(session);
    // The app view shares presentation metadata but never owns the session.
    if (output?.bitmap?.release !== release || typeof session.tryBitmap !== 'function') return;
    output.bitmap = undefined;
    session.screen.invalidate();
    session.control(Buffer.from(cleanup,'ascii'));
  }

  function present(session,frame,{clear=false}={}) {
    const output = presentation.get(session);
    if (!output || !session.bitmapReady || mode === 'text') {
      release(session);
      return false;
    }
    const previous = output.bitmap;
    if (previous && (previous.release !== release || previous.width !== frame?.width ||
        previous.height !== frame?.height)) previous.release(session);
    if (!session.bitmapReady) return false;
    const data = encode(mode,id,cw,ch,limit,frame,session.cols,session.rows);
    const prelude = clear && !output.bitmap ? '\x1b[0m\x1b[?25l\x1b[2J' : '';
    if (!data || !session.tryBitmap(Buffer.from(prelude+data,'ascii'))) {
      release(session);
      return false;
    }
    output.bitmap = {release,width:frame.width,height:frame.height};
    return true;
  }

  return {
    mode, present, release,
    // Standalone encoders retain the original host-managed string interface.
    clear() {
      if (!active) return '';
      active = false;
      return cleanup;
    },
    draw(frame,cols,rows) {
      const bytes = encode(mode,id,cw,ch,limit,frame,cols,rows);
      if (bytes) active = true;
      return bytes;
    },
  };
}
