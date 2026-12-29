// Optional CPU-only 3D subpath. No terminal I/O and no implicit graphics grants.
import { createRenderer } from './scene.js';
import { PALETTE16 } from '../term/caps.js';
import { indexedRGB } from '../term/palette.js';
import { paintPalette } from '../term/palette-fit.js';
export { createScene, createRenderer, sampleCamera } from './scene.js';

const glyphs = ' ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█';
const inks = Array.from({length:256}, (_,i) => indexedRGB(i,PALETTE16) & 0xffffff);
const packed = (r,g,b) => 0x1000000 | Math.round(r)<<16 | Math.round(g)<<8 | Math.round(b);
const rgb = c => c>=0x1000000 ? c&0xffffff : inks[c];

// Search the seven distinct partitions of four quadrants. Weight the choice by
// between-group variance, preserving high contrast edges in a single cell.
const partitions = Array.from({length:7}, (_,i) =>
  [0,1,2].filter(bit => ((i+1)>>bit)&1));
function trueCell(set,x,y,R,G,B,i) {
  const r=R[i]+R[i+1]+R[i+2]+R[i+3], g=G[i]+G[i+1]+G[i+2]+G[i+3],
        b=B[i]+B[i+1]+B[i+2]+B[i+3];
  let score=32, mask=0, fg=packed(r/4,g/4,b/4), bg=fg;
  for(let m=1;m<8;m++){
    const bits=partitions[m-1], k=bits.length;
    let u=0,v=0,w=0;
    for(const j of bits){u+=R[i+j]; v+=G[i+j]; w+=B[i+j];}
    const gain=((4*u-r*k)**2+(4*v-g*k)**2+(4*w-b*k)**2)/(k*(4-k));
    if(gain>score){
      score=gain; mask=m;
      fg=packed(u/k,v/k,w/k);
      bg=packed((r-u)/(4-k),(g-v)/(4-k),(b-w)/(4-k));
    }
  }
  set(x,y,glyphs[mask],fg,bg);
}

// A viewport owns its buffers and palette history. Copy before retaining a frame.
export function createViewport3D({tier='ansi16',cols=80,rows=25,width=480,height=270}={}) {
  if(tier==='graphics') return createRenderer(width,height);
  if(!['ansi16','indexed256','truecolor'].includes(tier)) throw RangeError('Unknown 3D tier');
  if(![cols,rows].every(n=>Number.isInteger(n)&&n>0) || cols*rows>262144)
    throw RangeError('Invalid 3D grid');
  const raster=createRenderer(cols*2,rows*4), n=cols*rows;
  const R=new Uint8ClampedArray(4*n), G=new Uint8ClampedArray(4*n), B=new Uint8ClampedArray(4*n);
  const M=new Int32Array(n).fill(-1), F=new Int32Array(n), K=new Int32Array(n);
  const chars=new Array(n), fg=new Uint32Array(n), bg=new Uint32Array(n);
  const ink=new Int32Array(n), paper=new Int32Array(n);
  function set(x,y,ch,front,back) {
    const i=y*cols+x;
    chars[i]=ch; fg[i]=rgb(front); bg[i]=rgb(back);
    ink[i]=front; paper[i]=back;
  }
  function paint(screen,x=0,y=0) {
    for(let i=0;i<n;i++) screen.set(x+i%cols,y+Math.floor(i/cols),chars[i],ink[i],paper[i]);
  }
  const frame={cols,rows,chars,fg,bg,paint};
  const at={x:0,y:0,w:cols,h:rows};
  function render(scene,camera={},labels=[]) {
    const {rgba,depth,width,height}=raster.render(scene,camera);
    const stride=width*4;
    for(let y=0,i=0;y<rows;y++) for(let x=0;x<cols;x++){
      for(let q=0;q<4;q++,i++){
        const p=((4*y+(q&2))*width+2*x+(q&1))*4;
        R[i]=(rgba[p]+rgba[p+stride])*.5;
        G[i]=(rgba[p+1]+rgba[p+stride+1])*.5;
        B[i]=(rgba[p+2]+rgba[p+stride+2])*.5;
      }
      if(tier==='truecolor') trueCell(set,x,y,R,G,B,i-4);
    }
    if(tier!=='truecolor') paintPalette({set},at,R,G,B,glyphs,4,tier==='ansi16',M,F,K);
    // Authored cell lettering survives at 40 columns. Skip hidden anchors,
    // partial words and out-of-grid labels. The host owns terminal escaping.
    if(labels.length) {
      const {x=0,y=0,z=0,yaw=0,pitch=0,roll=0,fov=Math.PI/2,aspect=width/height}=camera;
      const c=Math.cos(yaw),s=Math.sin(yaw),p=Math.cos(pitch),h=Math.sin(pitch);
      const cr=Math.cos(roll),sr=Math.sin(roll),scale=1/Math.tan(fov/2);
      for(const label of labels) {
        const u=label.x-x, v=label.y-y, w=label.z-z, a=u*c-w*s, b=u*s+w*c;
        const t=b*p+v*h, k=v*p-b*h;
        if(!(t>=scene.near && t<=Math.min(scene.far,label.range??Infinity))) continue;
        const px=Math.floor((1+(a*cr+k*sr)*scale/t)*width/2);
        const py=Math.floor((1-(k*cr-a*sr)*scale*aspect/t)*height/2);
        if(px<0||px>=width||py<0||py>=height||depth[py*width+px]+.12<t) continue;
        const text=label.text, l=Math.floor(px/2)-Math.floor(text.length/2);
        if(l<0||l+text.length>cols||!/^[ -~]+$/.test(text)) continue;
        const color=label.color??15,back=label.background??0;
        if(!(Number.isInteger(color)&&color>=0&&color<=15&&Number.isInteger(back)&&back>=0&&back<=7))
          throw RangeError('Use ANSI label inks');
        for(let j=0;j<text.length;j++) set(l+j,py>>2,text[j],color,back);
      }
    }
    return frame;
  }
  return {width:raster.width,height:raster.height,render};
}
