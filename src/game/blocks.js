// Author in half-cells first. Only resolve the ink and paper when both
// samples are known, so either half can have a bright foreground on DOS.
import {createSurface} from '../ui/composite.js';

export function createBlockArt(cols,rows,palette,tier='ansi16') {
  if (!['ansi16','indexed256','truecolor'].includes(tier)) throw new RangeError('Expected a text tier');
  const frame=createSurface(cols,rows);
  const inks=new Map();
  for (const [key,[ansi,index,rgb,shadow=ansi&7]] of Object.entries(palette)) {
    if ([...key].length!==1 || key===' ' || [ansi,index,rgb,shadow].some((v,i)=>
      !Number.isInteger(v) || v<0 || v>[15,255,0xffffff,7][i])) throw new RangeError('Invalid swatch '+key);
    inks.set(key,{color:tier==='ansi16'?ansi:tier==='indexed256'?index:0x1000000|rgb,shadow});
  }
  const ink=key=>{
    const swatch=inks.get(key);
    if (!swatch) throw new RangeError('Unknown swatch '+key);
    return swatch;
  };
  const height=2*rows, raster=Array(cols*height).fill({color:0,shadow:0});
  function dot(x,y,key) {
    if (!Number.isInteger(x) || !Number.isInteger(y)) throw new RangeError('Expected integer coordinates');
    if (x>=0 && x<cols && y>=0 && y<height) raster[y*cols+x]=ink(key);
  }
  function rect(x,y,w,h,key) {
    if (![x,y,w,h].every(Number.isInteger)) throw new RangeError('Expected integer bounds');
    const left=Math.max(0,x),right=Math.min(cols,x+w),end=Math.min(height,y+h);
    if (right<=left) return;
    const c=ink(key);
    for (let j=Math.max(0,y);j<end;j++) raster.fill(c,j*cols+left,j*cols+right);
  }
  function stamp(x,y,lines) {
    for (const line of lines) {
      let i=x;
      for (const c of line) {
        if (c!==' ') dot(i,y,c);
        i++;
      }
      y++;
    }
  }
  function finish() {
    const classic=tier==='ansi16';
    for (let y=0;y<rows;y++) for (let x=0;x<cols;x++) {
      const i=y*cols*2+x,top=raster[i],bot=raster[i+cols];
      if (top.color===bot.color) frame.set(x,y,'█',top.color,0);
      else if (classic && bot.color>7 && top.color<8) frame.set(x,y,'▄',bot.color,top.color);
      else frame.set(x,y,'▀',top.color,classic?bot.shadow:bot.color);
    }
    return frame;
  }
  return {dot,rect,stamp,finish,color:key=>ink(key).color};
}
