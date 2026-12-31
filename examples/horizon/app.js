// A cell is two square pixels. The upper half-block supplies the top color
// and the background supplies the lower one, on the web and in a real TTY.
import { createElement as h, runView } from '@lowtolerance/taf';
import { hex, lerpColor } from '@lowtolerance/taf/term/screen';

const scenes = [
  ['Ember Lake','18:42','262354 694688 dc6d91 ffab78 fff1af 965184 583c79 312958 171b3d 0b1028'],
  ['Blue Hour','05:28','111c49 284b83 4196ac 9ae2ce e1fff3 38698b 284672 1c3253 11223f 091022'],
  ['Rose Summit','06:15','654475 b36491 f58994 ffc28d fff9d9 ba647c 8b4768 55345b 332244 15132d'],
  ['Midnight','23:06','0c1030 24245f 5556aa a991d5 ffe7fa 524485 373572 25234e 191938 090c20'],
].map(([title,time,colors]) => ({title,time,palette:colors.split(' ').map(hex)}));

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

function landscape(w,h,index,tick) {
  const colors = scenes[index].palette;
  const [sky,blue,pink,orange,sun,far,mid,near,shore,ink] = colors;
  const water = Math.floor(h*0.66);
  const sunX = Math.round(w*[0.59,0.36,0.69,0.45][index]);
  const sunY = Math.round(h*[0.40,0.34,0.45,0.25][index]);
  const radius = Math.max(2,Math.round(h*(index === 3 ? 0.085 : 0.145)));
  const pixels = Array.from({length:h},() => new Int32Array(w));
  for (let y = 0; y < h; y++) {
    const v = y/water;
    const base = v < 0.38 ? lerpColor(sky,blue,v/0.38)
      : v < 0.73 ? lerpColor(blue,pink,(v-0.38)/0.35) : lerpColor(pink,orange,(v-0.73)/0.27);
    for (let x = 0; x < w; x++) {
      const dx = x-sunX, dy = y-sunY, distance = Math.hypot(dx,dy);
      let color = lerpColor(base,orange,Math.max(0,1-distance/(radius*3.3))*0.68);
      if (distance <= radius) color = lerpColor(sun,orange,Math.max(0,dy/radius)*0.6);
      else if (v < 0.48 && noise(17*x+293*y+index) > 0.978)
        color = lerpColor(base,sun,0.55+0.32*Math.sin(x+y+tick/5));
      if (v > 0.3 && v < 0.78 && distance > radius*0.9 &&
          noise(y*7+index) > 0.6 && Math.sin(x*0.11+y*12+tick*0.018) > 0.44)
        color = lerpColor(color,orange,0.32);
      if (y >= water) {
        const depth = (y-water)/(h-water);
        const flicker = noise(113*y+Math.floor(tick/3));
        const glint = Math.abs(dx + (flicker-0.5)*radius) < (0.2+flicker)*radius*(1+depth);
        color = lerpColor(mid,ink,depth);
        if (noise(y*13+Math.floor(x/4)+Math.floor(tick/5)) > 0.7) color = lerpColor(color,pink,0.34);
        if (glint) color = lerpColor(orange,sun,flicker*(1-depth));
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
  for (let x = 0; x < w; x++) {
    const u = x/w;
    const rough = noise(x+index*50);
    const layers = [
      [far,[.39,.46,.31,.45,.4,.5,.58,.48,.35,.43,.29]],
      [mid,[.33,.42,.48,.56,.48,.57,.63,.56,.52,.4,.38]],
      [near,[.5,.54,.55,.63,.61,.67,.68,.61,.56,.54,.49]],
    ];
    for (const [color,points] of layers) {
      const y = Math.floor(h*ridge(points,u)+(rough-0.5)*h*0.065);
      for (let j = y; j < water; j++) pixels[j][x] = color;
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

export default async function horizon(ui) {
  let index = 0, tick = 0, paused = false, fullscreen = false;
  function handle(key) {
    const ch = key.ch?.toLowerCase();
    if (key.name === 'escape' || ch === 'q') return true;
    if (key.name === 'left') index = (index+3)%4;
    if (key.name === 'right') index = (index+1)%4;
    if (ch === ' ') paused = !paused;
    if (ch === 'h') fullscreen = !fullscreen;
  }
  // Present real text to the reader without scheduling any animation.
  if (ui.capabilities.plain) return runView(ui,()=>{
    const {title,time} = scenes[index];
    return h('column',{},
      h('text',{},fullscreen ? 'Labels hidden' : 'Horizon - '+title+' '+time),
      h('text',{},descriptions[index]),
      h('text',{},'Left/Right change scene. Space '+(paused ? 'resume (paused).' : 'pause.')),
      h('text',{},'H '+(fullscreen ? 'show' : 'hide')+' labels. Q or Esc quit.'));
  },{onKey({key},ctx) { if (handle(key)) ctx.exit(index); }});
  for (;;) {
    const {screen:s,cols:w,rows} = ui;
    const {title,time,palette} = scenes[index];
    const ink = hex('101224'), white = hex('f3f1ff'), muted = hex('9e9cba');
    s.hideCursor();
    s.clear({bg:ink});
    const strip = !fullscreen && rows >= 12 && w >= 36 ? 3 : 0;
    const height = 2*(rows-strip*2);
    const image = landscape(w,height,index,tick);
    for (let y = 0; y < height; y += 2)
      for (let x = 0; x < w; x++) s.set(x,strip+y/2,'▀',image[y][x],image[y+1][x]);
    if (strip) {
      const write = (x,y,text,fg) => s.put(x,y,text,{fg,bg:ink});
      write(3,1,'▲',palette[3]);
      write(6,1,'H O R I Z O N',white);
      write(w-8,1,time,white);
      if (w >= 50) write(w-18,1,paused ? 'PAUSED  /' : 'LOCAL   /',muted);
      write(3,rows-2,'0'+(index+1),palette[3]);
      write(6,rows-2,'/',muted);
      write(8,rows-2,title,white);
      for (let i = 0; i < 4; i++) write(w-14+3*i,rows-2,i === index ? '━━' : '──',i === index ? palette[3] : muted);
      if (w >= 62) s.center(rows-2,'←  Change scene  →',{fg:muted,bg:ink});
    }
    ui.flush();
    const key = await ui.key(paused ? undefined : 160);
    if (!key) { tick++; continue; }
    if (handle(key)) return index;
  }
}
