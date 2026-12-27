// Two independent 32-bit lanes over the visible pixels. Applications reuse and
// mutate one frame, so neither its identity nor a retained reference can tell
// whether the display is current. Never keep a copy of the caller's image.
function digest({pixels,width,height,pitch=width}) {
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (let y=0;y<height;y++) for (let i=y*pitch,end=i+width;i<end;i++) {
    const p = pixels[i];
    a = Math.imul(a^p,0x01000193);
    b = Math.imul(b+p^b>>>15,0x85ebca6b);
  }
  return (a>>>0)+'/'+(b>>>0);
}

// Skip the encoder for a frame already on the display, and for one that this
// caller's limits have just rejected. The latter keeps its half-block text.
// Undefined means the writer filled first, so try this image again on drain.
export function bitmapOutput(session,surface,output) {
  const resolve = typeof surface === 'function' ? surface : undefined;
  let shown, rejected, signature;
  return frame => {
    const caps = output.graphics();
    const next = JSON.stringify([caps,output.bitmapBudget()]);
    if (next !== signature) {
      signature = next;
      shown = rejected = undefined;
      if (resolve) surface = resolve(caps);
      output.bitmap?.release(session);
    }
    if (!session.bitmapReady) return output.blocked() ? undefined : false;
    const key = [session.cols,session.rows,frame.width,frame.height,digest(frame)].join('/');
    if (output.bitmap && output.bitmap === shown?.owner && shown.key === key) return true;
    const {bitmap} = output;
    if (key !== rejected && bitmap && (bitmap.width !== frame.width || bitmap.height !== frame.height)) {
      bitmap.release(session);
      if (!session.closed && !session.bitmapReady) return;
    }
    if (key !== rejected && surface.present(session,frame,{clear:true})) {
      shown = {owner:output.bitmap,key};
      rejected = undefined;
      return true;
    }
    if (!session.closed) {
      rejected = key;
      output.bitmap?.release(session);
    }
    shown = undefined;
    return false;
  };
}
