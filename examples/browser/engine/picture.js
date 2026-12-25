// Draws pixels with block characters. Each cell shows two colors, so for every
// cell this picks the split that loses the least.
const QUAD = [' ','▘','▝','▀','▖','▌','▞','▛','▗','▚','▐','▜','▄','▙','▟','█'];
const HALF = [0,3];
const ALL = [0,1,2,3,4,5,6,7];

// Area average into a small grid, composited over the page.
function shrink({data,cols,rows},w,h,under) {
  const out = new Float32Array(w*h*3);
  for (let y = 0; y < h; y++) {
    const y0 = y*rows/h, y1 = Math.max(y0+1e-6,(y+1)*rows/h);
    for (let x = 0; x < w; x++) {
      const x0 = x*cols/w, x1 = (x+1)*cols/w;
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let j = Math.floor(y0); j < y1 && j < rows; j++) {
        const wy = Math.min(j+1,y1)-Math.max(j,y0);
        for (let i = Math.floor(x0); i < x1 && i < cols; i++) {
          const k = (j*cols+i)*4, area = wy*(Math.min(i+1,x1)-Math.max(i,x0)), v = area*data[k+3]/255;
          r += data[k]*v; g += data[k+1]*v; b += data[k+2]*v; a += v; n += area;
        }
      }
      const o = (y*w+x)*3, rest = n ? 1-a/n : 1;
      out[o] = (n ? r/n : 0)+under[0]*rest;
      out[o+1] = (n ? g/n : 0)+under[1]*rest;
      out[o+2] = (n ? b/n : 0)+under[2]*rest;
    }
  }
  return out;
}

/** image: {data: RGBA bytes, cols, rows}. Returns cells in row order. */
export function fitPicture(image,w,h,under,blocks = 'quadrant') {
  const key = w+'x'+h+':'+under.slice(0,3)+blocks;
  image.fits ??= new Map();
  const known = image.fits.get(key);
  if (known) return known;
  const px = shrink(image,w*2,h*2,under), n = w*h;
  const ch = new Array(n), fg = new Int32Array(n), bg = new Int32Array(n);
  const masks = blocks === 'half' ? HALF : ALL;
  const color = (r,g,b)=>0x1000000|(Math.round(r)<<16)|(Math.round(g)<<8)|Math.round(b);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const at = [0,1,2*w,2*w+1].map(d=>((y*2)*2*w+x*2+d)*3);
    let best = Infinity, pick;
    for (const m of masks) {
      const a = [0,0,0], b = [0,0,0];
      let na = 0;
      for (let i = 0; i < 4; i++) {
        const on = m>>i&1, t = on ? a : b;
        na += on;
        for (let c = 0; c < 3; c++) t[c] += px[at[i]+c];
      }
      for (let c = 0; c < 3; c++) { if (na) a[c] /= na; b[c] /= 4-na; }
      let err = 0;
      for (let i = 0; i < 4; i++) {
        const t = m>>i&1 ? a : b;
        for (let c = 0; c < 3; c++) err += (px[at[i]+c]-t[c])**2*[.3,.55,.15][c];
      }
      if (err < best-1) { best = err; pick = [m,a,b,na]; }
    }
    const i = y*w+x, [m,a,b,na] = pick;
    ch[i] = QUAD[m];
    bg[i] = color(...b);
    fg[i] = na ? color(...a) : bg[i];
  }
  const out = {ch,fg,bg};
  if (image.fits.size > 3) image.fits.clear();
  image.fits.set(key,out);
  return out;
}
