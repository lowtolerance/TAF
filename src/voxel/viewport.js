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
// Moonlit surfaces have their own classic pens. Keep each material's shape
// readable beside a dark sky, and let crystals keep their daylight glint.
const moonlit = [
  null,
  [[0,4,8,8,7],   [16,17,236,239,245], [0x0b0d20,0x151631,0x202642,0x2c3752,0x53617c]],
  [[0,4,8,7,15],  [17,60,61,103,147], [0x161932,0x263058,0x424b78,0x757db0,0xb8c7ea]],
  [[0,1,5,3,7],   [52,53,54,95,138],  [0x221628,0x3f2541,0x623453,0x8a5264,0xc89294]],
  [[0,2,6,2,14],  [17,23,24,29,80],   [0x0d1a31,0x163448,0x185262,0x26826c,0x83d6bd]],
  [[0,1,3,5,11],  [52,53,95,96,180],  [0x24142e,0x411f41,0x653552,0x854961,0xffc78a]],
  [[0,4,2,6,10],  [17,18,23,30,43],   [0x0b132e,0x102844,0x114751,0x136265,0x4eb887]],
  [[0,5,8,7,11],  [53,60,96,139,182], [0x3b2048,0x5f3b69,0x885e88,0xb98da6,0xf5cfbe]],
  materials[BLOCK.CRYSTAL],
];
// With no clock supplied, retain the original fixed Sunspire sky.
const sky16 = [4,12,5,13,9,11,15];
const sky256 = [17,61,98,169,209,222,231];
const skyRGB = [0x172352,0x38448c,0x7553a2,0xd66b99,0xff9868,0xffd983,0xfffbd6];
const horizon = [
  [[0,0,4,4,12,6,14], [16,17,18,19,25,31,117], [0x040714,0x0a1031,0x101941,0x16295b,0x214979,0x4091ad,0xacf6ff]],
  [[4,12,5,13,14,11,15], [17,61,98,169,117,222,231], [0x192356,0x4858ae,0x8864ae,0xe687bc,0xffb29a,0xffeaaf,0xfffbd6]],
  [[4,4,12,12,6,14,15], [18,25,32,39,81,117,231], [0x183979,0x225ca1,0x287fc4,0x39a7db,0x7ad9e6,0xc3effa,0xfffccc]],
  [sky16,sky256,skyRGB],
];
const sunlight = [15,231,0xfffbd6], moonlight = [14,159,0xd2fcff], starlight = [15,231,0xffffff];
const dayMist = [60,61,97,140,182], nightMist = [17,54,60,61,103];
const clamp = (v,max) => Math.max(0, Math.min(max,v));
function blend(a,b,t) {
  const k=1-t;
  return ((a>>16)*k+(b>>16)*t)<<16 |
    ((a>>8&255)*k+(b>>8&255)*t)<<8 | ((a&255)*k+(b&255)*t)|0;
}
// Build small lookup tables once per view, never per ray. RGB fades through
// twilight continuously. Low tiers switch between deliberately chosen inks.
function illumination(state,ink) {
  const {seconds,light}=state;
  const night=light<.5;
  const a=(seconds-(night ? 480 : 180))*Math.PI/300;
  const x=Math.sin(a)*.75, y=.24*Math.cos(a);
  const z=Math.sqrt(1-x*x-y*y);
  const twilight=seconds<60 ? 1 : 3;
  const band=light<.2 ? 0 : light>.8 ? 2 : twilight;
  const ramp=horizon[band][ink];
  const skyRamp=ink!==2 ? ramp : horizon[twilight][2].map((rgb,i)=>
    blend(horizon[night ? 0 : 2][2][i],rgb,2*(night ? light : 1-light)));
  let pens=night ? moonlit : materials;
  if(ink===2 && light>0 && light<1) {
    pens=materials.map((m,id)=>!id || id===BLOCK.CRYSTAL ? m :
      [null,null,m[2].map((rgb,i)=>blend(moonlit[id][2][i],rgb,light))]);
  }
  return {x,y,z,night,pens,skyRamp,
    fog:blend(0x343961,0x89c6e4,light),
    disc:(night ? moonlight : sunlight)[ink]};
}

function sky(dx,dy,dz,level,cycle) {
  const r=1/Math.sqrt(dx*dx+dy*dy+dz*dz);
  const y=dy*r, x=dx*r, z=dz*r;
  const disc=cycle ? (x-cycle.x)**2+(y-cycle.y)**2+(z-cycle.z)**2 : x*x+(y-.20)**2+(z-.98)**2;
  if(disc<.007) return cycle ? cycle.disc : sunlight[level];
  if(cycle?.night && y>.08) {
    // World directions hold stars still over the same ridges as the eye moves.
    const n=Math.floor(x*61)*137+Math.floor(y*61)*103+Math.floor(z*61)*47;
    if(((n^(n>>>7))&63)===0) return starlight[level];
  }
  const cloud=y>.02 && y<.43 && Math.sin(68*y+2*x)*.5+Math.cos(19*x-12*z)*.3+
    Math.sin(112*y+9*z)*.2>.69;
  const v=clamp(4.55-y*7.6+Math.max(0,1-disc*6)*1.2+(cloud ? .82 : 0),5.9);
  const ramp=cycle ? cycle.skyRamp : level===0 ? sky16 : level===1 ? sky256 : skyRGB;
  if(level<2) return ramp[Math.round(v)];
  return blend(ramp[v|0],ramp[(v|0)+1],v%1);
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

// One word per sample holds the material (4 bits), tone (3 bits) and
// geometric tests. Only RGB fog needs the original double-precision depth.
const RIM=128, BEVEL=256, NEAR=512, MIST=1024, FAR=2048;

function surface(world,p,eye,focus,hit,dx,dy,dz,pixels) {
  const {x,y,z,nx,ny,nz,id,distance:d}=hit;
  const u=nx ? p.z+dz*d-z : p.x+dx*d-x;
  const v=ny ? p.z+dz*d-z : eye+dy*d-y;
  const edge=Math.min(u,v,1-u,1-v);
  const selected=focus && x===focus.x && y===focus.y && z===focus.z;
  let light=ny>0 ? 3 : ny<0 ? 0 : nx<0 || nz>0 ? 2 : 1;
  if(d<14 && id!==BLOCK.CRYSTAL) {
    // Short contact shadows anchor trunks and overhangs to the shelf.
    if(ny===1 && (world.get(x,y+1,z+1) || world.get(x,y+2,z+2))) light=2;
    if(world.get(x+nx,y+ny+1,z+nz)) light=Math.max(0,light-1);
  }
  // Preserve the original float32 comparison used for near CP437 grain.
  return id | shade(hit,u,v,light)<<4 |
    (selected && edge<(pixels ? .042 : .10) ? RIM : 0) |
    (pixels && d<12 && edge<.025 ? BEVEL : 0) |
    (Math.fround(d)<10 ? NEAR : d>30 ? FAR : d>18 ? MIST : 0);
}

// Every traversal lies in the camera frustum out to depth 48. Allow five
// blocks along each camera axis for flooring (sqrt(3)), the longest shadow
// probe (sqrt(8)), and numerical error. Never infer visibility from a hit
// list alone, since filling previously empty space can occlude that hit.
function outside(edit,p,c,s,a,b,right,up) {
  const dx=edit.x-p.x, dy=edit.y-p.y-EYE, dz=edit.z-p.z;
  const forward=s*dx+c*dz, depth=a*forward+b*dy;
  const limit=Math.min(48,depth+5);
  return depth < -5 || depth > 53 || Math.abs(c*dx-s*dz)>right*limit+5 ||
    Math.abs(a*dy-b*forward)>up*limit+5;
}

// Two independent rays per cell preserve thin horizontal ledges and skylines.
// Nothing is rendered into pixels and then quantized to obtain a text frame.
export function createVoxelViewport({tier='ansi16',cols=80,rows=25,width=320,height=180,reuseTerrain=false}={}) {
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
  const colors=new Uint32Array(w*2), pair=new Uint16Array(w*2);
  const samples=reuseTerrain ? new Uint16Array(w*h) : null;
  const distances=reuseTerrain && ink===2 ? new Float64Array(w*h) : null;
  const bytes=(samples?.byteLength??0)+(distances?.byteLength??0);
  let previous, hits=0, misses=0;

  function render(world,p,state) {
    const cycle=state && illumination(state,ink);
    const pens=cycle ? cycle.pens : materials;
    const far=cycle?.night ? [4,60] : [5,139];
    const mist=cycle?.night ? nightMist : dayMist;
    const c=Math.cos(p.yaw),s=Math.sin(p.yaw),a=Math.cos(p.pitch),b=Math.sin(p.pitch);
    const edit=samples && typeof world.lastEdit==='function' ? world.lastEdit() : undefined;
    const reuse=previous && previous.world===world && previous.get===world.get &&
      previous.x===p.x && previous.y===p.y && previous.z===p.z &&
      previous.yaw===p.yaw && previous.pitch===p.pitch && (
        edit===previous.edit ||
        (edit && edit.revision===(previous.edit?.revision??0)+1 &&
         outside(edit,p,c,s,a,b,Math.floor(w/2)*scale,Math.max(centerY,h-1-centerY)*scale))
      );
    // The aim ray and its rim are fixed by these same camera and world keys.
    // Clear the key before overwriting samples so a failed trace cannot hit.
    previous=undefined;
    const eye=p.y+EYE, focus=reuse ? null : target(world,p);
    for(let row=0;row<h;row++) {
      const up=(centerY-row)*scale;
      const dz0=a-up*b, dy=b+up*a;
      for(let col=0;col<w;col++) {
        const right=(col-Math.floor(w/2))*scale;
        const dx=s*dz0+c*right, dz=c*dz0-s*right;
        const index=row*w+col;
        let sample,d;
        if(reuse) {
          sample=samples[index];
          if(distances) d=distances[index];
        } else {
          const hit=raycast(world,p.x,eye,p.z,dx,dy,dz,48);
          sample=hit ? surface(world,p,eye,focus,hit,dx,dy,dz,pixels) : 0;
          d=hit?.distance??0;
          if(samples) samples[index]=sample;
          if(distances) distances[index]=d;
        }
        // Repaint every output element, including caller-owned overlays from
        // the last frame. Time changes the sky, material ramps and fog.
        const id=sample&15, tone=(sample>>4)&7;
        let color;
        if(!id) color=sky(dx,dy,dz,ink,cycle);
        else if(sample&RIM) color=ink===0 ? 11 : ink===1 ? 229 : 0xfff090;
        else {
          color=pens[id][ink][tone];
          if(ink===2) {
            if(sample&BEVEL) color=blend(color,pens[id][2][0],.25);
            if(d>9) color=blend(color,cycle?.fog??0xeb93a5,Math.min(.83,(d-9)/44));
          } else if(sample&FAR) color=far[ink];
          else if((sample&MIST) && ink===1 && id!==BLOCK.CRYSTAL) color=mist[tone];
        }
        if(pixels) {
          frame.pixels[index]=((color>>8)&0xf800)|((color>>5)&0x7e0)|((color>>3)&31);
          continue;
        }
        const i=(row%2)*w+col;
        colors[i]=ink===2 ? color|0x1000000 : color;
        pair[i]=sample;
      }
      if(pixels || !(row%2)) continue;
      for(let x=0;x<w;x++) {
        const i=(row>>1)*w+x, t=colors[x], bottom=colors[x+w], id=pair[x]&15;
        let ch='▀', fg=t, bg=bottom;
        if(t===bottom) {
          ch='█'; bg=0;
          if(!ink && id && id===(pair[x+w]&15) && (pair[x]&NEAR) && (x+row*3)%9===0 && t!==11) {
            ch=materials[id][3]; fg=pens[id][0][4]; bg=t&7;
          }
        } else if(!ink && bottom>7) {
          ch='▄'; fg=bottom; bg=t&7;
        }
        frame.ch[i]=ch; frame.fg[i]=fg; frame.bg[i]=bg;
      }
    }
    if(reuse) hits++; else misses++;
    if(edit!==undefined) previous={world,get:world.get,edit,x:p.x,y:p.y,z:p.z,yaw:p.yaw,pitch:p.pitch};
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
  return {render,project,get terrainStats() { return {hits,misses,bytes}; }};
}
