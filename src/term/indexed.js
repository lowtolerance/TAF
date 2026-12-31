import {Encoder} from '../../packages/taf-indexed/index.mjs';
import {diagnosticSources, presentation} from '../session/presentation.js';
import {adaptiveDisplay} from './bitmap.js';
import {blocks,validFrame} from './raster-cells.js';

function indexed(frame) {
  const {width:w,height:h,palette,indices,pitch=w} = frame;
  return Number.isSafeInteger(w) && w>0 && w<=8192 && Number.isSafeInteger(h) && h>0 &&
    h<=8192 && w*h<=524288 && Number.isSafeInteger(pitch) && pitch>=w &&
    palette instanceof Uint8Array && palette.length===768 && indices instanceof Uint8Array &&
    indices.length >= pitch*(h-1)+w;
}

// Palette layout and gamma belong to the producer. Only the fallback loses precision.
function raster({width,height,pitch=width,palette,indices}) {
  const colors = new Uint16Array(256), pixels = new Uint16Array(width*height);
  for (let i=0,j=0;i<256;i++,j+=3)
    colors[i] = (palette[j]>>3)<<11 | (palette[j+1]>>2)<<5 | palette[j+2]>>3;
  for (let y=0,i=0;y<height;y++) for (let x=0;x<width;x++) pixels[i++] = colors[indices[y*pitch+x]];
  return {width,height,pixels};
}

// One exclusive surface per caller. A normal session flush, transfer, resize
// or competing surface invokes the same release hook as an explicit reset.
export function indexedDisplay(session,{request='text',id=732,maxBitmapBytes=1048576,motion=false}={}) {
  if (!diagnosticSources.has(session) || typeof motion!=='boolean') throw TypeError('Invalid indexed display');
  const output = presentation.get(session);
  const fallback = adaptiveDisplay(session,{request,id,maxBitmapBytes});
  const cleanup = Buffer.from('\x1b_Ga=d,d=I,q=2,i='+id+';\x1b\\');
  let encoder;
  const owner = {mode:'indexed',release() {
    if (output.bitmap!==owner) return;
    output.bitmap = encoder = undefined;
    session.screen.invalidate();
    session.control(cleanup);
  }};
  function release() {
    owner.release();
    fallback.release();
  }
  function eligible() {
    const c=output.graphics();
    return request==='auto' && c.indexedGraphics && !c.graphicsDisabled && !c.cells && !c.plain &&
      c.encoding==='utf8' && (c.color===256 || c.color==='truecolor');
  }
  function present(frame,description,hud,compact=false) {
    if (session.closed || session.transferring) return 'skipped';
    const source = frame && typeof frame==='object' && ('indices' in frame || 'palette' in frame);
    if (source ? !indexed(frame) : !validFrame(frame)) { release(); return 'skipped'; }
    const packed = source && frame.width===320 && frame.height===200 &&
      (frame.pitch ?? 320)===320 && frame.indices.length===64000;
    if (packed && request==='auto' && output.quality()==='slow') output.retryIndexed();
    const native = packed && eligible();
    if (native) {
      if (output.blocked()) return 'skipped';
      if (output.bitmap!==owner) {
        fallback.release();
        output.bitmap?.release(session);
      }
      if (session.bitmapReady && eligible()) {
        const first = output.bitmap!==owner;
        const next = first ? new Encoder({id,cols:session.cols,rows:session.rows,motion}) : encoder;
        const proposal = next.prepare(frame.palette,frame.indices);
        const prelude = first ? '\x1b[0m\x1b[2J\x1b[H' : '\x1b[H';
        const bytes = Buffer.from(prelude+proposal.wire,'ascii');
        if (bytes.length<=Math.min(maxBitmapBytes,output.indexedBudget()) && eligible() && session.bitmapReady) {
          // Install ownership before the write so synchronous resize and
          // transfer callbacks can retire the image during enqueue.
          output.bitmap = owner;
          encoder = next;
          if (!output.tryIndexed(bytes) || encoder!==next || output.bitmap!==owner) {
            owner.release();
            return 'skipped';
          }
          // A false transport write still accepted this entire ordered frame.
          proposal.commit();
          return 'indexed';
        }
      }
    }
    const retiring = output.bitmap===owner;
    owner.release();
    if (session.closed) return 'skipped';
    if (source) frame = raster(frame);
    if (retiring && output.blocked()) {
      // A queued delete must precede the replacement. Only the latest Screen
      // survives until drain, never an encoded stale frame.
      const caps = output.graphics();
      const measured=[caps.cellWidth,caps.cellHeight].every(n=>Number.isSafeInteger(n) && n>0 && n<=8192);
      blocks(session.screen,frame,measured?caps.cellWidth:8,measured?caps.cellHeight:16,caps,hud,compact,{});
      session.flush();
      return 'blocks';
    }
    return fallback.present(frame,description,hud,compact);
  }
  return {present,release,reset:release};
}
