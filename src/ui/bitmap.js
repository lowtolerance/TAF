import { rasterCells } from '../term/raster-cells.js';
import { bitmapTarget } from './components.js';
import { DEFAULT } from '../term/screen.js';
import { createElement as h } from './node.js';
import { bitmapSource as source } from '../session/bitmap-markers.js';

const positive = n => Number.isSafeInteger(n) && n > 0 && n <= 8192;

function check(frame) {
  const {pixels,width,height,pitch=width} = frame ?? {};
  if (!positive(width) || !positive(height) || width*height > 524288)
    throw RangeError('Expected a bitmap of at most 524288 pixels');
  if (!(pixels instanceof Uint16Array) || !Number.isSafeInteger(pitch) || pitch < width ||
      pixels.length < (height-1)*pitch + width) throw TypeError('Expected RGB565 scanlines');
  return {pixels,width,height,pitch};
}

// Average the source under each half cell when shrinking. Repeat the nearest
// pixel when growing. A cell is taken as twice as tall as it is wide.
function halfBlocks(image,cols,rows,target) {
  const {width,height}=image;
  const size = cols*rows;
  const ch = new Array(size).fill(' ');
  const fg = new Int32Array(size).fill(DEFAULT), bg = new Int32Array(size).fill(DEFAULT);
  const fit = Math.min(cols/width,rows*2/height);
  const w = Math.max(1,Math.min(cols,Math.round(width*fit)));
  const v = Math.max(1,Math.min(rows*2,Math.round(height*fit)));
  const left = (cols-w)>>1, top = (rows*2-v)>>1;
  rasterCells(image,w,v,top&1,{...target,linear:false,solid:true},(x,y,g,f,b)=>{
    const i=(y+(top>>1))*cols+left+x;
    ch[i]=g; fg[i]=f; bg[i]=b;
  });
  // The image's own box in cells. Half a row is possible at an odd edge.
  return {cells:{cols,rows,ch,fg,bg,at:new Uint8Array(size)},box:{x:left,y:top/2,w,h:v/2}};
}

const outer = ['x','y','w','h','minW','maxW','minH','maxH','shrink','priority','hidden','grow','center',
  'zIndex','responsive','disabled'];

/** Paint an RGB565 image. The host decides whether a caller sees its pixels. */
export function Bitmap({frame,children,...props}) {
  if (children !== undefined) throw TypeError('A bitmap cannot have children');
  const image = check(frame), target = bitmapTarget();
  const box = {};
  for (const name of outer) if (Object.hasOwn(props,name)) {
    box[name] = props[name];
    delete props[name];
  }
  return h('container',box,({cols,rows}) => {
    if (!cols || !rows) return null;
    const {cells,box:fit} = halfBlocks(image,cols,rows,target);
    return h('surface',{...props,grow:1,frame:cells,[source]:{frame,cells,fit}});
  });
}

export { exclusiveBitmap, visibleBitmaps } from '../session/bitmap-markers.js';
export { pixelRegions } from '../session/pixel-regions.js';
