// Each scene has its own sky, sunset and silhouettes at every color depth.
import { Bitmap, Layer, Surface, createSurface, createElement as h, runView } from '@lowtolerance/taf';
import { blockPair, presentationTier } from '@lowtolerance/taf/ui/progressive';
import { hex, lerpColor } from '@lowtolerance/taf/term/screen';

const scenes = [
  ['Ember Lake','18:42','262354 694688 dc6d91 ffab78 fff1af 965184 583c79 312958 171b3d 0b1028'],
  ['Blue Hour','05:28','111c49 284b83 4196ac 9ae2ce e1fff3 38698b 284672 1c3253 11223f 091022'],
  ['Rose Summit','06:15','654475 b36491 f58994 ffc28d fff9d9 ba647c 8b4768 55345b 332244 15132d'],
  ['Midnight','23:06','0c1030 24245f 5556aa a991d5 ffe7fa 524485 373572 25234e 191938 090c20'],
].map(([title,time,colors]) => ({title,time,palette:colors.split(' ').map(hex)}));

// Sky ramp (4), sun, three ridges, tree line and foreground. These are
// native terminal inks, including distinct shadows for the mountain layers.
const classic = [
  [4,5,13,9,11,1,5,4,8,0],
  [0,4,6,14,15,7,6,4,8,0],
  [5,13,9,11,15,1,5,4,8,0],
  [0,4,12,13,15,5,4,8,0,0],
];
const indexed = [
  [17,61,168,215,229,132,60,54,17,233],
  [17,24,73,151,195,67,24,23,17,233],
  [60,132,210,216,230,131,95,53,235,233],
  [16,17,61,140,225,61,54,17,235,232],
];
// Fixed screen-space stipple keeps the sky still while the glints move.
const threshold = [0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
const descriptions = [
  'A golden sunset reflects on a lake between dark pines.',
  'A pale sun rises above blue ridges and turquoise water.',
  'Pink light spills over the peaks onto a quiet lake.',
  'The moon shines over violet mountains and a starry lake.',
];

function noise(n) {
  const value = Math.sin(n*17.719+3.81)*9517;
  return value-Math.floor(value);
}

function ridge(points, u) {
  const t = u*(points.length-1), i = Math.floor(t);
  return points[i]+(points[i+1]-points[i])*(t-i);
}

function landscape(w,h,index,tick,tier) {
  const inks = tier==='ansi16' ? classic : tier==='indexed256' ? indexed : undefined;
  const colors = inks ? inks[index] : scenes[index].palette;
  const [,,pink,orange,sun,far,mid,near,shore,ink] = colors;
  const water = Math.max(1,Math.floor(h*0.66));
  const sunX = Math.round(w*[0.59,0.36,0.69,0.45][index]);
  const sunY = Math.round(h*[0.40,0.34,0.45,0.25][index]);
  const radius = Math.max(2,Math.round(h*(index === 3 ? 0.085 : 0.145)));
  const pixels = Array.from({length:h},() => new Int32Array(w));
  const mix = inks ? (a,b,t,grain)=>t>grain ? b : a : lerpColor;
  for (let y = 0; y < h; y++) {
    const v = y/water;
    const level = v<.38 ? v/.38 : v<.73 ? 1+(v-.38)/.35 : 2+(v-.73)/.27;
    const flicker = noise(113*y+Math.floor(tick/3));
    const depth = (y-water)/(h-water);
    for (let x = 0; x < w; x++) {
      const dx = x-sunX;
      const grain = (threshold[(y&3)*4+(x&3)]+.5)/16;
      const mix = (a,b,t)=>inks ? (t>grain ? b : a) : lerpColor(a,b,t);
      let color;
      if (y >= water) {
        const glint = Math.abs(dx + (flicker-0.5)*radius) < (0.2+flicker)*radius*(1+depth);
        color = mix(near,ink,depth,grain);
        if (noise(y*13+Math.floor(x/4)+Math.floor(tick/5)) > .7) color = mix(color,pink,.45,grain);
        if (glint) color = mix(orange,sun,flicker*(1-depth),grain);
      } else {
        const dy = y-sunY, distance = Math.hypot(dx,dy);
        // Dither between adjacent ramp entries only, including the halo.
        const light = Math.min(3,level+Math.max(0,1-distance/(radius*3.3))*1.2);
        const i = Math.min(2,Math.floor(light));
        color = mix(colors[i],colors[i+1],light-i,grain);
        if (distance<=radius) color = mix(sun,orange,Math.max(0,dy/radius)*.6,grain);
        else if (v<.48 && noise(17*x+293*y+index)>.978)
          color = mix(color,sun,.65+.32*Math.sin(x+y+tick/5),grain);
        else if (v>.3 && v<.78 && noise(y*7+index)>.6 && Math.sin(x*.11+y*12+tick*.018)>.44)
          color = mix(color,orange,.36,grain);
      }
      pixels[y][x] = color;
    }
  }

  function pine(x,base,height,color) {
    for (let k = 0; k < height; k++) {
      const y = base-height+k;
      if (y < 0 || y >= h) continue;
      const r = k > height*0.88 ? 0 : Math.floor(k*(0.13+0.14*((k%4)/3)));
      pixels[y].fill(color, Math.max(0,x-r), Math.min(w,x+r+1));
    }
  }
  const layers = [
    [far,[.39,.46,.31,.45,.4,.5,.58,.48,.35,.43,.29]],
    [mid,[.33,.42,.48,.56,.48,.57,.63,.56,.52,.4,.38]],
    [near,[.5,.54,.55,.63,.61,.67,.68,.61,.56,.54,.49]],
  ];
  for (let x = 0; x < w; x++) {
    const u = x/w;
    const rough = noise(x+index*50);
    for (const [color,points] of layers) {
      const y = Math.floor(h*ridge(points,u)+(rough-0.5)*h*.045);
      for (let j = y; j < water; j++) pixels[j][x] = color;
      // Broken highlights along the ridgeline facing the sun.
      if (color===far && y<water && (ridge(points,Math.min(.999,u+.005))-ridge(points,u))*Math.sign(sunX-x)>0 && rough>.36)
        pixels[y][x] = pink;
    }
    const edge = Math.min(u,1-u);
    if (edge < 0.31) {
      const y = Math.floor(h*(0.64+edge*0.53+rough*0.04));
      pine(x,y,Math.round(h*(0.06+rough*0.18)*(1-edge*2.6)),shore);
      for (let j=y; j<water+Math.round(h*0.15); j++) pixels[j][x]=shore;
    }
  }
  for (let x = 0; x < w; x++) {
    const u = x/w;
    const bank = Math.floor(h*(0.78+Math.min(u,1-u)*0.6+0.035*Math.sin(u*30)+0.02*noise(x)));
    for (let y = bank; y < h; y++) pixels[y][x]=ink;
  }
  for (const [u,height] of [[.01,.48],[.08,.69],[.145,.44],[.21,.3],[.26,.19],[.74,.14],[.81,.26],[.87,.41],[.94,.55],[.99,.4]])
    pine(Math.floor(u*w),Math.floor(h*(.86+Math.min(u,1-u)*.45)),Math.round(height*h),ink);
  return pixels;
}

function vista(cols,rows,index,tick,tier) {
  if (tier==='graphics') {
    // Resolve extra detail inside the artwork only. Keep the labels in cells.
    const scale = Math.max(1,Math.min(4,Math.floor(400/cols),Math.floor(112/rows)));
    const width=cols*scale, height=rows*2*scale;
    const image=landscape(width,height,index,tick,tier);
    const pixels=new Uint16Array(width*height);
    let i=0;
    for (const row of image) for (const v of row)
      pixels[i++]=((v>>8)&0xf800)|((v>>5)&0x7e0)|((v>>3)&31);
    return {width,height,pixels};
  }
  const image=landscape(cols,rows*2,index,tick,tier);
  const frame=createSurface(cols,rows);
  for (let y=0;y<rows;y++) for (let x=0;x<cols;x++) {
    const top=image[2*y][x], bottom=image[2*y+1][x];
    if (tier==='ansi16') {
      const {ch,fg,bg}=blockPair(top,bottom);
      frame.set(x,y,ch,fg,bg);
    } else frame.set(x,y,'▀',top,bottom);
  }
  return frame;
}

export default function horizon(ui) {
  let index = 0, tick = 0, paused = false, fullscreen = false;
  // Only retain the most recent artwork. Pause and status changes can
  // redraw the labels without rebuilding the landscape.
  let previous,frame;
  function handle(key) {
    const ch = key.ch?.toLowerCase();
    if (key.name === 'escape' || ch === 'q') return true;
    if (key.name === 'left') index = (index+3)%4;
    if (key.name === 'right') index = (index+1)%4;
    if (ch === ' ') paused = !paused;
    if (ch === 'h') fullscreen = !fullscreen;
  }
  return runView(ui,({cols,rows,simulation})=>{
    const caps=ui.capabilities;
    const {title,time,palette} = scenes[index];
    const label=(fullscreen ? 'Labels hidden' : 'Horizon - '+title+' '+time)+'. '+descriptions[index]+
      ' Left/Right change scene. Space '+(paused ? 'resume (paused).' : 'pause.')+
      ' H '+(fullscreen ? 'show' : 'hide')+' labels. Q or Esc quit.';
    const area={w:cols,h:rows,accessibleLabel:label};
    if (caps.plain) return h(Layer,area);
    if (paused || ui.reducedMotion) simulation.pause();
    else simulation.resume();
    const text=presentationTier(caps);
    const strip=!fullscreen && rows>=12 && cols>=36 ? 3 : 0;
    const height=rows-2*strip;
    // A byte terminal can only show a full-screen Bitmap. A web canvas can
    // also show one between two native text strips.
    const tier=presentationTier(caps,strip && caps.graphicsMode!=='web' ? 'text' : caps.graphicsMode);
    const key=[cols,height,index,tick,tier].join('/');
    if (previous!==key) {
      previous=key;
      frame=vista(cols,height,index,tick,tier);
    }
    const art=h(tier==='graphics' ? Bitmap : Surface,{frame,y:strip,w:cols,h:height,decorative:true});
    if (!strip) return h(Layer,area,art);
    const [ink,white,muted,accent]=text==='ansi16' ? [0,15,7,classic[index][3]]
      : text==='indexed256' ? [233,255,146,indexed[index][3]] : [hex('101224'),hex('f3f1ff'),hex('9e9cba'),palette[3]];
    const bars=createSurface(cols,rows);
    for (const y of [0,rows-strip]) bars.fill(0,y,cols,strip,' ',{bg:ink});
    const write=(x,y,line,fg)=>bars.put(x,y,line,{fg,bg:ink});
    write(3,1,'■',accent);
    write(6,1,'H O R I Z O N',white);
    write(cols-8,1,time,white);
    if (cols>=50) write(cols-18,1,paused ? 'PAUSED  /' : 'LOCAL   /',muted);
    write(3,rows-2,'0'+(index+1),accent);
    write(6,rows-2,'/',muted);
    write(8,rows-2,title,white);
    for (let i=0;i<4;i++) write(cols-14+3*i,rows-2,i===index?'▄▄':'──',i===index?accent:muted);
    if (cols>=64) bars.center(rows-2,'<  Change scene  >',{fg:muted,bg:ink});
    return h(Layer,area,h(Surface,{w:cols,h:rows,frame:bars,decorative:true}),art);
  },{
    coalesceFrames:true,
    onKey({key},ctx) { if (handle(key)) ctx.exit(index); },
    simulation:ui.capabilities.plain ? undefined : {tickRate:6,maxFPS:6,update(){ tick++; }},
  });
}
