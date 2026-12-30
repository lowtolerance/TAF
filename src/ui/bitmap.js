import { DEFAULT, rgb } from '../term/screen.js';
import { createElement as h } from './node.js';

// Marks the Surface drawn by Bitmap. The view compares the painted cells
// with the marker, so a transition can never be mistaken for the image.
const source = Symbol('bitmap source');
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
function halfBlocks({pixels,width,height,pitch},cols,rows) {
  const size = cols*rows;
  const ch = new Array(size).fill(' ');
  const fg = new Int32Array(size).fill(DEFAULT), bg = new Int32Array(size).fill(DEFAULT);
  const fit = Math.min(cols/width,rows*2/height);
  const w = Math.max(1,Math.min(cols,Math.round(width*fit)));
  const v = Math.max(1,Math.min(rows*2,Math.round(height*fit)));
  const left = (cols-w)>>1, top = (rows*2-v)>>1;
  function sample(x,y) {
    const x0 = Math.floor(x*width/w), y0 = Math.floor(y*height/v);
    const x1 = Math.max(x0+1,Math.floor((x+1)*width/w));
    const y1 = Math.max(y0+1,Math.floor((y+1)*height/v));
    let r = 0, g = 0, b = 0;
    for (let j=y0;j<y1;j++) for (let i=j*pitch+x0,end=i+x1-x0;i<end;i++) {
      const p = pixels[i];
      r += p>>11;
      g += (p>>5)&63;
      b += p&31;
    }
    const n = (x1-x0)*(y1-y0);
    return rgb(Math.round(r*255/31/n),Math.round(g*255/63/n),Math.round(b*255/31/n));
  }
  for (let row=top>>1;row*2<top+v;row++) for (let x=0;x<w;x++) {
    const i = row*cols+left+x, y = row*2-top;
    const upper = y>=0 ? sample(x,y) : DEFAULT;
    const lower = y+1<v ? sample(x,y+1) : DEFAULT;
    // Keep the terminal's own paper in the background at an odd edge.
    const down = upper===DEFAULT;
    ch[i] = upper===lower ? '█' : down ? '▄' : '▀';
    fg[i] = down ? lower : upper;
    bg[i] = upper===lower || down ? DEFAULT : lower;
  }
  // The image's own box in cells. Half a row is possible at an odd edge.
  return {cells:{cols,rows,ch,fg,bg,at:new Uint8Array(size)},box:{x:left,y:top/2,w,h:v/2}};
}

const outer = ['x','y','w','h','minW','maxW','minH','maxH','shrink','priority','hidden','grow','center',
  'zIndex','responsive','disabled'];

/** Paint an RGB565 image. The host decides whether a caller sees its pixels. */
export function Bitmap({frame,children,...props}) {
  if (children !== undefined) throw TypeError('A bitmap cannot have children');
  const image = check(frame);
  const box = {};
  for (const name of outer) if (Object.hasOwn(props,name)) {
    box[name] = props[name];
    delete props[name];
  }
  return h('container',box,({cols,rows}) => {
    if (!cols || !rows) return null;
    const {cells,box:fit} = halfBlocks(image,cols,rows);
    return h('surface',{...props,grow:1,frame:cells,[source]:{frame,cells,fit}});
  });
}

// Effects belong to the cells. An image under any of them stays half blocks.
function untouched(node) {
  const marker = node.props[source];
  if (!marker || node.props.frame !== marker.cells || node.props.mask || node.props.transparentSpaces) return;
  for (let n=node;n;n=n.parent) {
    const {opacity=1,blend='normal',palette} = n.props;
    if (opacity !== 1 || blend !== 'normal' || palette) return;
  }
  return marker;
}

const empty = new Set(['row','column','stack','container','form','layer']);

// An exclusive image replaces the whole display. Allow it only if this frame
// would show nothing else: full screen, opaque, with no later visible paint.
export function exclusiveBitmap({nodes,paintNodes=nodes},{cols,rows}) {
  for (let i=paintNodes.length-1;i>=0;i--) {
    const node = paintNodes[i];
    if (!node.visible || empty.has(node.type)) continue;
    const marker = untouched(node), {area} = node;
    if (!marker || area.x || area.y || area.w !== cols || area.h !== rows ||
        area.left || area.top || area.right !== cols || area.bottom !== rows) return;
    return marker.frame;
  }
}

const maxRegions = 16;
/** Every image in this frame that a page could show as pixels, in paint order. */
export function visibleBitmaps({nodes,paintNodes=nodes}) {
  const images = [];
  for (const node of paintNodes) {
    const marker = node.visible && untouched(node), {area} = node;
    if (marker && area.left < area.right && area.top < area.bottom) images.push({marker,area:{...area}});
  }
  return images.slice(-maxRegions);
}

// Use the full allocation before clipping. A web cell can have any aspect
// ratio, and a pixel image need not end on a cell or half-cell boundary.
function pixelFit({frame:{width,height},cells:{cols,rows},fit},cell) {
  if (!(cell?.width > 0 && cell.height > 0)) return fit;
  const sx = cols*cell.width/width, sy = rows*cell.height/height;
  const scale = Math.min(sx,sy);
  // Games often divide both dimensions by one scale and round each to
  // whole source pixels. Absorb that rounding, capped at 1% for tiny art.
  if (Math.abs(sx-sy) <= scale*Math.min(.01,.5/width+.5/height))
    return {x:0,y:0,w:cols,h:rows};
  const w = sx <= sy ? cols : width*scale/cell.width;
  const h = sy <= sx ? rows : height*scale/cell.height;
  return {x:(cols-w)/2,y:(rows-h)/2,w,h};
}

/** Detach the pixels and list the cells that still show them. Whatever was
 * painted later, such as a label or a dialog, keeps its own cells. */
export function pixelRegions(images,screen,cell) {
  const regions = [];
  for (const {marker,area} of images) {
    const {frame,cells,fit:blocks} = marker;
    const fit = pixelFit(marker,cell);
    // Cover the union so a narrower pixel image can erase exposed blocks
    // and a wider one can fill formerly blank cells at the edges.
    const runs = [];
    const x0 = Math.max(area.left,area.x+Math.floor(Math.min(blocks.x,fit.x)));
    const x1 = Math.min(area.right,area.x+Math.ceil(Math.max(blocks.x+blocks.w,fit.x+fit.w)));
    const y0 = Math.max(area.top,area.y+Math.floor(Math.min(blocks.y,fit.y)));
    const y1 = Math.min(area.bottom,area.y+Math.ceil(Math.max(blocks.y+blocks.h,fit.y+fit.h)));
    for (let y=y0;y<y1;y++) {
      let from;
      for (let x=x0;x<=x1;x++) {
        const i = y*screen.cols+x, j = (y-area.y)*cells.cols+x-area.x;
        const same = x<x1 && screen.ch[i]===cells.ch[j] && screen.fg[i]===cells.fg[j] && screen.bg[i]===cells.bg[j] &&
          !screen.at[i] && !(screen.cursor.visible && screen.cursor.x===x && screen.cursor.y===y);
        if (same) from ??= x;
        else if (from !== undefined) { runs.push([y,from,x]); from = undefined; }
      }
    }
    if (!runs.length) continue;
    const {width,height,pitch=width} = frame, pixels = new Uint16Array(width*height);
    for (let y=0;y<height;y++) pixels.set(frame.pixels.subarray(y*pitch,y*pitch+width),y*width);
    regions.push({x:area.x+fit.x,y:area.y+fit.y,w:fit.w,h:fit.h,runs,width,height,pixels});
  }
  return regions;
}
