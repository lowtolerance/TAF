// Optional text-only drawing. The host still owns the Screen, diff and clock.
import {createSurface} from '../ui/composite.js';
import {checkStyle} from '../ui/theme.js';
import {composeTransition} from '../ui/transition.js';
import {noise,checkSeed} from '../ui/transition-kind.js';
import {presentationTier} from '../ui/progressive.js';
import {PALETTE16} from './caps.js';
import {measure} from './measure.js';
import {indexedRGB} from './palette.js';
import {lerpColor} from './screen.js';
import {lettering} from './lettering.js';

const dots = [1,8,2,16,4,32,64,128];
const quadrants = ' ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█';
const bayer = [0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
const palette = Array.from({length:256},(_,i)=>indexedRGB(i,PALETTE16));
const clamp = n=>Math.max(0,Math.min(1,n));
const smooth = t=>t*t*(3-2*t);
const lerp = (a,b,t)=>a+(b-a)*t;

// Continuous value noise. Hash lattice points rather than stepping a random
// stream so a clipped or skipped frame cannot change the next one.
export function texture(x,y,seed=0) {
  checkSeed(seed);
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw RangeError('Expected finite texture coordinates');
  const i=Math.floor(x),j=Math.floor(y),u=smooth(x-i),v=smooth(y-j);
  function row(n) {
    const p=Math.imul(n,0x9e3779b1)+i;
    return lerp(noise(p,seed),noise(p+1,seed),u);
  }
  return lerp(row(j),row(j+1),v);
}

// Red-mean weighted distance. Preserve authored indices, including VGA
// brights used as ink. Classic terminals need a dark paper color.
function fit(color,limit) {
  checkStyle(color,-1,0);
  if (color<limit || limit===Infinity) return color;
  const c=indexedRGB(color,PALETTE16);
  const r=c>>16&255,g=c>>8&255,b=c&255;
  let cost=Infinity,best=0;
  for (let i=0;i<limit;i++) {
    const p=palette[i],pr=p>>16&255,m=(r+pr)/512;
    const d=(2+m)*(r-pr)**2+4*(g-(p>>8&255))**2+(3-m)*(b-(p&255))**2;
    if (d<cost) { best=i; cost=d; }
  }
  return best;
}

function inkRamp(ink,limit) {
  if (!Array.isArray(ink)) {
    const c=fit(ink,limit);
    return ()=>c;
  }
  if (ink.length<2 || ink.length>32) throw RangeError('Expected 2 to 32 ink stops');
  const colors=ink.map(c=>{
    checkStyle(c,-1,0);
    if (c===-1) throw RangeError('A color ramp requires concrete colors');
    return indexedRGB(c,PALETTE16);
  });
  // At most 256 palette searches per field, independent of its area.
  const cache=[];
  return value=>{
    const slot=Math.round(value*255);
    if (cache[slot]!==undefined) return cache[slot];
    const p=slot*(colors.length-1)/255,i=Math.min(Math.floor(p),colors.length-2);
    return cache[slot]=fit(lerpColor(colors[i],colors[i+1],p-i),limit);
  };
}

function bounds(cols,rows,{x=0,y=0,w=cols,h=rows}={}) {
  if (w<0 || h<0 || ![x,y,w,h,x+w,y+h].every(Number.isSafeInteger))
    throw RangeError('Expected a finite cell rectangle');
  return [Math.max(x,0),Math.max(y,0),Math.min(cols,x+w),Math.min(rows,y+h)];
}

function velocity(dx,dy) {
  if (![dx,dy].every(n=>Number.isFinite(n) && Math.abs(n)<=4096))
    throw RangeError('Expected velocity up to 4096 cells per second');
}

export function textArt(cols,rows,caps={},options={}) {
  const {mode='full',atMs=0}=options;
  if (!['full','reduced','off'].includes(mode) || !Number.isFinite(atMs) || atMs<0 || atMs>Number.MAX_SAFE_INTEGER)
    throw RangeError('Invalid motion mode or time');
  const frame=createSurface(cols,rows);
  const plain=!!caps.plain || caps.color===0;
  const motion=plain ? 'off' : caps.reducedMotion ? 'reduced' : mode;
  const time=motion==='full' ? atMs : 0;
  const encoding=caps.encoding==='utf8' ? 'utf8' : 'cp437';
  const tier=presentationTier(caps);
  const limit=tier==='ansi16' ? 16 : tier==='indexed256' ? 256 : Infinity;
  const type=lettering(frame,{encoding,plain});
  function checkSize() {
    if (frame.cols!==cols || frame.rows!==rows) throw RangeError('Recreate text art after resize');
  }
  const art={
    frame,type,atMs:time,
    layer(sample,{
      mask='shade',ink=7,paper=0,dither='none',dx=0,dy=0,lights=[],clip,
    }={}) {
      checkSize();
      if (plain) return art;
      if (typeof sample!=='function' || !['shade','half','quadrants','braille'].includes(mask) ||
          !['none','spatial','temporal'].includes(dither)) throw TypeError('Invalid text layer');
      velocity(dx,dy);
      if (!Array.isArray(lights) || lights.length>16) throw RangeError('Expected up to 16 lights');
      for (const {x,y,radius,strength=1} of lights)
        if (![x,y,radius,strength].every(Number.isFinite) || radius<=0 || Math.abs(strength)>1)
          throw RangeError('Invalid light position, radius or strength');
      const [left,top,right,bottom]=bounds(cols,rows,clip);
      if (encoding==='cp437' && mask!=='shade') mask='half';
      const nx=mask==='shade' || mask==='half' ? 1 : 2;
      const ny=mask==='shade' ? 1 : mask==='braille' ? 4 : 2;
      const color=inkRamp(ink,limit),bg=fit(paper,encoding==='cp437' || caps.boldBright ? 8 : limit);
      const phase=dither==='temporal' ? Math.floor(time/125)*5 : 0;
      for (let y=top;y<bottom;y++) for (let x=left;x<right;x++) {
        const index=y*cols+x;
        if ((x===left && frame.ch[index]==='') ||
            (x+1===right && right<cols && frame.ch[index+1]==='')) continue;
        let bits=0,total=0,hits=0;
        for (let j=0;j<ny;j++) for (let i=0;i<nx;i++) {
          const sx=x+(i+.5)/nx,sy=y+(j+.5)/ny;
          let t=sample(sx-dx*time/1000,sy-dy*time/1000,time);
          if (t===null) continue;
          if (!Number.isFinite(t)) {
            if (typeof t?.then==='function') Promise.resolve(t).catch(()=>{});
            throw TypeError('Expected a synchronous density or null');
          }
          for (const {x:cx,y:cy,radius,strength=1} of lights)
            t+=strength*smooth(Math.max(0,1-Math.hypot(sx-cx,2*(sy-cy))/radius));
          t=clamp(t);
          total+=t;
          hits++;
          const rank=bayer[((y*ny+j)&3)*4+((x*nx+i)&3)];
          const threshold=dither==='none' ? .5 : (((rank+phase)&15)+.5)/16;
          const k=j*nx+i;
          if (mask==='shade') bits=Math.floor(t*4+1-threshold);
          else if (t>=threshold) bits|=mask==='braille' ? dots[k] : 1<<k;
        }
        if (!hits) continue;
        const glyph=mask==='shade' ? ' ░▒▓█'[bits] : mask==='half' ? ' ▀▄█'[bits] :
          mask==='quadrants' ? quadrants[bits] : bits ? String.fromCharCode(0x2800+bits) : ' ';
        frame.set(x,y,glyph,bits ? color(total/hits) : bg,bg);
      }
      return art;
    },
    particles({count=24,seed=0,glyph='.',ink=15,dx=0,dy=1,clip}={}) {
      checkSize();
      if (plain) return art;
      checkSeed(seed);
      velocity(dx,dy);
      if (!Number.isInteger(count) || count<0 || count>1024) throw RangeError('Particle budget exceeded');
      const runs=typeof glyph==='string' && glyph.length<=32 ? measure(glyph,{width:'grapheme',encoding}) : [];
      if (runs.length!==1 || runs[0].cells!==1 || runs[0].display!==glyph)
        throw TypeError('Expected one printable narrow particle glyph for this terminal');
      const fg=fit(ink,limit);
      const [left,top,right,bottom]=bounds(cols,rows,clip);
      function wrap(index,speed,n) {
        const pos=Math.floor(noise(index,seed)*n+speed*time/1000);
        return (pos%n+n)%n;
      }
      for (let i=0;i<count;i++) {
        const x=wrap(i*2,dx,cols),y=wrap(i*2+1,dy,rows);
        if (x<left || x>=right || y<top || y>=bottom) continue;
        const k=y*cols+x;
        if (frame.ch[k]==='' || (x+1<cols && frame.ch[k+1]==='')) continue;
        frame.set(x,y,glyph,fg,frame.bg[k]);
      }
      return art;
    },
    transitionFrom(previous,progress,transition='dissolve',seed=0) {
      checkSize();
      return composeTransition(previous,frame,progress,{transition,seed,mode:motion});
    },
  };
  return Object.freeze(art);
}
