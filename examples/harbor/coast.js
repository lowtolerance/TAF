// Paint the harbor at two samples per cell. Indexed clients get authored ramps
// for the same materials, with separate colors for silhouettes and distant land.
import { prepareFrame } from '@lowtolerance/taf';
import { blockPair } from '@lowtolerance/taf/ui/progressive';
import { Screen, hex, lerpColor } from '@lowtolerance/taf/term/screen';

const night = ['090f32','253878','c66889','286994','091736','ffe2a7'].map(hex);
const dawn = ['5a417e','ee7167','ffd794','ce6782','232858','fff5ac'].map(hex);
const ramps = {
  ansi16: [
    {sky:[0,0,4,4,4,4,5,5], sea:[6,4,4,0], light:[15,14,6,12]},
    {sky:[4,5,5,1,1,3,3,3], sea:[5,4,4,0], light:[15,11,7,9]},
  ],
  indexed256: [
    {sky:[17,17,18,18,19,61,97,132], sea:[31,24,23,17], light:[229,187,110,67]},
    {sky:[60,96,132,167,203,209,215,222], sea:[168,133,97,60], light:[230,229,223,216]},
  ],
};
// Stipple only uninterrupted strips. Shoreline silhouettes and fine details
// always retain their two independent samples.
const skyShades = [
  [['░',4,0],['▒',4,0],['▓',4,0],['░',12,4],['▒',12,4],['░',5,4],['▒',13,4],['░',13,5]],
  [['░',5,4],['▒',5,4],['▓',5,4],['░',9,5],['▒',9,1],['▓',9,1],['░',11,3],['▒',11,3]],
];
const sample = (r,t)=>r[Math.min(r.length-1,Math.floor(t*r.length))];

export function coast(cols,rows,sunrise,tier='ansi16') {
  const [top,middle,horizon,water,deep,sunRGB] = sunrise ? dawn : night;
  const ramp = ramps[tier]?.[Number(sunrise)];
  const color = (ink,index,rgb)=>tier==='ansi16' ? ink : tier==='indexed256' ? index : rgb;
  const sun = color(sunrise?11:15,230,sunRGB), lamp = color(11,221,hex('ffcf66'));
  const rock = color(0,16,hex('07132d')), slate = color(sunrise?4:0,17,hex('282455'));
  const far = color(sunrise?5:4,60,lerpColor(middle,hex('282455'),0.42));
  const height = 2*rows, sea = 2*Math.round(rows*0.66);
  const moon = Math.round(cols*0.25), radius = Math.floor(sea*0.19);
  const center = Math.round(sea*(sunrise ? 0.67 : 0.35));
  const tower = Math.round(cols*0.78), lens = Math.floor(sea*0.31);
  const pixels = new Int32Array(cols*height);
  // Color cannot identify the sky on a 16-color terminal. The rocks and the
  // darkest sky share an ink, but only the sky receives the rotating beam.
  const sky = new Uint8Array(cols*sea);
  const put = (x,y,c,lit=false) => {
    if (x<0 || x>=cols || y<0 || y>=height) return;
    const i=y*cols+x;
    pixels[i] = c;
    if (y<sea) sky[i]=Number(lit);
  };
  const line = (x,y,w,c,lit) => { for (let i=0; i<w; i++) put(x+i,y,c,lit); };
  let seed = 117;
  const random = max => {
    seed = (seed*16807)%2147483647;
    return Math.floor(max*seed/2147483647);
  };

  // A fixed seed keeps the stars, wisps and reflections repeatable on resize.
  for (let y=0; y<height; y++) {
    const t = y/sea;
    if (y<sea) {
      const base = ramp ? sample(ramp.sky,t) : t<0.6 ? lerpColor(top,middle,t/0.6) : lerpColor(middle,horizon,(t-0.6)/0.4);
      line(0,y,cols,base,true);
      if (!sunrise) for (let n=0; n<cols/45; n++) put(random(cols),y,color(7,153,lerpColor(base,sun,0.55)));
      if (y>sea*0.38 && y%3===1) {
        const cloud=color(sunrise?9:12,sunrise?216:103,lerpColor(base,sun,0.24));
        const x=random(cols-10);
        line(x,y,4+random(7),cloud,true);
        line(x+2,y-1,2+random(3),cloud,true);
      }
      const dy = y-center;
      if (Math.abs(dy)<=radius) {
        const w = Math.round(Math.sqrt(radius*radius-dy*dy));
        line(moon-w,y,w*2+1,sun);
      }
    } else {
      const depth=(y-sea)/(height-sea);
      const base=ramp ? sample(ramp.sea,depth) : lerpColor(water,deep,Math.sqrt(depth));
      line(0,y,cols,base);
      const ripple=color(sunrise?13:6,sunrise?175:67,lerpColor(base,hex('66cbd8'),0.24));
      for (let n=0; n<cols/7; n++) line(random(cols),y,1+random(4),ripple);
      if (y%2===0 || !random(3)) {
        const gleam=color(sunrise?11:14,sunrise?222:159,lerpColor(base,sun,0.75));
        const length=1+random(radius+3);
        line(moon-(length>>1)+random(5)-2,y,length,gleam);
        line(tower+random(4)-2,y,1+random(2),lamp);
      }
    }
  }

  // Ridge silhouettes, tiled roofs with lit windows, and the rocky point.
  for (let x=0; x<cols; x++) {
    const ridge = 0.1+0.06*Math.sin(x/8)+0.036*Math.cos(x/3);
    const near = Math.max(0,Math.round(sea*(ridge-0.036)+random(2)));
    for (let y=sea-Math.round(sea*ridge)-2; y<sea; y++) put(x,y,y>=sea-near ? slate : far);
  }
  for (let x=2; x<cols; x+=5+random(4)) {
    if (Math.abs(x-tower)<sea*0.43) continue;
    const roof=sea-2-random(Math.max(1,Math.floor(sea/9)));
    for (let y=roof;y<sea;y++) line(x,y,4,rock);
    line(x+1,roof-1,2,color(1,88,hex('8b314b')));
    put(x+1,sea-1,lamp);
    if (!random(3)) put(x+3,sea-1,color(9,208,hex('ff965a')));
  }
  for (let x=0; x<cols; x++) {
    const shore = Math.max(0,Math.round(sea*0.18-Math.abs(x-tower)*0.34+random(2)));
    for (let y=sea-shore; y<=sea && shore; y++) put(x,y,rock);
  }
  const width = sea>=20 ? 2 : 1;
  for (let y=lens+2; y<sea-1; y++) {
    const w = width+(y>sea*0.65 ? 1 : 0);
    const stripe = y>sea*0.48 && y<=sea*0.62;
    line(tower-w,y,2*w+1,stripe ? color(1,124,hex('ab2845')) : color(7,146,hex('b9b7ca')));
    line(tower-w,y,w,stripe ? color(9,203,hex('ff644d')) : color(15,230,hex('fffadd')));
    put(tower+w,y,slate);
    if (y%5===0) put(tower,y,rock);
  }
  line(tower-width-2,lens+1,2*width+5,rock);
  line(tower-width-1,lens,2*width+3,rock);
  line(tower-width,lens,2*width+1,lamp);
  line(tower-width-1,lens-1,2*width+3,rock);
  line(tower-1,lens-2,3,color(1,124,hex('ab2845')));
  put(tower,lens-3,rock);
  put(tower,lens-4,lamp);

  // Pausing or seeking the vessel samples the same light and sea.
  return Array.from({length:9}, (_,phase) => {
    const image = new Screen(cols,rows);
    const length = Math.round((phase/8)*tower);
    function pixel(x,y) {
      const i=y*cols+x, c=pixels[i], dx=tower-x;
      if (!sky[i] || dx<=width+1 || dx>length || Math.abs(y-lens)>dx*0.105) return c;
      return ramp ? sample(ramp.light,dx/tower) : lerpColor(c,sun,(sunrise ? 0.48 : 0.8)*(1-dx/(tower*1.16)));
    }
    for (let y=0; y<rows; y++) for (let x=0; x<cols; x++) {
      const upper = pixel(x,2*y), lower = pixel(x,2*y+1);
      if (tier==='ansi16') {
        const i=2*y*cols+x;
        if (sky[i] && sky[i+cols] && upper===lower) {
          if (upper!==pixels[i] && upper!==pixels[i+cols]) {
            const d=(tower-x)/tower;
            image.set(x,y,d<0.3 ? '▓' : d<0.65 ? '▒' : '░',sunrise ? 11 : 14,sunrise ? 5 : 4);
            continue;
          }
          if (upper===sample(ramp.sky,2*y/sea)) {
            image.set(x,y,...sample(skyShades[Number(sunrise)],2*y/sea));
            continue;
          }
        }
        if (2*y>sea && upper===lower && upper<8) {
          image.set(x,y,'░',upper===4 ? 12 : 4,upper);
          continue;
        }
        if (2*y<sea && (upper===7 || lower===7) && (sky[i] || sky[i+cols])) {
          const back=upper===7 ? lower : upper;
          if (back<8) { image.set(x,y,x%3 ? '∙' : '°',15,back); continue; }
        }
        const {ch,fg,bg}=blockPair(upper,lower,lower===11 ? 3 : lower&7);
        image.set(x,y,ch,fg,bg);
      } else image.set(x,y,upper===lower ? '█' : '▀',upper,lower);
    }
    return prepareFrame(image);
  });
}

// Only the open water gets a pixel layer. The lighthouse, boat, wake, seek
// rail and controls retain their native cells and their timeline positions.
export function reflections(cols,rows,sunrise) {
  const width=4*cols, height=8*rows, pixels=new Uint16Array(width*height);
  const [,,,water,deep,sun]=sunrise ? dawn : night;
  const foam=hex('66cbd8'), lamp=hex('ffcf66');
  for (let y=0;y<height;y++) {
    const t=y/height;
    const base=lerpColor(water,deep,Math.sqrt(t));
    const drift=0.018*Math.sin(y*1.7)+0.013*Math.sin(y*3.8);
    for (let x=0;x<width;x++) {
      const u=x/width+drift;
      const glint=Math.max(0,1-Math.abs(u-0.25)/(0.05+t*0.06));
      const beam=Math.max(0,1-Math.abs(u-0.78)/(0.02+t*0.04));
      const wave=Math.pow(0.5+0.5*Math.sin(0.12*x+2.9*y+2*Math.cos(0.08*x-y)),3);
      const c=lerpColor(base,glint ? sun : beam ? lamp : foam,(0.12+0.85*Math.max(glint,beam))*wave);
      pixels[y*width+x]=((c>>8)&0xf800)|((c>>5)&0x7e0)|((c>>3)&31);
    }
  }
  return {width,height,pixels};
}
