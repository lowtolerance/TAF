// A small pixel painting. Rasterize two vertical pixels into each CP437 cell
// once per viewport. The animation loop only selects finished frames.
import { prepareFrame } from '@lowtolerance/taf';
import { Screen, hex, lerpColor } from '@lowtolerance/taf/term/screen';

const night = ['090f32','253878','c66889','286994','091736','ffe2a7'].map(hex);
const dawn = ['5a417e','ee7167','ffd794','ce6782','232858','fff5ac'].map(hex);
const rock = hex('07132d'), slate = hex('282455'), foam = hex('66cbd8');
const lamp = hex('ffcf66'), white = hex('fffadd');

export function coast(cols, rows, sunrise) {
  const [top, middle, horizon, water, deep, sun] = sunrise ? dawn : night;
  const height = 2*rows, sea = 2*Math.round(rows*0.66);
  const moon = Math.round(cols*0.25), radius = Math.floor(sea*0.19);
  const center = Math.round(sea*(sunrise ? 0.67 : 0.35));
  const tower = Math.round(cols*0.78), lens = Math.floor(sea*0.31);
  const pixels = new Int32Array(cols*height);
  const put = (x,y,c) => {
    if (x>=0 && x<cols && y>=0 && y<height) pixels[y*cols+x] = c;
  };
  const line = (x,y,w,c) => { for (let i=0; i<w; i++) put(x+i,y,c); };
  let seed = 117;
  const random = max => {
    seed = (seed*16807)%2147483647;
    return Math.floor(max*seed/2147483647);
  };

  // A fixed seed makes stars and the water's reflections repeat on resize.
  for (let y=0; y<height; y++) {
    const t = y/sea;
    const base = y>=sea ? lerpColor(water,deep,Math.sqrt((y-sea)/(height-sea))) :
      t<0.6 ? lerpColor(top,middle,t/0.6) : lerpColor(middle,horizon,(t-0.6)/0.4);
    line(0,y,cols,base);
    if (y<sea) {
      if (!sunrise) for (let n=0; n<cols/45; n++) put(random(cols),y,lerpColor(base,sun,0.55));
      const dy = y-center;
      if (Math.abs(dy)<=radius) {
        const w = Math.round(Math.sqrt(radius*radius-dy*dy));
        line(moon-w,y,w*2+1,sun);
      }
    } else {
      for (let n=0; n<cols/6; n++) {
        const x = random(cols);
        const gleam = Math.abs(x-moon)<radius+random(5) || Math.abs(x-tower)<2;
        line(x,y,1+random(4),lerpColor(base,gleam ? sun : foam,gleam ? 0.65 : 0.18));
      }
    }
  }

  // Two ridges, a distant town, and the rocky point below the light.
  for (let x=0; x<cols; x++) {
    const ridge = 0.1+0.06*Math.sin(x/8)+0.036*Math.cos(x/3);
    const near = Math.max(0,Math.round(sea*(ridge-0.036)+random(2)));
    for (let y=sea-Math.round(sea*ridge)-2; y<sea; y++) {
      const distant = lerpColor(middle,slate,0.42);
      put(x,y,y>=sea-near ? slate : distant);
    }
    if (near && !random(4)) put(x,sea-1,lamp);
    const shore = Math.max(0,Math.round(sea*0.18-Math.abs(x-tower)*0.34+random(2)));
    for (let y=sea-shore; y<=sea && shore; y++) put(x,y,rock);
  }
  const width = sea>=20 ? 2 : 1;
  for (let y=lens+2; y<sea-1; y++) {
    const w = width+(y>sea*0.65 ? 1 : 0);
    const stripe = y>sea*0.48 && y<=sea*0.62;
    line(tower-w,y,2*w+1,stripe ? hex('ab2845') : hex('b9b7ca'));
    line(tower-w,y,w,stripe ? hex('ff644d') : white);
    put(tower+w,y,slate);
    if (y%5===0) put(tower,y,rock);
  }
  line(tower-width-2,lens+1,2*width+5,rock);
  line(tower-width-1,lens,2*width+3,rock);
  line(tower-width,lens,2*width+1,lamp);
  line(tower-width-1,lens-1,2*width+3,rock);
  line(tower-1,lens-2,3,rock);
  put(tower,lens-3,rock);
  put(tower,lens-4,lamp);

  // A rotating lens casts a widening wedge. The beam's progress is a frame
  // track, so pausing or seeking the vessel samples the same light and sea.
  return Array.from({length:9}, (_,phase) => {
    const image = new Screen(cols,rows);
    function pixel(x,y) {
      const c = pixels[y*cols+x], dx = tower-x;
      if (dx<=width+1 || y>=sea || c===rock || c===slate || c===sun) return c;
      const length = Math.round((phase/8)*tower);
      if (dx>length || Math.abs(y-lens)>dx*0.105) return c;
      return lerpColor(c,sun,(sunrise ? 0.48 : 0.8)*(1-dx/(tower*1.16)));
    }
    for (let y=0; y<rows; y++) for (let x=0; x<cols; x++) {
      const upper = pixel(x,2*y), lower = pixel(x,2*y+1);
      image.set(x,y,upper===lower ? '█' : '▀',upper,lower);
    }
    return prepareFrame(image);
  });
}
