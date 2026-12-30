import { BLOCK } from './world.js';
import { EYE, raycast, target } from './motion.js';

// Deep shadow, side, sunward face, cap, glint. The classic pens and their
// CP437 marks are designed independently of the two higher colour ramps.
const materials = [
  null,
  [[0,8,8,7,15], [16,235,238,243,249], [0x14152a,0x22253c,0x34364d,0x4a5267,0x818596], '▒'],
  [[4,8,7,7,15], [17,60,103,146,189], [0x272545,0x4a4467,0x776789,0xba9eaa,0xffd8bd], '░'],
  [[0,1,3,3,11], [52,94,130,173,216], [0x391e38,0x693847,0x9f5342,0xd7804e,0xffbf72], '·'],
  [[6,2,2,10,11], [23,29,71,149,192], [0x133746,0x246553,0x49a568,0x97cf58,0xd9ef77], "'"],
  [[0,1,3,11,15], [52,88,166,215,222], [0x361c35,0x733241,0xb45b39,0xf4a854,0xffdc8c], '│'],
  [[0,6,2,10,11], [17,23,35,78,156], [0x10263c,0x105457,0x138574,0x47c880,0xc2f486], '▒'],
  [[1,3,11,11,15], [95,173,215,222,230], [0x7a4455,0xc07658,0xf9a95e,0xffd584,0xffefc1], '·'],
  [[4,5,13,14,15], [54,99,141,87,231], [0x452e9c,0x713ce5,0xbf72ff,0x4df5ee,0xe5ffff], '/'],
];
// One distant horizon, with a sun fixed in world space and thin cloud banks.
const sky16 = [4,12,5,13,9,11,15];
const sky256 = [17,61,98,169,209,222,231];
const skyRGB = [0x172352,0x38448c,0x7553a2,0xd66b99,0xff9868,0xffd983,0xfffbd6];
const clamp = (v,max) => Math.max(0, Math.min(max,v));
function blend(a,b,t) {
  const k=1-t;
  return ((a>>16)*k+(b>>16)*t)<<16 |
    ((a>>8&255)*k+(b>>8&255)*t)<<8 | ((a&255)*k+(b&255)*t)|0;
}
function sky(dx,dy,dz,level) {
  const r=1/Math.sqrt(dx*dx+dy*dy+dz*dz);
  const y=dy*r, x=dx*r, z=dz*r;
  const disc=x*x+(y-.20)**2+(z-.98)**2;
  if(disc<.007) return [15,231,0xfffbd6][level];
  const cloud=y>.02 && y<.43 && Math.sin(68*y+2*x)*.5+Math.cos(19*x-12*z)*.3+
    Math.sin(112*y+9*z)*.2>.69;
  const v=clamp(4.55-y*7.6+Math.max(0,1-disc*6)*1.2+(cloud ? .82 : 0),5.9);
  if(level<2) return (level ? sky256 : sky16)[Math.round(v)];
  return blend(skyRGB[v|0],skyRGB[(v|0)+1],v%1);
}

function shade(hit,u,v,light) {
  const {id,x,y,z,distance}=hit;
  const i=clamp((u*8)|0,7), j=clamp((v*8)|0,7);
  const grain=(x*61+y*7+z*37+i*23+j*41+i*j*3)&31;
  if(id===BLOCK.CRYSTAL) {
    if(i===0 || j===7) return 4;
    if(i+j===6 || i+j===7) return 3;
    return hit.ny>0 ? 3 : i+j>7 ? 2 : 1;
  }
  if(distance>16) return light;
  if(id===BLOCK.WOOD) {
    if(hit.ny) return Math.max(Math.abs(i-3),Math.abs(j-3))%2 ? 2 : 3;
    return clamp(light+(i===1||i===5 ? -1 : grain<4 ? 1 : 0),4);
  }
  if(id===BLOCK.MOSS) {
    if(!hit.ny) return j>=6-grain%2 ? 3 : 1;
    if(grain===0) return Math.min(4,light+1);
    if(grain<3) return Math.max(0,light-1);
    return light;
  }
  return clamp(light+(grain<3 ? 1 : grain>27 ? -1 : 0),4);
}

// Two independent rays per cell preserve thin horizontal ledges and skylines.
// Nothing is rendered into pixels and then quantized to obtain a text frame.
export function createVoxelViewport({tier='ansi16',cols=80,rows=25,width=320,height=180}={}) {
  const level=['ansi16','indexed256','truecolor','graphics'].indexOf(tier);
  if(level<0) throw new RangeError('Unknown voxel tier');
  const pixels=level===3, ink=Math.min(level,2);
  const w=pixels ? width : cols, h=pixels ? height : rows*2;
  if((!pixels && !Number.isInteger(rows)) || ![w,h].every(n=>Number.isSafeInteger(n)&&n>0&&n<=8192) ||
      w*h>524288) throw new RangeError('Invalid viewport size');
  const frame=pixels ? {width,height,pixels:new Uint16Array(w*h)} : {
    cols,rows,ch:new Array(cols*rows),fg:new Int32Array(cols*rows),bg:new Int32Array(cols*rows)
  };
  const centerY=pixels ? Math.floor(h/2) : 2*Math.floor(rows/2)+.5;
  const scale=2.16/Math.min(w,h*1.85);
  const colors=new Uint32Array(w*2), ids=new Uint8Array(w*2);
  const depths=new Float32Array(w*2);

  function render(world,p) {
    const c=Math.cos(p.yaw),s=Math.sin(p.yaw),a=Math.cos(p.pitch),b=Math.sin(p.pitch);
    const eye=p.y+EYE, focus=target(world,p);
    for(let row=0;row<h;row++) {
      const up=(centerY-row)*scale;
      const dz0=a-up*b, dy=b+up*a;
      for(let col=0;col<w;col++) {
        const right=(col-Math.floor(w/2))*scale;
        const dx=s*dz0+c*right, dz=c*dz0-s*right;
        const hit=raycast(world,p.x,eye,p.z,dx,dy,dz,48);
        let color;
        if(!hit) color=sky(dx,dy,dz,ink);
        else {
          const {x,y,z,nx,ny,nz,id,distance:d}=hit;
          const u=nx ? p.z+dz*d-z : p.x+dx*d-x;
          const v=ny ? p.z+dz*d-z : eye+dy*d-y;
          const selected=focus && x===focus.x && y===focus.y && z===focus.z;
          const rim=selected && Math.min(u,v,1-u,1-v)<(pixels ? .042 : .10);
          let light=ny>0 ? 3 : ny<0 ? 0 : nx<0 || nz>0 ? 2 : 1;
          if(d<14 && id!==BLOCK.CRYSTAL) {
            // Short contact shadows anchor trunks and overhangs to the shelf.
            if(ny===1 && (world.get(x,y+1,z+1) || world.get(x,y+2,z+2))) light=2;
            if(world.get(x+nx,y+ny+1,z+nz)) light=Math.max(0,light-1);
          }
          const tone=shade(hit,u,v,light);
          color=materials[id][ink][tone];
          if(rim) color=ink===0 ? 11 : ink===1 ? 229 : 0xfff090;
          else if(ink===2) {
            if(pixels && d<12 && Math.min(u,v,1-u,1-v)<.025)
              color=blend(color,materials[id][2][0],.25);
            if(d>9) color=blend(color,0xeb93a5,Math.min(.83,(d-9)/44));
          } else if(d>30) color=ink===0 ? 5 : 139;
          else if(d>18 && ink===1 && id!==BLOCK.CRYSTAL) color=[60,61,97,140,182][tone];
        }
        if(pixels) {
          frame.pixels[row*w+col]=((color>>8)&0xf800)|((color>>5)&0x7e0)|((color>>3)&31);
          continue;
        }
        const i=(row%2)*w+col;
        colors[i]=ink===2 ? color|0x1000000 : color;
        ids[i]=hit?.id??0;
        depths[i]=hit?.distance??Infinity;
      }
      if(pixels || !(row%2)) continue;
      for(let x=0;x<w;x++) {
        const i=(row>>1)*w+x, t=colors[x], bottom=colors[x+w], id=ids[x];
        let ch='▀', fg=t, bg=bottom;
        if(t===bottom) {
          ch='█'; bg=0;
          if(!ink && id && id===ids[x+w] && depths[x]<10 && (x+row*3)%9===0 && t!==11) {
            ch=materials[id][3]; fg=materials[id][0][4]; bg=t&7;
          }
        } else if(!ink && bottom>7) {
          ch='▄'; fg=bottom; bg=t&7;
        }
        frame.ch[i]=ch; frame.fg[i]=fg; frame.bg[i]=bg;
      }
    }
    return frame;
  }
  // Invert the render camera. Only expose points visible along the same
  // world ray, with the same depth limit and cell aspect as the terrain.
  function project(world,p,point) {
    const dx=point.x-p.x, dy=point.y-p.y-EYE, dz=point.z-p.z;
    const c=Math.cos(p.yaw),s=Math.sin(p.yaw),a=Math.cos(p.pitch),b=Math.sin(p.pitch);
    const forward=s*dx+c*dz;
    const depth=a*forward+b*dy;
    if(!(depth>.05 && depth<=48)) return null;
    const x=Math.round(Math.floor(w/2)+(c*dx-s*dz)/(scale*depth));
    const row=Math.round(centerY-(a*dy-b*forward)/(scale*depth));
    if(x<0 || x>=w || row<0 || row>=h || raycast(world,p.x,p.y+EYE,p.z,dx,dy,dz,1)) return null;
    return {x,y:pixels ? row : row>>1,depth};
  }
  return {render,project};
}
