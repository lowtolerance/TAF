// Browser and HTTP input must accept the same cells, including the last one.
export const maxCols = 240, maxRows = 80;

// A single in-flight HTTP request preserves event order. While it is in
// flight, combine adjacent key events into the server's bounded key batches.
export function inputQueue(current, send, failed) {
  let pending = [], running = false;
  const sameMove = (entry,session,data) => entry?.session === session && entry.data.type === 'mouse' &&
    entry.data.event.action === 'move' && entry.data.event.revision === data.event.revision;
  async function drain() {
    if (running) return;
    running = true;
    try {
      while (pending.length) {
        const {session, data} = pending.shift();
        if (session !== current()) continue;
        try { await send(session, data); }
        catch (error) { if (session === current()) failed(error); }
      }
    } finally { running = false; }
  }
  return data => {
    const session = current();
    if (!session) return;
    const tail = pending.at(-1);
    if (data.type === 'keys' && tail?.session === session && tail.data.type === 'keys' &&
        tail.data.keys.length + data.keys.length <= 128) {
      tail.data = {type:'keys',keys:[...tail.data.keys,...data.keys]};
    } else if (data.type === 'resize' && tail?.session === session && tail.data.type === 'resize') {
      // Keep only the latest consecutive dimensions. Never cross a key or pointer.
      tail.data = data;
    } else if (data.type === 'motion' && data.action === 'seek' && tail?.session === session &&
        tail.data.type === 'motion' && tail.data.action === 'seek' && tail.data.token === data.token) {
      tail.data = data;
    } else if (data.type==='touch' && data.event.phase==='move') {
      // At most one pending move per slot. Never cross a down, up or resize.
      for (let i=pending.length-1;i>=0;i--) {
        const prior=pending[i];
        if (prior.session!==session || prior.data.type!=='touch' || prior.data.event.phase!=='move') break;
        if (prior.data.event.id===data.event.id) { pending.splice(i,1); break; }
      }
      pending.push({session,data});
    } else if (data.type === 'mouse' && data.event.action === 'move' &&
        sameMove(tail,session,data) && sameMove(pending.at(-2),session,data)) {
      // Keep the first and latest positions so a return to origin still drags.
      tail.data = data;
    } else pending.push({session,data});
    void drain();
  };
}

// Pair a physical key-up with the original logical key even if Shift or
// keyboard layout changed. Never translate a lost focus into guessed releases.
export function actionKeys(visible,send) {
  const held=new Map();
  const emit=key=>send({type:'keys',keys:[key]});
  function cancel() {
    const actionRevision=visible()?.actionRevision;
    if (held.size && actionRevision) emit({name:'cancel',phase:'cancel',actionRevision});
    held.clear();
  }
  return {
    reset:()=>held.clear(),
    cancel,
    down(event,key) {
      const actionRevision=visible()?.actionRevision;
      if (!actionRevision || !event.code || key.ctrl || key.alt || key.shift ||
          ['tab','backtab','escape'].includes(key.name)) return emit(key);
      if (!held.has(event.code) && held.size>=128) cancel();
      const current=held.get(event.code);
      if (current && current.actionRevision===actionRevision) return emit(current);
      const press={...key,phase:'press',actionRevision};
      held.set(event.code,press);
      emit(press);
    },
    up(event) {
      const press=held.get(event.code);
      held.delete(event.code);
      if (!press || press.actionRevision!==visible()?.actionRevision) return;
      // A touch control and a physical key can hold the same logical key.
      for (const other of held.values()) if (other.actionRevision===press.actionRevision &&
          other.name===press.name && other.ch?.toLowerCase()===press.ch?.toLowerCase()) return;
      emit({...press,phase:'release'});
    },
  };
}

export function cellAt(canvas,event,frame) {
  // Invert paint's rounded device-pixel boundaries, including fractional
  // zoom. A click on the last pixel of one cell must not reach its neighbor.
  function cell(offset, size, pixels, count) {
    const pixel = Math.floor(offset*pixels/size);
    return Math.ceil((pixel+0.5)*count/pixels)-1;
  }
  const bounds = canvas.getBoundingClientRect();
  const col = cell(event.clientX-bounds.left,bounds.width,canvas.width,frame.cols);
  const row = cell(event.clientY-bounds.top,bounds.height,canvas.height,frame.rows);
  if (col>=0 && col<frame.cols && row>=0 && row<frame.rows) return {col,row};
}

// Use the grid actually visible on the canvas. A newer snapshot may be
// waiting for requestAnimationFrame, or the server may have restarted.
// Pass a signal to remove every listener when a page closes its session.
export function bindMouse(canvas, visible, send, {signal} = {}) {
  let held;
  function report(e, action) {
    const frame = visible();
    if (!frame?.pointerRevision) return;
    const point=cellAt(canvas,e,frame);
    if (!point) return;
    const {col,row}=point;
    const wheel = action === 'wheel';
    return {kind:'pointer', action, col, row, revision:frame.pointerRevision,
      button:wheel ? null : 0, deltaRows:wheel ? Math.sign(e.deltaY) : 0,
      shift:e.shiftKey, ctrl:e.ctrlKey, alt:e.altKey};
  }
  const reset = () => { held = undefined; };
  function cancel() {
    const frame = visible();
    if (held?.drag && frame?.pointerDrag && frame.pointerRevision)
      send({type:'mouse',event:{...held.last,action:'cancel',revision:frame.pointerRevision}});
    reset();
  }
  const listen = (target,type,listener,options) => target.addEventListener(type,listener,signal ? {...options,signal} : options);
  listen(canvas,'pointerdown',e => {
    if (!e.isPrimary || e.button !== 0 || (e.pointerType==='touch' && visible()?.multiTouch)) return;
    if (held && held.id !== e.pointerId) return;
    if (held) cancel();
    const event = report(e,'press');
    if (!event) return;
    e.preventDefault();
    canvas.focus({preventScroll:true});
    canvas.setPointerCapture(e.pointerId);
    held = {id:e.pointerId,drag:visible()?.pointerDrag,last:event};
    send({type:'mouse',event});
  });
  listen(canvas,'pointermove',e => {
    if (!held?.drag || held.id !== e.pointerId || !visible()?.pointerDrag) return;
    if (!(e.buttons & 1)) return cancel();
    const event = report(e,'move');
    if (!event || (held.last.col === event.col && held.last.row === event.row)) return;
    held.last = event;
    send({type:'mouse',event});
  });
  listen(canvas,'pointerup',e => {
    if (!held || held.id !== e.pointerId) return;
    // Use the visible frame for each report. Only the widget router can
    // determine whether a neighboring animation preserved the held part.
    const event = report(e,'release');
    if (e.button !== 0 || !event) return cancel();
    reset();
    send({type:'mouse',event});
  });
  for (const name of ['pointercancel','lostpointercapture']) {
    listen(canvas,name,e => { if (held?.id === e.pointerId) cancel(); });
  }
  listen(canvas,'blur',cancel);
  if (canvas.ownerDocument?.defaultView) listen(canvas.ownerDocument.defaultView,'blur',cancel);
  listen(canvas,'wheel',e => {
    if (!e.deltaY || e.ctrlKey) return; // Leave browser zoom alone.
    const event = report(e,'wheel');
    if (!event) return;
    e.preventDefault();
    send({type:'mouse',event});
  },{passive:false});
  return reset;
}

// Snapshots are complete, so only the newest one needs painting on the next
// display frame. Do not let an animation create a backlog of canvas paints.
export function frameScheduler(requestFrame, paint) {
  let scheduled = false;
  return () => {
    if (scheduled) return;
    scheduled = true;
    requestFrame(() => { scheduled = false; paint(); });
  };
}

// Compare against the last painted snapshot, even if several frames were
// coalesced. Style runs can start on a previous row and span many rows.
export function changedRows(before, after, blinkChanged) {
  const {cols,rows,ch,styles} = after;
  const dirty = new Uint8Array(rows);
  if (!before || before.cols !== cols || before.rows !== rows) return dirty.fill(1);
  let oldRun = 0, run = 0;
  for (let i=0; i<ch.length; i++) {
    if (before.styles[oldRun+1]?.[0] === i) oldRun++;
    if (styles[run+1]?.[0] === i) run++;
    const prev = before.styles[oldRun], next = styles[run];
    if (ch[i] !== before.ch[i] || prev[1] !== next[1] || prev[2] !== next[2] ||
        prev[3] !== next[3] || (blinkChanged && (next[3]&16))) dirty[Math.floor(i/cols)] = 1;
  }
  // Repaint the old underline even when it moves to another row or hides.
  if (before.cursor.visible) dirty[before.cursor.y] = 1;
  if (after.cursor.visible) dirty[after.cursor.y] = 1;
  return dirty;
}

// Half, quadrant and sextant blocks as the parts of a cell they fill, two across
// and two or three down. A font's own glyphs can leave gaps between cells.
const blocks = new Map([...' ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█'].map((glyph,mask) => [glyph,{down:2,mask}]).slice(1));
for (let mask=1, code=0x1fb00; mask<63; mask++) {
  // Unicode leaves out the two sextants that are the left and right half blocks.
  if (mask !== 21 && mask !== 42) blocks.set(String.fromCodePoint(code++),{down:3,mask});
}

// Eighth blocks as [left, top, right, bottom] fractions of a cell.
const eighths = new Map([['▔',[0,0,1,1/8]],['▕',[7/8,0,1,1]]]);
[...'▁▂▃▅▆▇'].forEach((glyph,i) => eighths.set(glyph,[0,1-(i < 3 ? i+1 : i+2)/8,1,1]));
[...'▉▊▋▍▎▏'].forEach((glyph,i) => eighths.set(glyph,[0,0,(i < 3 ? 7-i : 6-i)/8,1]));

// Rectangles [x,y,w,h] in whole device pixels, or undefined for any other glyph.
// Neighbouring parts share an exact boundary, so they never overlap or leave a seam.
export function blockRects(glyph,x,y,w,h) {
  const part = eighths.get(glyph);
  if (part) {
    // Keep the thinnest slice visible at any size.
    const [left,top,right,bottom] = part.map((n,i) => Math.round(n*(i%2 ? h : w)));
    const wide = Math.max(1,right-left), tall = Math.max(1,bottom-top);
    return [[x+Math.min(left,w-wide),y+Math.min(top,h-tall),wide,tall]];
  }
  const block = blocks.get(glyph);
  if (!block) return;
  const {down,mask} = block, mid = Math.round(w/2), rects = [];
  for (let row=0; row<down; row++) {
    const parts = mask>>(2*row)&3;
    if (!parts) continue;
    const top = Math.round(row*h/down), height = Math.round((row+1)*h/down)-top;
    const left = parts&1 ? 0 : mid, right = parts&2 ? w : mid;
    const above = rects.at(-1);
    if (above && above[0] === x+left && above[2] === right-left && above[1]+above[3] === y+top) above[3] += height;
    else rects.push([x+left,y+top,right-left,height]);
  }
  return rects;
}
