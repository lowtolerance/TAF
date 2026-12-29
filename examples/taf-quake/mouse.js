// Optional browser host. Request pointer lock only on a user gesture.
// Forward reports through a channel scoped to this active caller and game.
export function bindMouseLook(canvas,send,{signal}={}) {
  const doc=canvas.ownerDocument, win=doc.defaultView;
  const life=new AbortController();
  const options={signal:life.signal};
  let active=false, dx=0, dy=0, buttons=0, pending;
  function flush() {
    if (pending!==undefined) win.cancelAnimationFrame(pending);
    pending=undefined;
    send({name:'mouse',dx,dy,buttons});
    dx=dy=0;
  }
  function release() {
    if (!active) return;
    active=false;
    dx=dy=buttons=0;
    flush();
  }
  function update(event) {
    if (!active) return;
    if (event.type==='mousemove') {
      dx+=event.movementX;
      dy+=event.movementY;
    }
    if (buttons!==event.buttons) {
      buttons=event.buttons;
      flush(); // preserve edges, even within one animation frame
    } else if (pending===undefined) pending=win.requestAnimationFrame(flush);
  }
  function close() {
    life.abort();
    signal?.removeEventListener('abort',close);
    release();
    if (doc.pointerLockElement===canvas) doc.exitPointerLock();
  }
  if (signal?.aborted || !canvas.requestPointerLock) return close;
  signal?.addEventListener('abort',close,{once:true});
  canvas.addEventListener('click',async event=>{
    if (active || event.pointerType==='touch' || event.sourceCapabilities?.firesTouchEvents) return;
    try {
      await canvas.requestPointerLock();
      if (life.signal.aborted && doc.pointerLockElement===canvas) doc.exitPointerLock();
    } catch { /* A denied request leaves ordinary drag controls available. */ }
  },options);
  doc.addEventListener('pointerlockchange',()=>{
    if (doc.pointerLockElement===canvas) active=true;
    else release();
  },options);
  win.addEventListener('blur',()=>{
    release();
    if (doc.pointerLockElement===canvas) doc.exitPointerLock();
  },options);
  for (const name of ['mousedown','mouseup','mousemove']) doc.addEventListener(name,update,options);
  canvas.addEventListener('contextmenu',e=>{ if (active) e.preventDefault(); },options);
  return close;
}
