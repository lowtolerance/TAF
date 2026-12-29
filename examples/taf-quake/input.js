// The bridge receives only key numbers for bindings the native host installed.
// In particular, console activation and arbitrary command strings stay local.
const bindings = new Map([
  ['w',119], ['a',97], ['s',115], ['d',100],
  ['up',128], ['down',129], ['left',130], ['right',131],
  ['pageup',150], ['pagedown',149], ['r',134], ['f',200],
  ['space',32], ['tab',9], ['enter',13],
  ...[...'12345678'].map(n=>[n,n.charCodeAt(0)]),
]);
const commands = new Map([['f5','save'], ['f9','load'], ['q','leave'], ['escape','leave']]);
export const touchKeys = [
  {label:'Left',key:'a'}, {label:'Forward',key:'w'}, {label:'Back',key:'s'},
  {label:'Right',key:'d'}, {label:'Jump',key:'space'}, {label:'Fire',key:'f'},
  {label:'Weapon',key:'enter'}, {label:'Scores',key:'tab'}, {label:'Leave',key:'escape'},
];
export const multiTouch = true;

const bounded = n => Math.min(2048, Math.max(-2048,n));
const validPoint = p => Number.isInteger(p.col) && p.col >= 0 && p.col < 300 &&
  Number.isInteger(p.row) && p.row >= 0 && p.row < 120;

// Drive tick at the simulation rate, independently of frame delivery. Each
// queued edge alternates the native button. Even a down/up pair received in
// one read gets one full step down. Never let repeats strand a held button.
export function createInput({press, look, action}) {
  const buttons = new Map(), heldCommands = new Set(), fingers = new Map();
  let drag, dx = 0, dy = 0;
  function change(key, source, phase) {
    let button = buttons.get(key);
    if (!button) {
      if (phase==='release' || phase==='cancel') return;
      button = {held:new Set(), down:false, edges:0};
      buttons.set(key,button);
    }
    const {held} = button;
    if (phase==='press') {
      const alreadyHeld = held.size;
      held.add(source);
      if (alreadyHeld) return;
      button.edges++;
    } else if (phase==='release' || phase==='cancel') {
      if (!held.delete(source) || held.size) return;
      // A cancelled click must not create a shot on the following tick.
      if (phase==='cancel' && button.edges) button.edges--;
      else button.edges++;
    } else if (!held.size) button.edges+=2;
    // Bound latency under floods. Shed pairs only, preserving final state.
    if (button.edges>8) button.edges-=2;
  }
  function move(x,y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    dx = bounded(dx+x);
    dy = bounded(dy+y);
  }
  function track(previous, point) {
    move((point.col-previous.col)*8,(point.row-previous.row)*16);
    previous.col=point.col;
    previous.row=point.row;
  }
  function pointer(event) {
    const {button,action} = event;
    if (action==='wheel') return change(13,'wheel','tap');
    if (button!==0 || !validPoint(event)) return;
    if (action==='press') {
      drag={col:event.col,row:event.row};
      if (!event.shift) change(200,'drag','press');
    } else if (drag) {
      if (action==='move' || action==='release') track(drag,event);
      if (action==='release' || action==='cancel') {
        change(200,'drag',action);
        drag=undefined;
      }
    }
  }
  function touch(event) {
    const {id,phase,col,row}=event;
    if (id!==0 && id!==1) return;
    const finger=fingers.get(id);
    if (!finger) {
      if (phase!=='down' || !validPoint(event)) return;
      const fire=fingers.size>0;
      fingers.set(id,{col,row,fire,moved:false});
      if (fire) change(200,id,'press');
      return;
    }
    if (phase!=='move' && phase!=='up' && phase!=='cancel') return;
    if (phase!=='cancel' && validPoint(event) && !finger.fire) {
      if (col!==finger.col || row!==finger.row) finger.moved=true;
      track(finger,event);
    }
    if (phase!=='move') {
      fingers.delete(id);
      if (finger.fire) change(200,id,phase==='cancel'?'cancel':'release');
      else if (phase==='up' && !finger.moved) change(200,id,'tap');
    }
  }
  function handle(event) {
    if (!event) return;
    if (event.kind==='pointer') return pointer(event);
    if (event.id!==undefined && event.phase!==undefined) return touch(event);
    if (event.name==='mouse' || event.type==='mouse') {
      move(event.dx,event.dy);
      if (Number.isInteger(event.buttons) && event.buttons>=0 && event.buttons<32) {
        change(200,'mouse',event.buttons & 1 ? 'press' : 'release');
        change(32,'mouse',event.buttons & 2 ? 'press' : 'release');
      }
      return;
    }
    const {name,phase='tap'}=event;
    if (phase==='cancel' || name==='resize' || name==='blur' || name==='cancel') return reset();
    if (!['tap','press','release'].includes(phase)) return;
    if (phase!=='release' && (event.ctrl || event.alt || event.meta || event.super)) return;
    const key=name==='char' ? (event.ch===' ' ? 'space' : typeof event.ch==='string' ? event.ch.toLowerCase() : undefined) : name;
    if (bindings.has(key)) return change(bindings.get(key),key,phase);
    if (!commands.has(key)) return;
    if (phase==='release') return heldCommands.delete(key);
    if (heldCommands.has(key)) return;
    if (phase==='press') heldCommands.add(key);
    action(commands.get(key));
  }
  function tick() {
    const x=Math.trunc(dx), y=Math.trunc(dy);
    if (x || y) {
      look(x,y);
      dx-=x;
      dy-=y;
    }
    for (const [key,button] of buttons) {
      if (button.edges) {
        button.edges--;
        button.down=!button.down;
        press(key,button.down);
      }
      if (!button.edges && !button.down) buttons.delete(key);
    }
  }
  function reset() {
    drag=undefined;
    dx=dy=0;
    fingers.clear();
    heldCommands.clear();
    for (const [key,button] of buttons) if (button.down) press(key,false);
    buttons.clear();
  }
  return {handle,tick,reset};
}

// Trusted host adapter only. The 1.6 public session.key() path omits pointer
// reports and physical phases. Keep the in-tree owner hooks here so games do
// not need another transport listener or their own terminal protocol parser.
import {presentation} from '../../src/session/presentation.js';
import {report} from '../../src/ui/actions.js';

export function openInput(session,input,{touch}={}) {
  const output = presentation.get(session);
  const phases = output?.keyPhases;
  session.signal.throwIfAborted();
  if (session.reading || session.transferring || phases?.revision || output?.mouse?.active)
    throw Error('Input already in use');
  const lifetime = new AbortController();
  const {signal} = lifetime;
  let revision=0, unsubscribe;
  const pointer=output?.mouse?.open(signal,()=>session.signal.throwIfAborted(),true);
  function present() {
    if (pointer) pointer.flush(++revision);
    else if (phases) session.flush();
  }
  function close() {
    if (signal.aborted) return;
    lifetime.abort();
    session.signal.removeEventListener('abort',close);
    phases?.open();
    input.reset();
    unsubscribe?.();
  }
  try {
    phases?.open({clear:input.reset});
    unsubscribe=touch?.subscribe(input.handle);
    session.signal.addEventListener('abort',close,{once:true});
    present();
    session.signal.throwIfAborted();
  } catch (error) {
    close();
    throw error;
  }
  async function read(ms,stop) {
    signal.throwIfAborted();
    const item=pointer ? await pointer.read(ms,stop)
      : await session.key(ms,stop ? AbortSignal.any([signal,stop]) : signal);
    if (!item || signal.aborted) return null;
    if (pointer && item.kind==='pointer') return item;
    const key=pointer ? item.key : item;
    if (key.name==='resize') present();
    const edge=key[report];
    if (!edge) return key;
    return edge.revision===phases?.revision ? {...key,phase:edge.phase} : null;
  }
  return {read,close};
}
