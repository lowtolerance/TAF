import { DEFAULT } from '../term/screen.js';
import { createSurface } from './composite.js';
import { surfacePainter } from './draw.js';
import { prepareFrame, preparedNarrow } from './surface.js';

const maxCells = 262144;
const positive = n => Number.isSafeInteger(n) && n>0;
const coordinate = n => Number.isInteger(n) && Math.abs(n)<=0x7fffffff;
const snapshot = frame => preparedNarrow(frame) ? frame : prepareFrame(frame);

function spriteList(sprites) {
  if (!Array.isArray(sprites) || sprites.length>256) throw RangeError('Expected at most 256 sprites');
  const result = [], ids = new Set();
  let total = 0;
  for (let i=0, count=sprites.length;i<count;i++) {
    const {id,x,y,frame,zIndex=0,mask,transparentSpaces=false,pointerEvents='auto'} = sprites[i];
    if (typeof id!=='string' || !id.length || id.length>64 || ids.has(id))
      throw TypeError('Expected unique sprite ids of 1 to 64 characters');
    ids.add(id);
    if (![x,y,zIndex].every(coordinate) || typeof transparentSpaces!=='boolean' ||
        !['auto','none'].includes(pointerEvents)) throw TypeError('Invalid sprite options');
    const size = frame.cols*frame.rows;
    if (!positive(size) || (total+=size)>maxCells) throw RangeError('Sprite cell budget exceeded');
    if (mask!==undefined && (!(mask instanceof Uint8Array) || mask.length!==size))
      throw RangeError('Expected one mask byte per sprite cell');
    result.push({id,x,y,zIndex,frame:snapshot(frame),mask:mask && new Uint8Array(mask),transparentSpaces,pointerEvents});
  }
  return result.sort((a,b)=>a.zIndex-b.zIndex);
}

function equal(a,b) {
  if (a===b) return true;
  if (!a || !b || a.length!==b.length) return false;
  for (let i=0;i<a.length;i++) if (a[i]!==b[i]) return false;
  return true;
}

// Compare paint slots in stable z order. Mutable art and masks can change
// in place, so compare their snapshots, never just the caller's object id.
function unchanged(a,b) {
  if (!a || !b || a.x!==b.x || a.y!==b.y || a.transparentSpaces!==b.transparentSpaces ||
      !equal(a.mask,b.mask)) return false;
  const f = a.frame, g = b.frame;
  return f===g || (f.cols===g.cols && f.rows===g.rows && equal(f.coverage,g.coverage) &&
    equal(f.ch,g.ch) && equal(f.fg,g.fg) && equal(f.bg,g.bg) && equal(f.at,g.at));
}

function regions(dirty,width) {
  const bands = [];
  for (let y=0;y<dirty.length;) {
    if (!dirty[y]) { y++; continue; }
    if (bands.length===64) return [{x:0,y:0,w:width,h:dirty.length}];
    const top = y;
    while (dirty[y]) y++;
    bands.push({x:0,y:top,w:width,h:y-top});
  }
  return bands;
}

export function createTilemap({cols,rows,tiles,cells,width,height}) {
  if (!positive(width) || !positive(height) || width*height>maxCells)
    throw RangeError('Invalid viewport surface dimensions');
  if (!positive(cols) || !positive(rows) || cols*rows>maxCells ||
      (cells!==undefined && cells?.length!==cols*rows)) throw RangeError('Invalid tile grid');
  if (!Array.isArray(tiles) || !tiles.length || tiles.length>256)
    throw RangeError('Expected 1 to 256 tiles');
  const {cols:tw,rows:th} = tiles[0];
  if (!positive(tw) || !positive(th) || tw*th*tiles.length>maxCells)
    throw RangeError('Tile cell budget exceeded');
  const art = [];
  for (let i=0, count=tiles.length;i<count;i++) {
    const tile = tiles[i];
    if (tile.cols!==tw || tile.rows!==th) throw RangeError('Expected equal tile dimensions');
    art.push({frame:snapshot(tile)});
  }
  function index(value) {
    if (!Number.isInteger(value) || value< -1 || value>=art.length) throw RangeError('Invalid tile index');
    return value;
  }
  const grid = new Int16Array(cols*rows).fill(-1);
  if (cells!==undefined) for (let i=0;i<grid.length;i++) grid[i] = index(cells[i]);
  const frame = createSurface(width,height);
  let blit = surfacePainter(frame);
  let dirty = new Uint8Array(height).fill(1);
  let left = 0, top = 0, previous = [];

  function resize(w,h) {
    if (w===width && h===height) return;
    frame.resize(w,h);
    blit = surfacePainter(frame);
    width = w;
    height = h;
    previous = [];
    dirty = new Uint8Array(height).fill(1);
  }

  function invalidate(x,y,w,h) {
    if (x<left+width && x+w>left && y<top+height && y+h>top)
      dirty.fill(1,Math.max(0,y-top),Math.min(height,y+h-top));
  }

  function set(col,row,tile) {
    if (!Number.isInteger(col) || !Number.isInteger(row) || col<0 || col>=cols || row<0 || row>=rows)
      throw RangeError('Invalid tile location');
    const i = row*cols+col;
    if (index(tile)===grid[i]) return;
    grid[i] = tile;
    invalidate(col*tw,row*th,tw,th);
  }

  // Complete rows let a newly uncovered pair cross a previous sprite edge.
  // The destination Screen still diffs individual cells at flush time.
  function repaint(start,end,sprites) {
    const from = start*width, to = end*width;
    frame.ch.fill(' ',from,to);
    frame.fg.fill(DEFAULT,from,to);
    frame.bg.fill(DEFAULT,from,to);
    frame.at.fill(0,from,to);
    frame.coverage.fill(0,from,to);
    const first = Math.max(0,Math.floor(left/tw)), last = Math.min(cols,Math.ceil((left+width)/tw));
    const bottom = Math.min(rows,Math.ceil((top+end)/th));
    for (let row=Math.max(0,Math.floor((top+start)/th));row<bottom;row++) {
      for (let col=first;col<last;col++) {
        const tile = grid[row*cols+col];
        if (tile!==-1) blit(art[tile],col*tw-left,row*th-top,start,end);
      }
    }
    for (const sprite of sprites) {
      const x = sprite.x-left, y = sprite.y-top;
      if (x<width && x+sprite.frame.cols>0 && y<end && y+sprite.frame.rows>start)
        blit(sprite,x,y,start,end);
    }
  }

  function paint({x=0,y=0,sprites=[]}={}) {
    if (!coordinate(x) || !coordinate(y)) throw RangeError('Invalid camera origin');
    const next = spriteList(sprites);
    if (left!==x || top!==y) dirty.fill(1);
    else for (let i=0;i<Math.max(next.length,previous.length);i++) {
      if (unchanged(previous[i],next[i])) continue;
      for (const s of [previous[i],next[i]]) if (s) invalidate(s.x,s.y,s.frame.cols,s.frame.rows);
    }
    left = x;
    top = y;
    const bands = regions(dirty,width);
    for (const band of bands) repaint(band.y,band.y+band.h,next);
    dirty.fill(0);
    previous = next;
    return bands;
  }

  function hitTest(x,y) {
    if (!Number.isInteger(x) || !Number.isInteger(y) || x<0 || y<0 || x>=width || y>=height) return;
    for (let i=previous.length-1;i>=0;i--) {
      const s = previous[i], dx = x+left-s.x, dy = y+top-s.y;
      if (s.pointerEvents!=='none' && dx>=0 && dy>=0 && dx<s.frame.cols && dy<s.frame.rows) return s.id;
    }
  }

  return {frame,set,resize,paint,hitTest};
}
