// The view through the windscreen. Two pixels per cell using half blocks.
// Distance comes from the song position, so a lamp passes on every beat.
import { Screen, hex, lerpColor } from '@lowtolerance/taf/term/screen';

// zenith, middle, horizon, hills, road, glow
const skies = [
  ['120b1c','3a1a3c','8c3548','1d1120','1a141c','ff9d6b'],
  ['0f0a1d','2a1748','6d2f63','170f22','17131d','ff8f7a'],
  ['1a0716','5a1430','c5422f','210c18','1d1318','ffc27a'],
  ['080a16','111c33','2b4a5e','0a1019','11151b','a7d8d0'],
  ['1c1838','6a4568','e58c62','2b1a30','241c25','ffe0a3'],
].map(colors => colors.map(hex));
const lamp = hex('ffd7a0'), post = hex('5b4552'), red = hex('ff3a2e'), white = hex('fff4e2'),
  paint = hex('d9cabf'), sign = hex('1f6b57'), rail = hex('4b3b47');
const shade0 = hex('0b080c'), shade1 = hex('0a070b'), car = [hex('1d1622'),hex('120d14')];
const rnd = n => { const v = Math.sin(n*127.1+11.7)*43758.55; return v-Math.floor(v); };

/** Draw into a cached Screen. `v` holds travelled rows and per-part energy. */
export function drive(frame, v) {
  const w = frame.cols, h = frame.rows*2;
  const px = new Int32Array(w*h);
  const [top,middle,low,hill,road,glow] = skies[v.sky].map((c,i) => lerpColor(skies[v.lastSky][i],c,v.blend));
  const horizon = Math.round(h*.5), cx = w*(.5+.045*Math.sin(v.travel*.021));
  let plate;
  const set = (x,y,c,a=1) => {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= w || y >= h || a <= 0) return;
    const i = y*w+x;
    px[i] = a >= 1 ? c : lerpColor(px[i],c,a);
  };

  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let c;
    if (y < horizon) {
      const t = y/horizon;
      c = t < .55 ? lerpColor(top,middle,t/.55) : lerpColor(middle,low,(t-.55)/.45);
      const near = 1-Math.hypot((x-cx)/(w*.42),(y-horizon)/(h*.42));
      if (near > 0) c = lerpColor(c,glow,near*(.22+.5*v.wall));
    } else {
      const t = (y-horizon)/(h-horizon);
      c = lerpColor(lerpColor(hill,shade1,.35),lerpColor(hill,low,.12),1-t);
    }
    px[y*w+x] = c;
  }
  // Stars twinkle on the decorative clock and flare with the lead.
  for (let i = 0; i < w*.4; i++) {
    const y = Math.floor(rnd(i+300)*horizon*.62);
    set(rnd(i)*w,y,white,(.1+.34*rnd(i+70)**2+.12*Math.sin(v.drift*1.7+i*2.4)+.4*v.lead*rnd(i+9))*(1-y/horizon));
  }
  // Two hill ranges slide at different speeds.
  for (let x = 0; x < w; x++) for (const [speed,size,shade] of [[.05,.3,.5],[.13,.17,.06]]) {
    const u = x+v.travel*speed+500;
    const peak = Math.abs(Math.sin(u*.053)*.55+Math.sin(u*.117+2)*.3+Math.sin(u*.29+1)*.15);
    const y0 = Math.round(horizon-1-peak*h*size);
    for (let y = y0; y < horizon; y++) set(x,y,lerpColor(hill,low,shade));
  }

  const half = z => w*.62/z, yAt = z => horizon+(h-horizon)/z;
  // Road surface, shoulder lines and centre dashes. One dash per eighth note.
  for (let y = horizon; y < h; y++) {
    const z = (h-horizon)/(y-horizon+.35), r = half(z);
    const world = z*3.1+v.travel, near = Math.min(1,1.6/z);
    for (let x = Math.max(0,Math.floor(cx-r)); x <= Math.min(w-1,cx+r); x++) {
      const beam = Math.max(0,1-Math.abs(x-cx)/r)*near;
      px[y*w+x] = lerpColor(lerpColor(road,shade0,1-near*.7),glow,.05+.15*beam*(1+v.bass));
    }
    // Join each edge to the row above, or a shallow angle reads as dots.
    const above = Math.max(0,half((h-horizon)/Math.max(.35,y-horizon-.65)));
    for (let q = Math.min(above,r-1)+1; q <= r+.01; q++) for (const s of [-1,1]) set(cx+s*q,y,paint,.22+.5*near);
    if (((world%4)+4)%4 < 1.7) for (let k = -Math.floor(r*.018); k <= r*.018; k++) set(cx+k,y,paint,.35+.6*near);
    if (((world%8)+8)%8 < .9) { set(cx-r*1.22,y,rail,.8); set(cx+r*1.22,y,rail,.8); }
  }
  // Street lamps every four rows, one beat apart, alternating sides.
  const first = Math.floor(v.travel/4);
  for (let k = 13; k >= 0; k--) {
    const post0 = first+k, z = (post0*4-v.travel)/3.1+1;
    if (z < .55) continue;
    const side = post0&1 ? 1 : -1, x = cx+side*half(z)*1.3, y = yAt(z), tall = h*.86/z, fade = Math.min(1,2.6/z);
    for (let q = 0; q < tall; q++) set(x,y-q,post,.35+.6*fade);
    const arm = Math.max(1,half(z)*.2);
    for (let q = 0; q <= arm; q++) set(x-side*q,y-tall,post,.4+.6*fade);
    const lx = x-side*arm, ly = y-tall, hot = z < 3 ? .75+.25*v.kick : .6;
    const halo = Math.min(7,3.6/z+.5);
    for (let dy = -halo; dy <= halo; dy++) for (let dx = -halo*1.3; dx <= halo*1.3; dx++) {
      const d = Math.hypot(dx/1.3,dy)/halo;
      if (d < 1) set(lx+dx,ly+dy,lamp,(1-d)**2*hot);
    }
    set(lx,ly,white,Math.min(1,.5+fade));
    for (let dx = -half(z)*.35; dx <= half(z)*.35; dx++) set(lx+dx,y,lamp,.34*fade*(1-Math.abs(dx)/(half(z)*.36)));
  }
  // Oncoming headlights answer the snare.
  if (v.snare > .04) {
    const z = 1.1+v.snare*7, y = yAt(z)-1, x = cx-half(z)*.55, gap = Math.max(1,half(z)*.09);
    for (const s of [-gap,gap]) { set(x+s,y,white,v.snare+.35); set(x+s*1.6,y,white,.3*v.snare); set(x+s,y+1,lamp,.4*v.snare); }
  }
  // An exit sign swings past as a section starts.
  if (v.sign < 1) {
    const z = 5.4-4.6*v.sign, sw = Math.max(2,Math.max(16,w*.2)/z), sh = Math.max(1,h*.36/z);
    const x = Math.min(w-sw-2,cx+half(z)*1.02), y = yAt(z)-h*.72/z;
    for (let dy = 0; dy < sh; dy++) for (let dx = -sw; dx < sw; dx++)
      set(x+dx,y+dy,sh >= 3 && (dy < 1 || dy >= sh-1 || dx < -sw+1 || dx >= sw-1) ? paint : sign,.94);
    plate = {x:Math.round(x),y:Math.floor((y+sh/2)/2),room:Math.floor(sw*2)-2,tall:sh};
  }
  // The car ahead. Its brake lights are the bass and kick.
  const cw = Math.max(3,Math.round(w*.05)), ch = Math.max(2,Math.round(h*.09));
  const carX = cx+w*.055+Math.sin(v.travel*.047)*w*.012, carY = yAt(2.7);
  for (let dy = 0; dy < ch; dy++) {
    const pinch = dy < ch*.4 ? 1 : 0;
    for (let dx = -cw+pinch; dx <= cw-pinch; dx++) set(carX+dx,carY-ch+dy,car[dy < ch*.4 ? 0 : 1]);
  }
  const brake = .45+.55*Math.max(v.kick,v.bass*.8), ry = carY-ch*.45;
  for (const s of [-1,1]) for (let q = 0; q < Math.max(1,cw*.42); q++) set(carX+s*(cw-q),ry,red,1);
  for (let dy = -3; dy <= 6; dy++) for (let dx = -cw*2.2; dx <= cw*2.2; dx++) {
    const d = Math.min(Math.hypot(dx-cw*.8,dy*1.4),Math.hypot(dx+cw*.8,dy*1.4))/(cw*1.25);
    if (d < 1) set(carX+dx,ry+dy,red,(1-d)**2*.62*brake);
  }

  for (let y = 0; y < frame.rows; y++) for (let x = 0; x < w; x++)
    frame.set(x,y,'▀',px[2*y*w+x],px[(2*y+1)*w+x]);
  // Once the sign is close enough to read, the section name is on it.
  if (plate && v.name && plate.room >= v.name.length && plate.tall >= 4) {
    const x = plate.x-(v.name.length>>1);
    if (x+v.name.length < w && plate.y >= 0) for (let i = 0; i < v.name.length; i++)
      frame.set(x+i,plate.y,v.name[i],white,sign,1);
  }
  return frame;
}

export const makeFrame = (w,h) => new Screen(w,h);
