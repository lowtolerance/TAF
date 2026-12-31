// Fit samples in display space. Palette selection happens before mask selection,
// so two distinct source colors cannot silently collapse after the fit.
import { PALETTE16 } from './caps.js';
import { indexedRGB } from './palette.js';

const palette = Array.from({length:256}, (_,i) => {
  const c = indexedRGB(i, PALETTE16);
  return [c >> 16 & 255, c >> 8 & 255, c & 255];
});
const error = (r,g,b,c) => (r-c[0])**2 + (g-c[1])**2 + (b-c[2])**2;
const cube = v => v<47.5 ? 0 : v<115 ? 1 : Math.min(5,Math.floor((v-35)/40));
function indexed(r,g,b) {
  const c=16+36*cube(r)+6*cube(g)+cube(b);
  const gray=232+Math.max(0,Math.min(23,Math.round(((r+g+b)/3-8)/10)));
  return error(r,g,b,palette[c])<=error(r,g,b,palette[gray]) ? c : gray;
}

function createMixes() {
  const mixes=[];
  for(let fg=0;fg<16;fg++) for(let bg=0;bg<8;bg++) {
    if(!bg) mixes.push({ch:'█',fg,bg,c:palette[fg],penalty:0});
    if(fg===bg) continue;
    for(const [ch,q] of [['░',.25],['▒',.5],['▓',.75]]) {
      const c=palette[fg].map((v,i)=>q*v+(1-q)*palette[bg][i]);
      mixes.push({ch,fg,bg,c,penalty:.004*error(...palette[fg],palette[bg])});
    }
  }
  return mixes;
}
// Shared, bounded cache of VGA shades. No caller frames or input retained.
let shades,mixes;
export function shade(r,g,b) {
  const x=Math.round(r/255*31),y=Math.round(g/255*31),z=Math.round(b/255*31);
  const key=x*1024+y*32+z;
  shades ??= new Array(32768);
  if(shades[key]) return shades[key];
  mixes ??= createMixes();
  let best=Infinity, choice;
  for(const m of mixes) {
    const e=error(x*255/31,y*255/31,z*255/31,m.c)+m.penalty;
    if(e<best) { best=e;choice=m; }
  }
  return shades[key]=choice;
}
function vga(r,g,b,limit) {
  let best=Infinity,k=0;
  for(let i=0;i<limit;i++) {
    const e=error(r,g,b,palette[i]);
    if(e<best) {best=e;k=i;}
  }
  return k;
}

// For low contrast gradients, the nearest single xterm entry can be
// further away than the coverage of two adjacent entries. Reject coarse
// checkerboards when the improvement is too small to justify the texture.
const shades256=new Map();
function blend(r,g,b) {
  const key=(Math.round(r)<<16)|(Math.round(g)<<8)|Math.round(b);
  if(shades256.has(key))return shades256.get(key);
  r=key>>16;g=key>>8&255;b=key&255;
  const bg=indexed(r,g,b),base=palette[bg];
  let best=error(r,g,b,base),result={ch:' ',bg,fg:bg,c:base};
  for(let part=1;part<=3&&best>12;part++){
    const f=part/4;
    const target=(a,x)=>Math.max(0,Math.min(255,x+(a-x)/f));
    const fg=indexed(target(r,base[0]),target(g,base[1]),target(b,base[2]));
    const other=palette[fg];
    const spread=error(...other,base);
    if(fg===bg||spread>11500)continue;
    const c=base.map((v,i)=>v+(other[i]-v)*f);
    const cost=error(r,g,b,c)+spread*.022+24;
    if(cost<best){best=cost;result={ch:' ░▒▓'[part],bg,fg,c};}
  }
  if(shades256.size===8192)shades256.clear();
  shades256.set(key,result);
  return result;
}

const partitions = [2,4,6].map(size => {
  const masks=[];
  for(let m=1;m<(1<<(size-1));m++) {
    const bits=[];
    for(let i=0;i<size;i++) if(m>>i&1) bits.push(i);
    masks.push({m,bits});
  }
  return masks;
});
const axes=[{m:3,bits:[0,1]},{m:5,bits:[0,2]}];

// For each possible split, compare the two fitted colors to their shared
// mean. Within-group variance cancels. A 2x2 cell has only seven splits.
export function paintPalette(screen,at,R,G,B,chars,size,classic,M,F,K) {
  let changed=0;
  const masks=classic?axes:partitions[size/2-1];
  for(let n=0,p=0;n<at.w*at.h;n++,p+=size) {
    let sr=0,sg=0,sb=0,solid=true;
    for(let j=p;j<p+size;j++) {
      sr+=R[j];sg+=G[j];sb+=B[j];
      if(R[j]!==R[p]||G[j]!==G[p]||B[j]!==B[p])solid=false;
    }
    const r=sr/size,g=sg/size,b=sb/size;
    const mix=classic?shade(r,g,b):blend(r,g,b);
    let {bg,fg}=mix;
    const base=mix.c;
    let mask=0,gain=0;
    if(!solid) for(const {m,bits} of masks) {
      let ar=0,ag=0,ab=0;
      for(const j of bits){ar+=R[p+j];ag+=G[p+j];ab+=B[p+j];}
      const a=bits.length,d=size-a,br=(sr-ar)/d,bg2=(sg-ag)/d,bb=(sb-ab)/d;
      ar/=a;ag/=a;ab/=a;
      const flat=a*error(ar,ag,ab,base)+d*error(br,bg2,bb,base);
      const u=classic?vga(ar,ag,ab,16):indexed(ar,ag,ab);
      const v=classic?vga(br,bg2,bb,16):indexed(br,bg2,bb);
      const ud=classic&&u>7?vga(ar,ag,ab,8):u;
      const vd=classic&&v>7?vga(br,bg2,bb,8):v;
      const fwd=a*error(ar,ag,ab,palette[u])+d*error(br,bg2,bb,palette[vd]);
      const rev=classic?a*error(ar,ag,ab,palette[ud])+d*error(br,bg2,bb,palette[v]):Infinity;
      const saving=flat-Math.min(fwd,rev);
      if(saving>gain) {
        gain=saving;
        mask=fwd<=rev?m:15^m;
        fg=fwd<=rev?u:v;bg=fwd<=rev?vd:ud;
      }
    }
    let ch=mask?chars[mask]:mix.ch;
    let id=mask||-ch.charCodeAt(0);
    // Keep the previous legal glyph only while its current reconstruction
    // is within the error budget. The test is local, never a frame blend.
    if(M[n]!==-1 && (id!==M[n]||fg!==F[n]||bg!==K[n])) {
      const old=M[n],a=palette[F[n]],z=palette[K[n]];
      const part=old<0?' ░▒▓█'.indexOf(String.fromCharCode(-old))/4:0;
      let loss=0;
      for(let j=0;j<size;j++){
        const q=old<0?part:(old>>j&1);
        const next=mask?palette[mask>>j&1?fg:bg]:base;
        const k=p+j;
        loss+=(R[k]-z[0]-q*(a[0]-z[0]))**2+(G[k]-z[1]-q*(a[1]-z[1]))**2+
          (B[k]-z[2]-q*(a[2]-z[2]))**2-error(R[k],G[k],B[k],next);
      }
      if(loss<size*(classic?450:100)&&!solid) {
        id=old;ch=old<0?String.fromCharCode(-old):chars[old];fg=F[n];bg=K[n];
      }
    }
    if(M[n]!==id||F[n]!==fg||K[n]!==bg)changed++;
    M[n]=id;F[n]=fg;K[n]=bg;
    screen.set(at.x+n%at.w,at.y+Math.floor(n/at.w),ch,fg,bg);
  }
  return changed;
}
