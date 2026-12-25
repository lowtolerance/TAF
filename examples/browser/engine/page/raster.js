// The drawing half of <canvas>. A page's script only lists what to draw. The
// drawing happens here, in compiled code, so even a slow script engine animates.
// Text is kept apart from the pixels, because a terminal can show real letters.
import {deflateSync,crc32} from 'node:zlib';
import {parseColor} from '../color.js';

const MAX_SIDE = 4096, FULL = 480000, MAX_CANVASES = 64, SUB = 4;
const identity = ()=>[1,0,0,1,0,0];
const times = (m,n)=>[m[0]*n[0]+m[2]*n[1],m[1]*n[0]+m[3]*n[1],m[0]*n[2]+m[2]*n[3],m[1]*n[2]+m[3]*n[3],m[0]*n[4]+m[2]*n[5]+m[4],m[1]*n[4]+m[3]*n[5]+m[5]];
const invert = m=>{ const d = m[0]*m[3]-m[1]*m[2]; return d ? [m[3]/d,-m[1]/d,-m[2]/d,m[0]/d,(m[2]*m[5]-m[3]*m[4])/d,(m[1]*m[4]-m[0]*m[5])/d] : undefined; };
const finite = a=>a.every(Number.isFinite);
const byte = v=>v < 0 ? 0 : v > 255 ? 255 : v;
const known = new Map();
function color(text) {
  let c = known.get(text);
  if (c === undefined) {
    c = parseColor(String(text));
    if (!Array.isArray(c)) c = null;
    if (known.size > 4000) known.clear();
    known.set(text,c);
  }
  return c;
}
const fresh = ()=>({m:identity(),fill:'#000000',stroke:'#000000',width:1,cap:'butt',join:'miter',miter:10,dash:[],dashAt:0,alpha:1,mode:'source-over',font:10,align:'start',base:'alphabetic',smooth:true,clip:undefined});

// Turn path commands into straight pieces, already in canvas pixels.
function flatten(path,m) {
  const out = [];
  let line, x = 0, y = 0, sx = 0, sy = 0, count = 0;
  const at = (px,py)=>[m[0]*px+m[2]*py+m[4],m[1]*px+m[3]*py+m[5]];
  const scale = Math.sqrt(Math.abs(m[0]*m[3]-m[1]*m[2])) || 1;
  const move = (px,py)=>{ line = [at(px,py)]; line.closed = false; out.push(line); x = sx = px; y = sy = py; };
  const to = (px,py)=>{ if (!line) move(px,py); else if (++count < 200000) line.push(at(px,py)); x = px; y = py; };
  const arc = (cx,cy,rx,ry,turn,a,b,back)=>{
    let sweep = b-a;
    const full = Math.PI*2;
    if (!back) { if (sweep >= full) sweep = full; else { sweep %= full; if (sweep < 0) sweep += full; } } else if (-sweep >= full) sweep = -full; else { sweep %= full; if (sweep > 0) sweep -= full; }
    const n = Math.max(2,Math.min(200,Math.ceil(Math.abs(sweep)*Math.sqrt(Math.max(rx,ry)*scale)*1.2)+1)), c = Math.cos(turn), s = Math.sin(turn);
    for (let i = 0; i <= n; i++) { const t = a+sweep*i/n, px = rx*Math.cos(t), py = ry*Math.sin(t); to(cx+px*c-py*s,cy+px*s+py*c); }
  };
  const base = m;
  for (const p of path) {
    const [op,...v] = p;
    // Points keep the transform that was in force when the page added them.
    if (op === 'M') { if (!finite(v)) continue; const px = m[0]*x+m[2]*y+m[4], py = m[1]*x+m[3]*y+m[5]; m = times(base,v); const b = invert(m); if (b) { x = b[0]*px+b[2]*py+b[4]; y = b[1]*px+b[3]*py+b[5]; } continue; }
    if (op === 'z') { if (line) { line.closed = true; const [a,b] = [sx,sy]; line = undefined; x = a; y = b; } continue; }
    if (!finite(v)) continue;
    if (!line && op !== 'm' && op !== 'r' && (op === 'l' || op === 'q' || op === 'c') && out.length) move(sx,sy);
    if (op === 'm') move(v[0],v[1]);
    else if (op === 'l') to(v[0],v[1]);
    else if (op === 'q') { const [ax,ay,bx,by] = v, x0 = x, y0 = y, n = Math.max(2,Math.min(60,Math.ceil(Math.sqrt((Math.hypot(ax-x0,ay-y0)+Math.hypot(bx-ax,by-ay))*scale)))); for (let i = 1; i <= n; i++) { const t = i/n, u = 1-t; to(u*u*x0+2*u*t*ax+t*t*bx,u*u*y0+2*u*t*ay+t*t*by); } }
    else if (op === 'c') { const [ax,ay,bx,by,cx,cy] = v, x0 = x, y0 = y, n = Math.max(2,Math.min(80,Math.ceil(Math.sqrt((Math.hypot(ax-x0,ay-y0)+Math.hypot(bx-ax,by-ay)+Math.hypot(cx-bx,cy-by))*scale)*1.2))); for (let i = 1; i <= n; i++) { const t = i/n, u = 1-t; to(u*u*u*x0+3*u*u*t*ax+3*u*t*t*bx+t*t*t*cx,u*u*u*y0+3*u*u*t*ay+3*u*t*t*by+t*t*t*cy); } }
    else if (op === 'a') arc(v[0],v[1],Math.abs(v[2]),Math.abs(v[3]),v[4],v[5],v[6],v[7]);
    else if (op === 'r') { const [px,py,w,h] = v; move(px,py); to(px+w,py); to(px+w,py+h); to(px,py+h); line.closed = true; line = undefined; x = sx = px; y = sy = py; }
    else if (op === 't') {
      const [ax,ay,bx,by,r] = v;
      if (!line) { move(ax,ay); continue; }
      const d0 = Math.hypot(x-ax,y-ay), d1 = Math.hypot(bx-ax,by-ay);
      if (!d0 || !d1 || !r) { to(ax,ay); continue; }
      const ux = (x-ax)/d0, uy = (y-ay)/d0, vx = (bx-ax)/d1, vy = (by-ay)/d1, cross = ux*vy-uy*vx, half = Math.acos(Math.max(-1,Math.min(1,ux*vx+uy*vy)))/2;
      if (Math.abs(cross) < 1e-9 || !half) { to(ax,ay); continue; }
      const near = r/Math.tan(half), k = r/Math.sin(half), mx = ux+vx, my = uy+vy, ml = Math.hypot(mx,my), cx = ax+mx/ml*k, cy = ay+my/ml*k;
      arc(cx,cy,r,r,0,Math.atan2(ay+uy*near-cy,ax+ux*near-cx),Math.atan2(ay+vy*near-cy,ax+vx*near-cx),cross > 0);
    }
  }
  return out;
}

// Widen lines into shapes. Works in path space so a skewed pen stays skewed.
function outline(lines,s,m) {
  const back = invert(m), out = [];
  if (!back) return out;
  const half = Math.max(s.width,.0001)/2, put = pts=>out.push(pts.map(([x,y])=>[m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]]));
  const disc = (x,y)=>{ const n = Math.max(8,Math.min(40,Math.ceil(half*2))), p = []; for (let i = 0; i < n; i++) p.push([x+half*Math.cos(i*2*Math.PI/n),y+half*Math.sin(i*2*Math.PI/n)]); put(p); };
  for (const line of lines) {
    let pts = [];
    for (const [px,py] of line) { const x = back[0]*px+back[2]*py+back[4], y = back[1]*px+back[3]*py+back[5], last = pts.at(-1); if (!last || Math.hypot(x-last[0],y-last[1]) > 1e-6) pts.push([x,y]); }
    let closed = line.closed;
    if (closed && pts.length > 1) { const a = pts[0], b = pts.at(-1); if (Math.hypot(a[0]-b[0],a[1]-b[1]) > 1e-6) pts.push([...a]); }
    if (pts.length < 2) { if (pts.length && s.cap !== 'butt') { if (s.cap === 'round') disc(...pts[0]); else { const [x,y] = pts[0]; put([[x-half,y-half],[x+half,y-half],[x+half,y+half],[x-half,y+half]]); } } continue; }
    let runs = [pts];
    const total = s.dash.reduce((a,b)=>a+b,0);
    if (total > 0) {
      runs = [];
      let at = ((s.dashAt%total)+total)%total, i = 0;
      while (at >= s.dash[i]) { at -= s.dash[i]; i = (i+1)%s.dash.length; }
      let left = s.dash[i]-at, on = i%2 === 0, run = on ? [pts[0]] : undefined;
      for (let k = 1; k < pts.length && runs.length < 20000; k++) {
        let [x0,y0] = pts[k-1];
        const [x1,y1] = pts[k];
        let d = Math.hypot(x1-x0,y1-y0);
        while (d > left && runs.length < 20000) { const t = left/d; x0 += (x1-x0)*t; y0 += (y1-y0)*t; d -= left; if (on) { run.push([x0,y0]); runs.push(run); run = undefined; } else run = [[x0,y0]]; on = !on; i = (i+1)%s.dash.length; left = Math.max(s.dash[i],1e-4); }
        left -= d;
        if (on) run.push([x1,y1]);
      }
      if (run?.length > 1) runs.push(run);
      closed = false;
    }
    for (const p of runs) {
      for (let k = 1; k < p.length; k++) {
        let [x0,y0] = p[k-1], [x1,y1] = p[k];
        const d = Math.hypot(x1-x0,y1-y0) || 1, dx = (x1-x0)/d*half, dy = (y1-y0)/d*half;
        if (s.cap === 'square' && !closed) { if (k === 1) { x0 -= dx; y0 -= dy; } if (k === p.length-1) { x1 += dx; y1 += dy; } }
        put([[x0-dy,y0+dx],[x1-dy,y1+dx],[x1+dy,y1-dx],[x0+dy,y0-dx]]);
        const next = p[k+1] ?? (closed && k === p.length-1 ? p[1] : undefined);
        if (next && half > .6) {
          const [ax,ay] = p[k], e = Math.hypot(next[0]-ax,next[1]-ay) || 1, ex = (next[0]-ax)/e*half, ey = (next[1]-ay)/e*half, cross = dx*ey-dy*ex;
          if (s.join === 'round') disc(ax,ay);
          else if (Math.abs(cross) > 1e-9) {
            const side = cross > 0 ? 1 : -1, a = [ax+dy*side,ay-dx*side], b = [ax+ey*side,ay-ex*side];
            const mx = a[0]+b[0]-2*ax, my = a[1]+b[1]-2*ay, ml = mx*mx+my*my, reach = ml ? 2*half*half/ml : Infinity;
            put(s.join === 'miter' && reach*Math.sqrt(ml) <= s.miter*half ? [[ax,ay],a,[ax+mx*reach,ay+my*reach],b] : [[ax,ay],a,b]);
          }
        }
      }
      if (s.cap === 'round' && !closed) { disc(...p[0]); disc(...p.at(-1)); }
    }
  }
  // One direction for every piece, so overlaps add up instead of cancelling.
  for (const p of out) { let area = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i+1)%p.length]; area += a[0]*b[1]-b[0]*a[1]; } if (area < 0) p.reverse(); }
  return out;
}

// How much of each pixel a shape covers, row by row.
function cover(shapes,w,h,even,row) {
  const edges = [];
  let top = h, bottom = 0;
  for (const s of shapes) for (let i = 0; i < s.length; i++) {
    let [x0,y0] = s[i], [x1,y1] = s[(i+1)%s.length], dir = 1;
    if (y0 === y1 || !finite([x0,y0,x1,y1])) continue;
    if (y0 > y1) { [x0,y0,x1,y1] = [x1,y1,x0,y0]; dir = -1; }
    if (y1 <= 0 || y0 >= h) continue;
    edges.push({y0,y1,x:x0,k:(x1-x0)/(y1-y0),dir});
    top = Math.min(top,Math.floor(Math.max(0,y0))); bottom = Math.max(bottom,Math.ceil(Math.min(h,y1)));
  }
  if (!edges.length) return;
  edges.sort((a,b)=>a.y0-b.y0);
  const acc = new Float32Array(w+2);
  let next = 0, live = [];
  for (let y = top; y < bottom; y++) {
    let lo = w, hi = 0;
    while (next < edges.length && edges[next].y0 < y+1) live.push(edges[next++]);
    live = live.filter(e=>e.y1 > y);
    for (let j = 0; j < SUB; j++) {
      const sy = y+(j+.5)/SUB, hits = [];
      for (const e of live) if (sy >= e.y0 && sy < e.y1) hits.push([e.x+(sy-e.y0)*e.k,e.dir]);
      if (hits.length < 2) continue;
      hits.sort((a,b)=>a[0]-b[0]);
      let wind = 0;
      for (let i = 0; i < hits.length-1; i++) {
        wind += even ? 1 : hits[i][1];
        if (even ? !(wind&1) : !wind) continue;
        const a = Math.max(0,Math.min(w,hits[i][0])), b = Math.max(0,Math.min(w,hits[i+1][0]));
        if (b <= a) continue;
        const ia = Math.floor(a), ib = Math.floor(b);
        lo = Math.min(lo,ia); hi = Math.max(hi,Math.min(w,ib+1));
        // Difference array: whole pixels by range, the two ends by fraction.
        if (ia === ib) { acc[ia] += b-a; acc[ia+1] -= b-a; }
        else { acc[ia] += ia+1-a; acc[ia+1] += 1-(ia+1-a); acc[ib] -= 1-(b-ib); acc[ib+1] -= b-ib; }
      }
    }
    if (hi > lo) {
      let sum = 0;
      for (let x = lo; x < hi; x++) { sum += acc[x]; acc[x] = Math.min(1,sum/SUB); }
      row(y,lo,hi,acc);
    }
    acc.fill(0,Math.max(0,lo),Math.min(w+2,hi+2));
  }
}

const MODES = {
  multiply:(s,d)=>s*d/255,screen:(s,d)=>s+d-s*d/255,overlay:(s,d)=>d < 128 ? 2*s*d/255 : 255-2*(255-s)*(255-d)/255,darken:Math.min,lighten:Math.max,difference:(s,d)=>Math.abs(s-d),exclusion:(s,d)=>s+d-2*s*d/255,
  'color-dodge':(s,d)=>!d ? 0 : s >= 255 ? 255 : Math.min(255,d*255/(255-s)),'color-burn':(s,d)=>d >= 255 ? 255 : !s ? 0 : 255-Math.min(255,(255-d)*255/s),'hard-light':(s,d)=>s < 128 ? 2*s*d/255 : 255-2*(255-s)*(255-d)/255,'soft-light':(s,d)=>{ const a = s/255, b = d/255; return 255*((1-2*a)*b*b+2*a*b); },
};
// How much of the source and of what is there already survives.
const KEEP = {'source-over':(s,d)=>[1,1-s],'destination-over':(s,d)=>[1-d,1],'source-in':(s,d)=>[d,0],'destination-in':(s)=>[0,s],'source-out':(s,d)=>[1-d,0],'destination-out':(s)=>[0,1-s],'source-atop':(s,d)=>[d,1-s],'destination-atop':(s,d)=>[1-d,s],xor:(s,d)=>[1-d,1-s],copy:()=>[1,0],lighter:()=>[1,1]};

class Surface {
  constructor(w,h) { this.resize(w,h); }
  resize(w,h) {
    this.w = Math.max(1,Math.min(MAX_SIDE,w|0)); this.h = Math.max(1,Math.min(MAX_SIDE,h|0));
    // A terminal shows a few hundred pixels. Large canvases draw at a smaller size
    // until the page wants exact pixels back.
    this.scaleTo(Math.min(1,Math.sqrt(FULL/(this.w*this.h))));
    this.words = [];
    this.tainted = false;
    this.state = fresh();
    this.stack = [];
  }
  scaleTo(k) {
    const old = this.data && {data:this.data,cols:this.cols,rows:this.rows};
    this.k = k;
    this.cols = Math.max(1,Math.round(this.w*k)); this.rows = Math.max(1,Math.round(this.h*k));
    this.data = new Uint8ClampedArray(this.cols*this.rows*4);
    this.dirty = true;
    return old;
  }
  exact() {
    if (this.k === 1 || this.w*this.h > 4e6) return;
    const old = this.scaleTo(1);
    for (let y = 0, o = 0; y < this.rows; y++) for (let x = 0; x < this.cols; x++, o += 4) { const i = ((y*old.rows/this.rows|0)*old.cols+(x*old.cols/this.cols|0))*4; for (let c = 0; c < 4; c++) this.data[o+c] = old.data[i+c]; }
  }
  matrix() { const {m} = this.state, k = this.k; return k === 1 ? m : times([k,0,0,k,0,0],m); }
}

export function createRaster({image}) {
  const surfaces = new Map(), paints = new Map();
  const surface = id=>surfaces.get(id);

  // A color, gradient or pattern becomes a function of position.
  function painter(value,s,c) {
    if (typeof value === 'string') { const v = color(value) ?? [0,0,0,1]; return {solid:v}; }
    const p = paints.get(value);
    if (!p) return {solid:[0,0,0,0]};
    const back = invert(c.matrix());
    if (!back) return {solid:[0,0,0,0]};
    if (p.kind === 'pattern') {
      const src = source(p.from);
      if (!src) return {solid:[0,0,0,0]};
      if (src.clean === false) c.tainted = true;
      const inner = p.m ? invert(p.m) : undefined;
      return {at(x,y,out) {
        let px = back[0]*x+back[2]*y+back[4], py = back[1]*x+back[3]*y+back[5];
        if (inner) [px,py] = [inner[0]*px+inner[2]*py+inner[4],inner[1]*px+inner[3]*py+inner[5]];
        const u = px/src.width, v = py/src.height;
        if ((p.repeat === 'no-repeat' && (u < 0 || u >= 1 || v < 0 || v >= 1)) || (p.repeat === 'repeat-x' && (v < 0 || v >= 1)) || (p.repeat === 'repeat-y' && (u < 0 || u >= 1))) { out[3] = 0; return; }
        const i = (Math.min(src.rows-1,(v-Math.floor(v))*src.rows|0)*src.cols+Math.min(src.cols-1,(u-Math.floor(u))*src.cols|0))*4;
        out[0] = src.data[i]; out[1] = src.data[i+1]; out[2] = src.data[i+2]; out[3] = src.data[i+3]/255;
      }};
    }
    if (!p.ramp) {
      const stops = p.stops.map(([o,v])=>[o,color(v) ?? [0,0,0,0]]).sort((a,b)=>a[0]-b[0]);
      if (!stops.length) return {solid:[0,0,0,0]};
      p.ramp = new Float32Array(1025*4);
      for (let i = 0; i <= 1024; i++) {
        const t = i/1024;
        let n = stops.findIndex(v=>v[0] > t);
        if (n < 0) n = stops.length;
        const a = stops[Math.max(0,n-1)], b = stops[Math.min(stops.length-1,n)], f = b[0] > a[0] ? Math.max(0,Math.min(1,(t-a[0])/(b[0]-a[0]))) : 0;
        for (let k = 0; k < 4; k++) p.ramp[i*4+k] = a[1][k]+(b[1][k]-a[1][k])*f;
      }
    }
    const [x0,y0,a,b,d,e] = p.v, ramp = p.ramp;
    const pick = (t,out)=>{ if (!(t >= 0)) t = 0; else if (t > 1) t = 1; const i = (t*1024|0)*4; out[0] = ramp[i]; out[1] = ramp[i+1]; out[2] = ramp[i+2]; out[3] = ramp[i+3]; };
    if (p.kind === 'linear') { const dx = a-x0, dy = b-y0, l = dx*dx+dy*dy; return {at(x,y,out) { const px = back[0]*x+back[2]*y+back[4], py = back[1]*x+back[3]*y+back[5]; if (l) pick(((px-x0)*dx+(py-y0)*dy)/l,out); else out[3] = 0; }}; }
    if (p.kind === 'conic') return {at(x,y,out) { const px = back[0]*x+back[2]*y+back[4], py = back[1]*x+back[3]*y+back[5]; let t = (Math.atan2(py-y0,px-x0)-a)/(2*Math.PI); t -= Math.floor(t); pick(t,out); }};
    // radial: x0 y0 r0 x1 y1 r1
    const r0 = a, cx = b-x0, cy = d-y0, dr = e-r0, A = cx*cx+cy*cy-dr*dr;
    return {at(x,y,out) {
      const px = back[0]*x+back[2]*y+back[4]-x0, py = back[1]*x+back[3]*y+back[5]-y0, B = px*cx+py*cy+r0*dr, C = px*px+py*py-r0*r0;
      let t;
      if (Math.abs(A) < 1e-9) t = B ? C/(2*B) : NaN;
      else { const q = B*B-A*C; if (q < 0) { out[3] = 0; return; } const r = Math.sqrt(q); t = Math.max((B+r)/A,(B-r)/A); if (r0+t*dr < 0) t = Math.min((B+r)/A,(B-r)/A); }
      if (Number.isNaN(t) || r0+t*dr < 0) { out[3] = 0; return; }
      pick(t,out);
    }};
  }

  function mix(c,o,r,g,b,a) {
    const d = c.data, mode = c.state.mode;
    if (a <= 0 && (mode === 'source-over' || !(mode in KEEP) || mode === 'lighter')) return;
    if (mode === 'source-over' && a >= .999) { d[o] = r; d[o+1] = g; d[o+2] = b; d[o+3] = 255; return; }
    const da = d[o+3]/255, blend = MODES[mode];
    if (blend) { r = (1-da)*r+da*blend(r,d[o]); g = (1-da)*g+da*blend(g,d[o+1]); b = (1-da)*b+da*blend(b,d[o+2]); }
    const [fs,fd] = (KEEP[mode] ?? KEEP['source-over'])(a,da), sa = a*fs, ka = da*fd, all = Math.min(1,sa+ka);
    if (all <= 0) { d[o] = d[o+1] = d[o+2] = d[o+3] = 0; return; }
    d[o] = byte((r*sa+d[o]*ka)/all); d[o+1] = byte((g*sa+d[o+1]*ka)/all); d[o+2] = byte((b*sa+d[o+2]*ka)/all); d[o+3] = all*255;
  }
  function paint(c,shapes,value,even) {
    const s = c.state, p = painter(value,s,c), v = p.solid ?? [0,0,0,0], {cols,rows} = c;
    c.dirty = true;
    const whole = ['source-in','source-out','destination-in','destination-atop','copy'].includes(s.mode), seen = whole ? new Float32Array(cols*rows) : undefined;
    const put = (y,lo,hi,acc)=>{
      for (let x = lo; x < hi; x++) {
        let a = acc[x];
        if (a <= .003) continue;
        const i = y*cols+x;
        if (s.clip) a *= s.clip[i];
        if (whole) seen[i] = a;
        if (!p.solid) p.at(x+.5,y+.5,v);
        mix(c,i*4,v[0],v[1],v[2],v[3]*a*s.alpha);
      }
    };
    cover(shapes,cols,rows,even,put);
    // These modes also change what the shape does not touch.
    if (whole) for (let i = 0; i < seen.length; i++) if (seen[i] <= .003 && (!s.clip || s.clip[i] > 0)) mix(c,i*4,0,0,0,0);
  }
  const box = (x,y,w,h)=>[['r',x,y,w,h]];
  const bounds = shapes=>{ let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const s of shapes) for (const [x,y] of s) { a = Math.min(a,x); b = Math.min(b,y); c = Math.max(c,x); d = Math.max(d,y); } return [a,b,c,d]; };
  // Words go when something solid is drawn over them.
  function wipe(c,[a,b,x,y]) { if (c.words.length) { const k = c.k; c.words = c.words.filter(w=>!(w.x*k >= a-1 && w.x*k <= x+1 && w.y*k >= b-1 && w.y*k <= y+1)); } }
  const opaque = (value,s)=>typeof value === 'string' ? (color(value)?.[3] ?? 0)*s.alpha > .6 : s.alpha > .6;

  function source(from) {
    if (from?.canvas !== undefined) { const c = surface(from.canvas); return c && {data:c.data,cols:c.cols,rows:c.rows,width:c.w,height:c.h,words:c.words,clean:!c.tainted}; }
    return image(from?.url);
  }
  function drawImage(c,from,v) {
    const src = source(from);
    if (!src || !finite(v)) return;
    let sx = 0, sy = 0, sw = src.width, sh = src.height, dx, dy, dw, dh;
    if (v.length === 2) [dx,dy,dw,dh] = [v[0],v[1],sw,sh]; else if (v.length === 4) [dx,dy,dw,dh] = v; else [sx,sy,sw,sh,dx,dy,dw,dh] = v;
    if (sw < 0) { sx += sw; sw = -sw; } if (sh < 0) { sy += sh; sh = -sh; }
    if (!sw || !sh || !dw || !dh) return;
    const m = c.matrix(), back = invert(m), s = c.state, {cols} = c;
    if (!back) return;
    const shapes = flatten(box(dx,dy,dw,dh),m), kx = src.cols/src.width, ky = src.rows/src.height;
    // Drawing a canvas onto itself reads from a copy.
    const data = src.data === c.data ? src.data.slice() : src.data;
    c.dirty = true;
    if (src.clean === false) c.tainted = true;
    if (s.alpha > .6 && s.mode === 'source-over') wipe(c,bounds(shapes));
    const stepX = Math.hypot(back[0]/dw*sw*kx,back[1]/dh*sh*ky), stepY = Math.hypot(back[2]/dw*sw*kx,back[3]/dh*sh*ky), n = s.smooth ? Math.max(1,Math.min(4,Math.round(Math.max(stepX,stepY)))) : 1;
    cover(shapes,c.cols,c.rows,false,(y,lo,hi,acc)=>{
      for (let x = lo; x < hi; x++) {
        let a = acc[x];
        if (a <= .003) continue;
        const i = y*cols+x;
        if (s.clip) a *= s.clip[i];
        let r = 0, g = 0, b = 0, t = 0;
        for (let q = 0; q < n; q++) for (let p = 0; p < n; p++) {
          const X = x+(p+.5)/n, Y = y+(q+.5)/n, px = back[0]*X+back[2]*Y+back[4], py = back[1]*X+back[3]*Y+back[5];
          const u = Math.floor((sx+(px-dx)/dw*sw)*kx), w = Math.floor((sy+(py-dy)/dh*sh)*ky);
          if (u < 0 || w < 0 || u >= src.cols || w >= src.rows) continue;
          const o = (w*src.cols+u)*4, k = data[o+3];
          r += data[o]*k; g += data[o+1]*k; b += data[o+2]*k; t += k;
        }
        if (t) mix(c,i*4,r/t,g/t,b/t,t/(n*n*255)*a*s.alpha);
      }
    });
    // Text drawn on an off-screen canvas arrives with it.
    if (src.words?.length && finite([dx,dy])) for (const w of src.words) if (c.words.length < 3000 && w.x >= sx && w.x <= sx+sw && w.y >= sy && w.y <= sy+sh) { const x = dx+(w.x-sx)/sw*dw, y = dy+(w.y-sy)/sh*dh, q = s.m; c.words.push({...w,x:q[0]*x+q[2]*y+q[4],y:q[1]*x+q[3]*y+q[5],size:w.size*dh/sh}); }
  }
  function words(c,text,x,y,value) {
    const s = c.state, m = s.m, size = s.font*Math.hypot(m[2],m[3]);
    const paintIt = typeof value === 'string' ? color(value) : (()=>{ const v = [0,0,0,0]; const p = painter(value,s,c); if (p.solid) return p.solid; p.at((m[0]*x+m[2]*y+m[4])*c.k,(m[1]*x+m[3]*y+m[5])*c.k,v); return [...v]; })();
    if (!paintIt || paintIt[3]*s.alpha < .1 || !finite([x,y]) || !/\S/.test(text)) return;
    // The middle of the letters decides the row.
    const lift = {top:.5,hanging:.4,middle:0,alphabetic:-.35,ideographic:-.4,bottom:-.5}[s.base] ?? -.35, py = y+lift*s.font;
    c.words.push({text:String(text).slice(0,300),x:m[0]*x+m[2]*py+m[4],y:m[1]*x+m[3]*py+m[5],size,align:{end:'right',right:'right',center:'center'}[s.align] ?? 'left',color:paintIt.slice(0,3).map(Math.round)});
    if (c.words.length > 3000) c.words.shift();
    c.dirty = true;
  }

  const ops = {
    size(c,w,h) { c.resize(w,h); },
    set(c,k,v) { if (Object.hasOwn(c.state,k) && k !== 'm' && k !== 'clip') c.state[k] = v; },
    m(c,...m) { if (finite(m) && m.length === 6) c.state.m = m; },
    save(c) { if (c.stack.length < 512) c.stack.push({...c.state}); },
    restore(c) { const s = c.stack.pop(); if (s) c.state = s; },
    fill(c,path,even) { const shapes = flatten(path,[c.k,0,0,c.k,0,0]); paint(c,shapes,c.state.fill,even); if (path.length <= 6 && opaque(c.state.fill,c.state)) wipe(c,bounds(shapes)); },
    stroke(c,path) { const m = c.matrix(); paint(c,outline(flatten(path,[c.k,0,0,c.k,0,0]),c.state,m),c.state.stroke,false); },
    rect(c,x,y,w,h) {
      if (!finite([x,y,w,h])) return;
      const s = c.state, m = c.matrix(), v = typeof s.fill === 'string' ? color(s.fill) : undefined, shapes = flatten(box(x,y,w,h),m), b = bounds(shapes);
      if (opaque(s.fill,s)) wipe(c,b);
      const x0 = Math.round(b[0]), y0 = Math.round(b[1]), x1 = Math.round(b[2]), y1 = Math.round(b[3]);
      // Straight, solid and on whole pixels is most of what games draw.
      if (v && v[3]*s.alpha >= .999 && s.mode === 'source-over' && !s.clip && !m[1] && !m[2] && Math.abs(b[0]-x0)+Math.abs(b[1]-y0)+Math.abs(b[2]-x1)+Math.abs(b[3]-y1) < .01) {
        c.dirty = true;
        const word = new Uint32Array(c.data.buffer), px = new Uint32Array(Uint8Array.from([v[0],v[1],v[2],255]).buffer)[0], l = Math.max(0,x0), r = Math.min(c.cols,x1);
        if (r > l) for (let j = Math.max(0,y0); j < Math.min(c.rows,y1); j++) word.fill(px,j*c.cols+l,j*c.cols+r);
        return;
      }
      paint(c,shapes,s.fill,false);
    },
    clear(c,x,y,w,h) {
      const shapes = flatten(box(x,y,w,h),c.matrix()), s = c.state;
      if (!shapes.length) return;
      wipe(c,bounds(shapes));
      c.dirty = true;
      cover(shapes,c.cols,c.rows,false,(j,lo,hi,acc)=>{ for (let i = lo; i < hi; i++) { const o = (j*c.cols+i)*4, a = acc[i]*(s.clip ? s.clip[j*c.cols+i] : 1); if (a > .99) c.data[o] = c.data[o+1] = c.data[o+2] = c.data[o+3] = 0; else c.data[o+3] *= 1-a; } });
    },
    clip(c,path,even) { const next = new Float32Array(c.cols*c.rows), old = c.state.clip; cover(flatten(path,[c.k,0,0,c.k,0,0]),c.cols,c.rows,even,(y,lo,hi,acc)=>{ for (let x = lo; x < hi; x++) next[y*c.cols+x] = acc[x]*(old ? old[y*c.cols+x] : 1); }); c.state.clip = next; },
    image(c,from,v) { drawImage(c,from,v); },
    text(c,text,x,y,stroke) { words(c,text,x,y,stroke ? c.state.stroke : c.state.fill); },
  };
  function paintOp(id,p) { if (paints.size > 3000) paints.delete(paints.keys().next().value); paints.set(id,p); }

  return {
    /** Carry out a list of [canvas, operation, ...values]. */
    run(list) {
      for (const [id,op,...v] of list) {
        if (op === 'paint') { paintOp(id,{kind:v[0],v:v[1],stops:v[2],from:v[1],repeat:v[2],m:v[3]}); continue; }
        if (op === 'drop') { surfaces.delete(id); continue; }
        let c = surfaces.get(id);
        if (!c) {
          if (surfaces.size >= MAX_CANVASES) surfaces.delete(surfaces.keys().next().value);
          surfaces.set(id,c = new Surface(300,150));
        }
        if (Object.hasOwn(ops,op)) ops[op](c,...v);
      }
    },
    /** Fill `into` with exact pixels from a canvas. */
    read(id,x,y,w,h,into) {
      const c = surface(id);
      if (!c) return true;
      // Another site's picture was drawn here, so its pixels stay private.
      if (c.tainted) return false;
      c.exact();
      const k = c.k;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const X = (x+i)*k|0, Y = (y+j)*k|0, o = (j*w+i)*4; if (x+i < 0 || y+j < 0 || X >= c.cols || Y >= c.rows) continue; const q = (Y*c.cols+X)*4; into[o] = c.data[q]; into[o+1] = c.data[q+1]; into[o+2] = c.data[q+2]; into[o+3] = c.data[q+3]; }
      return true;
    },
    write(id,x,y,w,h,from,[dx = 0,dy = 0,dw = w,dh = h] = []) {
      const c = surface(id);
      if (!c || from.length < w*h*4) return;
      c.exact();
      c.dirty = true;
      wipe(c,[(x+dx)*c.k,(y+dy)*c.k,(x+dx+dw)*c.k,(y+dy+dh)*c.k]);
      if (c.k === 1 && !x && !y && !dx && !dy && w === c.cols && h === c.rows && dw === w && dh === h) { c.data.set(from.subarray(0,w*h*4)); return; }
      for (let Y = Math.max(0,Math.floor((y+dy)*c.k)); Y < Math.min(c.rows,(y+dy+dh)*c.k); Y++) for (let X = Math.max(0,Math.floor((x+dx)*c.k)); X < Math.min(c.cols,(x+dx+dw)*c.k); X++) { const i = Math.floor(X/c.k)-x, j = Math.floor(Y/c.k)-y; if (i < 0 || j < 0 || i >= w || j >= h) continue; const o = (j*w+i)*4, q = (Y*c.cols+X)*4; for (let n = 0; n < 4; n++) c.data[q+n] = from[o+n]; }
    },
    png(id) {
      const c = surface(id);
      if (!c || c.tainted) return c ? null : '';
      const raw = Buffer.alloc(c.rows*(c.cols*4+1)), head = Buffer.alloc(13);
      for (let y = 0; y < c.rows; y++) raw.set(c.data.subarray(y*c.cols*4,(y+1)*c.cols*4),y*(c.cols*4+1)+1);
      const chunk = (type,data)=>{ const b = Buffer.alloc(12+data.length); b.writeUInt32BE(data.length); b.write(type,4,'latin1'); b.set(data,8); b.writeUInt32BE(crc32(b.subarray(4,8+data.length)),8+data.length); return b; };
      head.writeUInt32BE(c.cols); head.writeUInt32BE(c.rows,4); head[8] = 8; head[9] = 6;
      return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',head),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
    },
    /** Canvases that changed, small enough for a terminal. shown says which are on the page. */
    frames(shown,want = 360) {
      const out = [];
      for (const [id,c] of surfaces) {
        if (!c.dirty || !shown(id)) continue;
        c.dirty = false;
        const n = Math.max(1,Math.ceil(Math.max(c.cols/want,c.rows/(want*.8)))), cols = Math.ceil(c.cols/n), rows = Math.ceil(c.rows/n);
        let data = new Uint8Array(cols*rows*4);
        if (n === 1) data.set(c.data);
        else for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
          let r = 0, g = 0, b = 0, a = 0, k = 0;
          for (let j = y*n; j < Math.min(c.rows,(y+1)*n); j++) for (let i = x*n; i < Math.min(c.cols,(x+1)*n); i++) { const o = (j*c.cols+i)*4, v = c.data[o+3]; r += c.data[o]*v; g += c.data[o+1]*v; b += c.data[o+2]*v; a += v; k++; }
          if (a) { const o = (y*cols+x)*4; data[o] = r/a; data[o+1] = g/a; data[o+2] = b/a; data[o+3] = a/k; }
        }
        out.push({id,width:c.w,height:c.h,cols,rows,words:c.words.slice(-1500),bytes:data});
      }
      return out;
    },
  };
}
