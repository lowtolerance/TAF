// Paint TAF cells on a 2D canvas. The live preview and exported pages share
// this file, so a glyph, border or color can never look different in one.
import {blockRects,changedRows} from './responsive.js';

// A frame is already detached from the app. Encode changes of ink once per
// run, leaving one entry per cell (including empty wide continuations).
export function encodeFrame({cols,rows,ch,fg,bg,at,cursor,pointerRevision,pointerDrag,actionRevision,images}) {
  const styles = [];
  for (let i = 0; i < ch.length; i++) {
    if (!i || fg[i] !== fg[i-1] || bg[i] !== bg[i-1] || at[i] !== at[i-1])
      styles.push([i,fg[i],bg[i],at[i]]);
  }
  const snapshot = {type:'frame',cols,rows,ch,styles,cursor};
  if (actionRevision) snapshot.actionRevision = actionRevision;
  if (pointerRevision !== undefined) snapshot.pointerRevision = pointerRevision;
  if (pointerDrag) snapshot.pointerDrag = true;
  if (images?.length) snapshot.images = images;
  return snapshot;
}

const palette = ['#070811','#dc535c','#45ca79','#e8ae60','#5664d9','#bd6ed3','#28acbb','#d2d5e2',
  '#80849b','#ff7777','#6befab','#ffe98c','#8e96ff','#ef9dea','#6bf1f9','#ffffff'];
export const ansiPalette=Object.freeze(palette.slice());
const channel = [0,95,135,175,215,255];
for (let i=16; i<256; i++) {
  const j = i-16, v = 8 + 10*(i-232);
  palette.push('rgb('+(i<232 ? [channel[Math.floor(j/36)],channel[Math.floor(j/6)%6],channel[j%6]] : [v,v,v])+')');
}
const color = (n,base) => n < 0 ? base : n < 256 ? palette[n] : '#'+(n&0xffffff).toString(16).padStart(6,'0');
const paper = '#0e0f1a';

// A font's line glyphs can leave gaps when its aspect ratio differs from
// the grid. Draw TAF's border sets all the way to the adjoining cell.
const borders = new Map();
for (const [kind,set] of Object.entries({
  single:'┌┐└┘─│', double:'╔╗╚╝═║', heavy:'┏┓┗┛━┃', round:'╭╮╰╯',
})) [...set].forEach((glyph,index) => borders.set(glyph,{kind,index}));

function border(ctx,{kind,index},x,y,w,h,scale) {
  const weight = Math.max(1,Math.round(scale*(kind === 'heavy' ? 2 : 1)));
  const cx = x+Math.round((w-weight)/2)+weight/2, cy = y+Math.round((h-weight)/2)+weight/2;
  const right = index%2 === 0, bottom = index < 2;
  ctx.lineWidth = weight;
  ctx.strokeStyle = ctx.fillStyle;
  ctx.beginPath();
  for (const offset of kind === 'double' ? [-weight,weight] : [0]) {
    if (index === 4) {
      ctx.moveTo(x,cy+offset);
      ctx.lineTo(x+w,cy+offset);
    } else if (index === 5) {
      ctx.moveTo(cx+offset,y);
      ctx.lineTo(cx+offset,y+h);
    } else {
      const a = cx+(right ? offset : -offset), b = cy+(bottom ? offset : -offset);
      ctx.moveTo(right ? x+w : x,b);
      if (kind === 'round') ctx.quadraticCurveTo(a,b,a,b+(bottom ? 1 : -1)*w/2);
      else ctx.lineTo(a,b);
      ctx.lineTo(a,bottom ? y+h : y);
    }
  }
  ctx.stroke();
}

const placement = images => images?.length ? JSON.stringify(images.map(({x,y,w,h,runs})=>[x,y,w,h,runs])) : '';
// Pixels lie over their cells. If an image moves, resizes or uncovers a cell,
// repaint the rows it touched even though their characters are unchanged.
function uncover(before,frame,dirty) {
  if (!before || placement(before.images) === placement(frame.images)) return dirty;
  for (const {runs} of [...before.images ?? [],...frame.images ?? []])
    for (const [row] of runs) if (row < dirty.length) dirty[row] = 1;
  return dirty;
}

/** Draw RGB565 images over the cells that still show them. Call after every
 * paintCells. Returns the reusable source canvases for the next call. */
export function paintImages(ctx,{cols,rows,images=[]},buffers=[],create=(w,h)=>new OffscreenCanvas(w,h)) {
  const cw = ctx.canvas.width/cols, rh = ctx.canvas.height/rows;
  images.forEach(({x,y,w,h,runs,width,height,pixels},n)=>{
    let buffer = buffers[n];
    if (buffer?.canvas.width !== width || buffer.canvas.height !== height) {
      const canvas = create(width,height), source = canvas.getContext('2d');
      buffer = buffers[n] = {canvas,source,data:source.createImageData(width,height)};
    }
    const {data} = buffer.data;
    for (let i=0,j=0;i<pixels.length;i++,j+=4) {
      const p = pixels[i];
      data[j] = (p>>11)*255/31;
      data[j+1] = (p>>5&63)*255/63;
      data[j+2] = (p&31)*255/31;
      data[j+3] = 255;
    }
    buffer.source.putImageData(buffer.data,0,0);
    const left = Math.round(x*cw), top = Math.round(y*rh), right = Math.round((x+w)*cw), bottom = Math.round((y+h)*rh);
    ctx.save();
    ctx.beginPath();
    let exposed = false;
    for (const [row,from,to] of runs) {
      const a = Math.round(from*cw), b = Math.round(row*rh), c = Math.round(to*cw), d = Math.round((row+1)*rh);
      if (a<left || b<top || c>right || d>bottom) exposed = true;
      ctx.rect(a,b,c-a,d-b);
    }
    ctx.clip();
    // Letterboxing can expose the coarser half blocks painted underneath.
    // Clear only this image's runs, leaving later text and dialogs alone.
    if (exposed) {
      ctx.fillStyle = paper;
      ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height);
    }
    // Keep authored pixels square-edged when they grow. Average when they shrink.
    ctx.imageSmoothingEnabled = right-left < width;
    ctx.drawImage(buffer.canvas,left,top,right-left,bottom-top);
    ctx.restore();
  });
  buffers.length = images.length;
  return buffers;
}

// Lay out cells in device pixels so adjoining blocks share exact boundaries.
// Text stays data, even for a cell containing HTML or an escape character.
// The canvas must already have its device-pixel size. `before` is the last
// painted frame at this size, or undefined to repaint every row.
export function paintCells(ctx,frame,{before,blink = true,blinkChanged = false,dpr = 1} = {}) {
  const {cols,rows,ch,styles,cursor} = frame, {width,height} = ctx.canvas;
  const dirty = uncover(before,frame,changedRows(before,frame,blinkChanged));
  const cw = width/cols, rh = height/rows;
  const size = Math.max(1,Math.min(cw*1.63,rh*0.86));
  const fonts = Array.from({length:8},(_,i) => (i&1 ? 'bold ' : '')+(i&4 ? 'italic ' : '')+
    size+'px "DejaVu Sans Mono", Consolas, monospace');
  ctx.textBaseline='middle';
  ctx.textAlign='center';
  let run = 0, fg, bg, attr;
  for (let i=0; i<ch.length; i++) {
    if (styles[run]?.[0] === i) {
      const [,f,b,a] = styles[run++];
      attr = a;
      fg = color(f,'#e4e4f1'); bg = color(b,paper);
      if (attr&32) [fg,bg] = [bg,fg];
    }
    if (!dirty[Math.floor(i/cols)]) continue;
    const glyph = ch[i];
    if (!glyph) continue;
    const col = i%cols, row = Math.floor(i/cols), x = Math.round(col*cw), y = Math.round(row*rh);
    const w = Math.round((col+(ch[i+1] === '' ? 2 : 1))*cw)-x;
    const h = Math.round((row+1)*rh)-y;
    ctx.fillStyle = bg;
    ctx.fillRect(x,y,w,h);
    if (attr&16 && !blink) continue;
    ctx.fillStyle = fg;
    if (attr&2) ctx.globalAlpha = 0.54;
    const parts = blockRects(glyph,x,y,w,h);
    if (parts) {
      for (const part of parts) ctx.fillRect(...part);
    } else if (borders.has(glyph)) {
      border(ctx,borders.get(glyph),x,y,w,h,Math.min(cw/6,rh/10,dpr));
    } else if (glyph !== ' ') {
      ctx.font = fonts[attr&7];
      ctx.fillText(glyph,x+w/2,y+h/2+size*0.04,w);
    }
    if (attr&8) ctx.fillRect(x,y+h-2,w,Math.max(1,dpr));
    ctx.globalAlpha=1;
  }
  if (cursor.visible && blink) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(Math.round(cursor.x*cw),Math.round((cursor.y+1)*rh)-3*dpr,Math.ceil(cw),3*dpr);
  }
}
