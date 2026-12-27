// Browser-safe and shared by the ANSI fallback. No scripts, paths or arbitrary
// glyphs cross the wire. Coordinates are zero-based terminal cells.
function integer(n,min,max) {
  return Number.isInteger(n) && n>=min && n<=max;
}
export function effectPacket(spec,cols,rows) {
  const {kind,x,y,radius=4,ms=600}=spec ?? {};
  if (!['burst','ring'].includes(kind) || !integer(cols,1,300) || !integer(rows,1,120) ||
      !integer(x,0,cols-1) || !integer(y,0,rows-1) || !integer(radius,1,12) || !integer(ms,100,1500))
    throw RangeError('Invalid cell effect');
  return Object.freeze({t:'fx',v:1,kind,x,y,radius,ms,cols,rows});
}

export function effectCells(packet,elapsed) {
  const {kind,x,y,radius,ms,cols,rows}=effectPacket(packet,packet.cols,packet.rows);
  if (!(elapsed>=0 && elapsed<ms)) return [];
  const progress=elapsed/ms;
  const distance=radius*(1-(1-progress)**2);
  const ch=progress<0.25?'*':progress<0.7?'+':'.';
  const cells=new Map();
  const count=kind==='burst'?12:Math.max(8,Math.ceil(distance*9));
  for (let i=0;i<count;i++) {
    const a=2*Math.PI*i/count;
    const r=kind==='burst' && i%2 ? distance*0.62 : distance;
    const col=x+Math.round(Math.cos(a)*r*2), row=y+Math.round(Math.sin(a)*r);
    if (integer(col,0,cols-1) && integer(row,0,rows-1))
      cells.set(row*cols+col,{x:col,y:row,ch});
  }
  return [...cells.values()];
}

// One transient overlay per viewport. New effects replace old ones. The host
// keeps the underlying screen intact and clears the overlay on disconnect.
export function effectPlayer({size,paint,reduced=()=>false,clock=globalThis}) {
  let pending,epoch=0;
  function clear() {
    epoch++;
    if (pending!==undefined) clock.cancelAnimationFrame(pending);
    pending=undefined;
    paint([]);
  }
  function receive(text) {
    if (typeof text!=='string' || text.length>160) return false;
    let packet;
    try {
      const p=JSON.parse(text);
      if (p.t!=='fx' || p.v!==1) return false;
      packet=effectPacket(p,p.cols,p.rows);
    } catch { return false; }
    const current=()=>{
      const {cols,rows}=size();
      return !reduced() && cols===packet.cols && rows===packet.rows;
    };
    if (!current()) { clear(); return false; }
    clear();
    const run=epoch;
    let start;
    function tick(now) {
      if (run!==epoch) return;
      pending=undefined;
      start ??= now;
      if (!current() || now-start>=packet.ms) return clear();
      paint(effectCells(packet,now-start));
      if (run===epoch) pending=clock.requestAnimationFrame(tick);
    }
    pending=clock.requestAnimationFrame(tick);
    return true;
  }
  return Object.freeze({receive,clear});
}
