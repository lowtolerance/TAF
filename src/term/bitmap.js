import { nearest16 } from './caps.js';
import { rgb } from './screen.js';
import { deflateSync } from 'node:zlib';
import { diagnosticSources, presentation } from '../session/presentation.js';

const maxBytes = 1024 * 1024;
const maxPixels = 1024 * 1024;
const st = '\x1b\\';
const positive = n => Number.isSafeInteger(n) && n > 0 && n <= 8192;

// Convert packed RGB or a TAF rgb() value into one bounded source for every
// presentation path. Callers resolve indexed colors with their own palette.
export function rasterFrame({width,height,sample}) {
  if (!positive(width) || !positive(height) || width*height>524288)
    throw RangeError('Invalid raster size');
  if (typeof sample!=='function') throw TypeError('Expected a pixel sampler');
  const pixels = new Uint16Array(width*height);
  for (let y=0,i=0;y<height;y++) for (let x=0;x<width;x++) {
    const v = sample(x,y);
    if (!Number.isInteger(v) || v<0 || v>0x1ffffff) throw RangeError('Expected packed RGB');
    pixels[i++] = ((v>>8)&0xf800) | ((v>>5)&0x7e0) | ((v>>3)&31);
  }
  return {width,height,pixels};
}

import {graphicsMode, sixelColors} from './graphics-mode.js';
export {graphicsMode};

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

function validFrame(frame) {
  if (!frame) return false;
  const {pixels,width,height,pitch=width} = frame;
  return positive(width) && positive(height) && width*height <= 524288 &&
    pixels instanceof Uint16Array && Number.isSafeInteger(pitch) && pitch >= width &&
    pixels.length >= (height-1)*pitch + width;
}

// Reserve a row. Adaptive Kitty and Sixel also fit the transmitted raster.
function encode(mode, id, cw, ch, limit, frame, cols, rows, adaptive=false, ceiling=maxBytes, region) {
  if (mode === 'text' || !frame || !positive(cols) || !positive(rows) || (!region && rows < 2)) return '';
  const {pixels,width,height,pitch=width} = frame;
  if (!validFrame(frame)) return '';
  const stretch = region?.fit === 'stretch';
  const usable = region ? rows : rows-1;
  const fit = Math.min(cols*cw/width, usable*ch/height);
  function place(data,c,r) {
    if (!data || c>cols || r>usable) return '';
    const x = (region?.x ?? 0)+Math.floor((cols-c)/2);
    const y = (region?.y ?? 0)+Math.floor((rows-r)/2);
    // Browser presentation has no cursor. Only its explicit region extension
    // takes absolute cell offsets. Native Kitty x/y are source crop fields.
    const packet = region?.web
      ? data.replace(',q=2,',',x='+x+',y='+y+',q=2,')
      : '\x1b7\x1b['+(y+1)+';'+(x+1)+'H'+data+'\x1b8';
    return packet.length<=ceiling ? packet : '';
  }
  if (mode === 'kitty') {
    const c = stretch ? cols : Math.max(1,Math.round(width*fit/cw));
    const r = stretch ? rows : Math.max(1,Math.round(height*fit/ch));
    const scale = mode === 'kitty' && !adaptive ? 1 : Math.min(1, fit);
    const w = stretch ? Math.min(width,cols*cw) : Math.floor(width*scale);
    const h = stretch ? Math.min(height,rows*ch) : Math.floor(height*scale);
    if (!w || !h) return '';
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
    return place(kitty(rgb,w,h,c,r,id),c,r);
  }
  if (stretch && cols*cw*rows*ch>maxPixels) return '';
  const palette = quantize(frame,limit);
  if (stretch) return place(sixel(frame,palette,cols*cw,rows*ch),cols,rows);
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
  return surface(caps,request,id);
}

function surface(caps,request,id,budget) {
  const mode = graphicsMode(caps, request);
  if (!positive(id)) throw new RangeError('image id');
  const measured = mode === 'sixel' || (budget && positive(caps.cellWidth) && positive(caps.cellHeight));
  const cw = measured ? caps.cellWidth : 8;
  const ch = measured ? caps.cellHeight : 16;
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
    const ceiling = Math.min(maxBytes,budget ?? maxBytes,output.bitmapBudget());
    const prelude = output.bitmap ? '' : clear ? '\x1b[0m\x1b[?25l\x1b[2J' : budget ? '\x1b[2J' : '';
    const colors = ceiling <= 32768 ? Math.min(limit,64) : limit;
    const data = encode(mode,id,cw,ch,colors,frame,session.cols,session.rows,!!budget,ceiling-prelude.length);
    if (!data || !session.tryBitmap(Buffer.from(prelude+data,'ascii'))) {
      release(session);
      return false;
    }
    output.bitmap = {release,mode,width:frame.width,height:frame.height};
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

// A classic terminal has bright foreground ink but only eight backgrounds.
// Turn the block over to preserve a bright lower half where possible.
function classicPair(screen,x,y,top,bottom) {
  const a = nearest16(top), b = nearest16(bottom);
  if (b < 8) screen.set(x,y,'▀',a,b);
  else if (a < 8) screen.set(x,y,'▄',b,a);
  else if (a === b) screen.set(x,y,'█',a,0);
  else screen.set(x,y,'▀',a,b & 7);
}

// Screen owns encoding, wide-cell retirement, diffing and last-cell avoidance.
// Every source pixel contributes. Integer boundaries partition odd and pitched
// frames without gaps. Replicate the nearest sample when magnifying.
const quadrants = ['▀','▘','▝','▀','▖','▌','▞','▛','▗','▚','▐','▜','▄','▙','▟','▀'];
function blocks(screen,frame,cw,ch,caps,hud,compact) {
  const {width,height,pitch=width,pixels} = frame;
  const available = screen.rows - (hud && screen.rows>2 ? 1 : 0);
  const fit = Math.min(screen.cols*cw/width,available*ch/height);
  const cols = Math.max(1,Math.round(width*fit/cw));
  const rows = Math.max(1,Math.round(height*fit/ch));
  const left = Math.floor((screen.cols-cols)/2), top = Math.floor((available-rows)/2);
  const classic = caps.encoding==='cp437' || caps.color===16;
  const quad = !classic && !compact && caps.encoding==='utf8' && !caps.cells && width>=2*cols;
  const nx = quad ? 2*cols : cols;
  const samples = new Int32Array(16);
  function sample(x,y,i) {
    const x0=Math.floor(x*width/nx), x1=Math.max(x0+1,Math.floor((x+1)*width/nx));
    const y0=Math.floor(y*height/(2*rows)), y1=Math.max(y0+1,Math.floor((y+1)*height/(2*rows)));
    let r=0,g=0,b=0;
    for(let j=y0;j<y1;j++) for(let k=j*pitch+x0;k<j*pitch+x1;k++){
      const v=pixels[k], a=v>>11, d=(v>>5)&63, e=v&31;
      r+=a*a; g+=d*d; b+=e*e;
    }
    // Approximate linear light with gamma 2 rather than averaging dark sRGB.
    const n=(x1-x0)*(y1-y0);
    samples[i]=r=Math.round(Math.sqrt(r/n)*255/31);
    samples[i+1]=g=Math.round(Math.sqrt(g/n)*255/63);
    samples[i+2]=b=Math.round(Math.sqrt(b/n)*255/31);
    samples[i+3]=2*r+4*g+b;
    return rgb(r,g,b);
  }
  screen.clear();
  screen.hideCursor();
  for(let y=0;y<rows;y++) for(let x=0;x<cols;x++){
    if(!quad){
      const upper=sample(x,2*y,0), lower=sample(x,2*y+1,4);
      if (classic) classicPair(screen,left+x,top+y,upper,lower);
      else screen.set(left+x,top+y,'▀',compact?nearest16(upper):upper,compact?nearest16(lower):lower);
      continue;
    }
    sample(x*2,y*2,0); sample(x*2+1,y*2,4);
    sample(x*2,y*2+1,8); sample(x*2+1,y*2+1,12);
    // Split at mean luminance, retaining horizontal chroma edges on ties.
    const sum=samples[3]+samples[7]+samples[11]+samples[15];
    let mask=0,n=0,r=0,g=0,b=0,u=0,v=0,w=0;
    for(let i=0;i<16;i+=4){
      if(4*samples[i+3]>sum || (4*samples[i+3]===sum && i<8)){
        mask|=1<<(i/4); n++;r+=samples[i];g+=samples[i+1];b+=samples[i+2];
      }else{u+=samples[i];v+=samples[i+1];w+=samples[i+2];}
    }
    const m=4-n;
    screen.set(left+x,top+y,quadrants[mask],rgb(r/n,g/n,b/n),rgb(u/m,v/m,w/m));
  }
  if (available < screen.rows) {
    if (typeof hud === 'function') hud(screen,available);
    else screen.put(0,available,hud.slice(0,screen.cols-1).replace(/[\x00-\x1f\x7f-\x9f]/g,' '),{fg:15,bg:0});
  }
}

// Bind to the actual session. No caller-supplied profile can upgrade its grants.
export function adaptiveDisplay(session,{request='text',maxBitmapBytes=maxBytes,id=731,webRegion=false}={}) {
  const output = presentation.get(session);
  if (!output?.graphics || typeof session.tryBitmap !== 'function') throw TypeError('Expected a terminal session');
  if (typeof webRegion!=='boolean' || !['auto','kitty','sixel','text'].includes(request) || !positive(id) ||
      !Number.isInteger(maxBitmapBytes) || maxBitmapBytes < 1 || maxBitmapBytes > maxBytes)
    throw RangeError('Invalid adaptive display options');
  const web = diagnosticSources.get(session)?.transport.kind === 'web';
  let active, signature, overlay;
  function release() {
    if (output.bitmap===overlay && overlay) overlay.release(session);
    active?.release(session);
    active = signature = undefined;
  }
  function present(frame,description='Image',hud='',compact=false) {
    if (session.closed || session.transferring) return 'skipped';
    // Revoke our own image even under pressure. The normal cell diff can
    // wait behind cleanup on drain. Never queue or encode a blocked bitmap.
    if (output.blocked()) {
      if (!active || output.bitmap?.release !== active.release ||
          graphicsMode(output.graphics(),request) !== 'text') return 'skipped';
      release();
    }
    if (!validFrame(frame)) { release(); return 'skipped'; }
    if (output.plain) {
      output.onSemantics([{role:'status',label:String(description).slice(0,512)}]);
      session.flush();
      return 'plain';
    }
    const caps = output.graphics();
    const measured = positive(caps.cellWidth) && positive(caps.cellHeight);
    const cw = measured ? caps.cellWidth : 8, ch = measured ? caps.cellHeight : 16;
    const mode = graphicsMode(caps,request);
    const key = [mode,cw,ch,caps.sixelColors].join('/');
    if (signature !== key) {
      release();
      if (mode !== 'text') active = surface(caps,mode,id,maxBitmapBytes);
      signature = key;
    }
    if (session.closed || (output.blocked() && active)) return 'skipped';
    if (active?.present(session,frame)) return mode;
    if (session.closed) return 'skipped';
    blocks(session.screen,frame,cw,ch,caps,hud,compact);
    session.flush();
    return 'blocks';
  }

  // The host flushes an independently usable cell frame before each overlay.
  // Never displace another owner or queue an outdated region behind text.
  function presentRegion(frame,area) {
    if (session.closed || session.transferring || output.blocked() || output.bitmap) return 'skipped';
    const {x,y,w,h,fit='contain'} = area ?? {};
    if ((typeof frame!=='function' && !validFrame(frame)) || ![x,y].every(n=>Number.isSafeInteger(n) && n>=0) ||
        !positive(w) || !positive(h) || x+w>session.cols || y+h>session.rows ||
        !['contain','stretch'].includes(fit)) return 'skipped';
    const caps = output.graphics();
    const mode = graphicsMode(caps, request);
    if (mode==='text' || !session.bitmapReady || web && (!webRegion || mode!=='kitty')) return 'text';
    // Sixel terminals may scroll when a strip reaches the final character row.
    if (mode==='sixel' && y+h===session.rows) return 'text';
    const measured = positive(caps.cellWidth) && positive(caps.cellHeight);
    const cw = measured ? caps.cellWidth : 8, ch = measured ? caps.cellHeight : 16;
    const ceiling = Math.min(maxBitmapBytes,output.bitmapBudget());
    if (mode==='sixel' && fit==='stretch' && w*cw*h*ch>maxPixels) return 'text';
    if (typeof frame==='function') {
      const image = frame();
      // The supplier can change or close the session. Recheck grants, writer
      // pressure, region bounds and ownership before accepting its result.
      return validFrame(image) ? presentRegion(image,area) : 'skipped';
    }
    const colors = Math.min(sixelColors(caps),ceiling<=32768 ? 64 : 256);
    const data = encode(mode,id,cw,ch,colors,frame,w,h,true,ceiling,{x,y,fit,web});
    if (!data || !session.tryBitmap(Buffer.from(data,'ascii'))) return 'text';
    overlay = output.bitmap = {mode,release(owner) {
      if (owner!==session || output.bitmap!==this) return;
      overlay = output.bitmap = undefined;
      if (mode==='kitty') {
        session.control(Buffer.from('\x1b_Ga=d,d=I,q=2,i='+id+';'+st,'ascii'));
        return;
      }
      // Sixel has no image ID. Erase this rectangle only, even on a
      // transfer or exit without another flush. Repaint the covered cells
      // (including a possible wide glyph lead) on the next normal diff.
      const {pch,cols} = session.screen;
      let clear='\x1b7\x1b[0m';
      for (let row=y;row<y+h;row++) {
        const i=row*cols+x;
        pch.fill(null,x && pch[i]==='' ? i-1 : i,i+w);
        clear+='\x1b['+(row+1)+';'+(x+1)+'H\x1b['+w+'X';
      }
      session.control(Buffer.from(clear+'\x1b8','ascii'));
    }};
    return mode;
  }
  return {present,presentRegion,release};
}
