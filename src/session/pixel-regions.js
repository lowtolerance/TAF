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
