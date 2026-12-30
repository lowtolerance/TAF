import {measure} from '../term/measure.js';
import {DEFAULT,isRGB,lerpColor} from '../term/screen.js';
import {checkStyle} from './theme.js';

function color(value) {
  if (typeof value?.then==='function') {
    Promise.resolve(value).catch(()=>{});
    throw TypeError('Expected a synchronous brush');
  }
  checkStyle(value,DEFAULT,0);
  return value;
}

function add(a,b) {
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || !Number.isSafeInteger(a+b))
    throw RangeError('Expected safe integer drawing coordinates');
  return a+b;
}

function dimensions(cols,rows) {
  if (![cols,rows].every(n=>Number.isSafeInteger(n) && n>0) || cols*rows>262144)
    throw RangeError('Expected a drawing surface of at most 262144 cells');
}

export function solid(value) {
  color(value);
  return ()=>value;
}

// Project local coordinates onto the fixed gradient axis so moving a
// clip edge never stretches the gradient.
export function linearGradient(x0,y0,x1,y1,from,to) {
  if (![x0,y0,x1,y1].every(Number.isSafeInteger)) throw RangeError('Expected integer gradient points');
  const dx = x1-x0, dy = y1-y0;
  const length2 = dx*dx+dy*dy;
  if (!length2 || !isRGB(color(from)) || !isRGB(color(to)))
    throw RangeError('Expected two distinct gradient points and RGB colors');
  return (x,y)=>lerpColor(from,to,Math.max(0,Math.min(1,((x-x0)*dx+(y-y0)*dy)/length2)));
}

// Visit only the visible major axis. Evaluate the original slope at each
// position so clipping cannot shift the raster. Round half ties upward in
// either direction. Large offscreen endpoints can overflow an exact product.
function raster(a,b,c,d,low,high,put) {
  if (c<a) return raster(c,d,a,b,low,high,put);
  const first = Math.max(a,low), last = Math.min(c,high-1);
  if (last<first) return;
  const base = Math.min(b,d), rise = Math.abs(d-b), run = c-a;
  // Up to 26 bits on the major axis leaves room for the rounding bias.
  if (run>0x3ffffff) {
    const span = BigInt(c)-BigInt(a), delta = BigInt(Math.max(b,d))-BigInt(base);
    for (let i=first; i<=last; i++) {
      const t = b<d ? BigInt(i)-BigInt(a) : BigInt(c)-BigInt(i);
      put(i,Number(BigInt(base)+(delta*t+span/2n)/span));
    }
  } else {
    for (let i=first; i<=last; i++) {
      const t = b<d ? i-a : c-i;
      put(i,run ? base+Math.floor((rise*t+Math.floor(run/2))/run) : base);
    }
  }
}

function context(width,height,write,frame,dx=0,dy=0,left=0,top=0,right=width,bottom=height) {
  function stamp(x,y,brush) {
    if (x<left || x>=right || y<top || y>=bottom) return;
    const value = typeof brush==='function' ? brush(x-dx,y-dy) : brush;
    write(x,y,color(value),left,right);
  }
  function bounds(x,y,w,h) {
    if (w<0 || h<0) throw RangeError('Expected nonnegative drawing dimensions');
    const x0 = add(dx,x), y0 = add(dy,y);
    return [x0,y0,add(dx,add(x,w)),add(dy,add(y,h))];
  }
  function box(x,y,w,h,brush,fill) {
    const [x0,y0,x1,y1] = bounds(x,y,w,h);
    const start = Math.max(x0,left), end = Math.min(x1,right);
    if (start>=end) return;
    for (let j=Math.max(y0,top); j<Math.min(y1,bottom); j++) {
      if (fill || j===y0 || j===y1-1) {
        for (let i=start; i<end; i++) stamp(i,j,brush);
      } else {
        stamp(x0,j,brush);
        if (w>1) stamp(x1-1,j,brush);
      }
    }
  }
  return Object.freeze({
    width,height,...(frame && {frame}),
    plot(x,y,brush) { stamp(add(dx,x),add(dy,y),brush); },
    line(x0,y0,x1,y1,brush) {
      const a = add(dx,x0), b = add(dy,y0), c = add(dx,x1), d = add(dy,y1);
      if (Math.abs(d-b)>Math.abs(c-a)) raster(b,a,d,c,top,bottom,(y,x)=>stamp(x,y,brush));
      else raster(a,b,c,d,left,right,(x,y)=>stamp(x,y,brush));
    },
    rect(x,y,w,h,brush) { box(x,y,w,h,brush,false); },
    fill(x,y,w,h,brush) { box(x,y,w,h,brush,true); },
    translate(x,y) {
      return context(width,height,write,frame,add(dx,x),add(dy,y),left,top,right,bottom);
    },
    clip(x,y,w,h) {
      const [x0,y0,x1,y1] = bounds(x,y,w,h);
      return context(width,height,write,frame,dx,dy,Math.max(left,x0),Math.max(top,y0),
        Math.min(right,x1),Math.min(bottom,y1));
    },
  });
}

export function drawing(target,{glyph='█',bg=DEFAULT,at=0}={}) {
  const {cols,rows} = target;
  dimensions(cols,rows);
  if (typeof target.set!=='function' || target.ch?.length!==cols*rows)
    throw TypeError('Expected a writable cell grid');
  checkStyle(DEFAULT,bg,at);
  const runs = typeof glyph==='string' && glyph.length<=32 ? measure(glyph,{width:'grapheme',encoding:'utf8'}) : [];
  if (runs.length!==1 || runs[0].cells!==1 || runs[0].display!==glyph)
    throw TypeError('Expected one printable narrow glyph');
  return context(cols,rows,(x,y,fg,left,right)=>{
    if (target.cols!==cols || target.rows!==rows) throw RangeError('Recreate the drawing after resize');
    // A Screen or Canvas write retires a wide pair. Never retire a half
    // outside the caller's clip, even if its other half is visible.
    const i = y*cols+x;
    if ((x===left && target.ch[i]==='') || (x+1===right && right<cols && target.ch[i+1]==='')) return;
    target.set(x,y,glyph,fg,bg,at);
  });
}

const bright = c=>c>=8 && c<=15;

// The frame itself holds both samples. Each update preserves the other half.
export function subcells(cols,rows,background=DEFAULT) {
  dimensions(cols,rows);
  color(background);
  const size = cols*rows;
  const ch = new Array(size).fill(' ');
  const fg = new Int32Array(size).fill(DEFAULT), bg = new Int32Array(size).fill(background);
  const frame = Object.freeze({cols,rows,ch,fg,bg,at:new Uint8Array(size)});
  return context(cols,rows*2,(x,y,value)=>{
    const i = (y>>1)*cols+x;
    const upper = y%2 ? (ch[i]==='▀' || ch[i]==='█' ? fg[i] : bg[i]) : value;
    const lower = y%2 ? value : (ch[i]==='▄' || ch[i]==='█' ? fg[i] : bg[i]);
    if (upper===lower) {
      const blank = upper===background || upper===DEFAULT;
      ch[i] = blank ? ' ' : '█';
      fg[i] = blank ? DEFAULT : upper;
      bg[i] = blank ? upper : background;
    } else {
      // Keep terminal paper in the background. Prefer bright palette ink
      // as the foreground on clients where bold supplies the intensity bit.
      const down = upper===DEFAULT || (lower!==DEFAULT &&
        (bright(upper)!==bright(lower) ? bright(lower) : upper===background));
      ch[i] = down ? '▄' : '▀';
      fg[i] = down ? lower : upper;
      bg[i] = down ? upper : lower;
    }
  },frame);
}
