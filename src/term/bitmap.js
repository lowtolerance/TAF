import { deflateSync } from 'node:zlib';
import { presentation } from '../session/presentation.js';

const maxBytes = 1024 * 1024;
const st = '\x1b\\';
const positive = n => Number.isSafeInteger(n) && n > 0 && n <= 8192;

// Host assertions only. Never infer graphics support from color depth or keyboard mode.
export function graphicsMode(caps = {}, request = 'text') {
  if (!caps || caps.plain || caps.cells || caps.encoding === 'cp437' || caps.color === 16) return 'text';
  if (caps.kittyGraphics === true && ['auto', 'kitty'].includes(request)) return 'kitty';
  if (caps.sixel === true && positive(caps.cellWidth) && positive(caps.cellHeight)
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

// 64 fixed colors. Reuse one strip of bit planes for each six scanlines.
function sixel(rgb, w, h) {
  let out = '\x1bP0;0;0q"1;1;' + w + ';' + h;
  const plane = new Uint8Array(w * 64), defined = new Set();
  for (let y = 0; y < h; y += 6) {
    if (y) out += '-';
    plane.fill(0);
    const used = new Set();
    for (let row = 0; row < 6 && y + row < h; row++) {
      for (let x = 0; x < w; x++) {
        const i = ((y + row) * w + x) * 3;
        const color = (rgb[i] >> 6) * 16 + (rgb[i+1] >> 6) * 4 + (rgb[i+2] >> 6);
        plane[color * w + x] |= 1 << row;
        used.add(color);
      }
    }
    for (const c of used) {
      out += '$#' + c;
      if (!defined.has(c)) {
        out += ';2;' + [4,2,0].map(n => Math.round(((c >> n) & 3) * 100 / 3)).join(';');
        defined.add(c);
      }
      for (let x = 0; x < w;) {
        const start = x, bits = plane[c*w + x++];
        while (x < w && plane[c*w + x] === bits) x++;
        if (!bits && x === w) break;
        const ch = String.fromCharCode(63 + bits), count = x - start;
        out += count > 3 ? '!' + count + ch : ch.repeat(count);
        if (out.length > maxBytes) return '';
      }
    }
  }
  return out + st;
}

// Reserve a terminal row to avoid scrolling. Sixel is downsampled to the
// physical cell bounds. Kitty scales the original RGB image at placement.
function encode(mode, id, cw, ch, frame, cols, rows) {
  if (mode === 'text' || !frame || !positive(cols) || !positive(rows) || rows < 2) return '';
  const {pixels,width,height,pitch=width} = frame;
  if (!positive(width) || !positive(height) || width*height > 524288 ||
      !(pixels instanceof Uint16Array) || !Number.isSafeInteger(pitch) || pitch < width ||
      pixels.length < (height-1)*pitch + width) return '';
  const fit = Math.min(cols*cw/width, (rows-1)*ch/height);
  const scale = mode === 'kitty' ? 1 : Math.min(1, fit);
  const w = Math.floor(width*scale), h = Math.floor(height*scale);
  if (!w || !h) return '';
  const c = mode === 'kitty' ? Math.max(1, Math.round(width*fit/cw)) : Math.ceil(w/cw);
  const r = mode === 'kitty' ? Math.max(1, Math.round(height*fit/ch)) : Math.ceil(h/ch);
  const rgb = Buffer.alloc(w*h*3);
  for (let y = 0, i = 0; y < h; y++) {
    const base = Math.floor(y*height/h)*pitch;
    for (let x = 0; x < w; x++) {
      const v = pixels[base + Math.floor(x*width/w)];
      rgb[i++] = (v >> 11)*255/31;
      rgb[i++] = ((v >> 5)&63)*255/63;
      rgb[i++] = (v&31)*255/31;
    }
  }
  const data = mode === 'kitty' ? kitty(rgb,w,h,c,r,id) : sixel(rgb,w,h);
  const start = '\x1b7\x1b[' + (1 + Math.floor((rows-r)/2)) + ';' + (1 + Math.floor((cols-c)/2)) + 'H';
  return data && data.length <= maxBytes ? start + data + '\x1b8' : '';
}

// One trusted host, one exclusive fullscreen image. The session stores only
// the active owner's cleanup and dimensions, never the frame or encoded data.
export function bitmapSurface(caps, request, id = 731) {
  const mode = graphicsMode(caps, request);
  if (!positive(id)) throw new RangeError('image id');
  const cw = mode === 'sixel' ? caps.cellWidth : 8;
  const ch = mode === 'sixel' ? caps.cellHeight : 16;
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
    const data = encode(mode,id,cw,ch,frame,session.cols,session.rows);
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
      const bytes = encode(mode,id,cw,ch,frame,cols,rows);
      if (bytes) active = true;
      return bytes;
    },
  };
}
