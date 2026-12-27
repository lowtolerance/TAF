import {rowKey,touchKeys} from './touch.js';

// W3C standard button order. A nonstandard layout needs a host translation.
// Keep controller IDs, names, timestamps and the browser API out of the app.
const names=['south','east','west','north','leftBumper','rightBumper','leftTrigger','rightTrigger',
  'select','start','leftStick','rightStick','up','down','left','right'];
const defaults={left:'left',right:'right',up:'up',down:'down',south:'enter',east:'escape',
  west:'space',north:'tab',leftBumper:'pageup',rightBumper:'pagedown',start:'enter'};
export function gamepadMap(value) {
  if (value===true) return Object.freeze({...defaults});
  if (!value || typeof value!=='object'||Array.isArray(value)) return;
  const map={};
  for (const name of Object.keys(value)) {
    if (!names.includes(name)) return;
    const key=Object.getOwnPropertyDescriptor(value,name)?.value;
    if (!touchKeys([{key,label:name}])) return;
    map[name]=key;
  }
  if (Object.keys(map).length) return Object.freeze(map);
}

const clamp=n=>Number.isFinite(n)?Math.min(1,Math.max(-1,n)):0;
const axis=n=>Math.abs(clamp(n))<.18?0:clamp(n);
function sample(pad,was) {
  const [x,y,rx,ry]=[0,1,2,3].map(i=>axis(pad.axes?.[i]));
  const directions={left:-x,right:x,up:-y,down:y};
  const levels=names.map((name,i)=>{
    const b=pad.buttons?.[i];
    return Math.max(0,b?.pressed?1:clamp(b?.value),directions[name]??0);
  });
  const buttons=names.filter((name,i)=>levels[i]>=(was?.buttons.includes(name) ? .35 : .55));
  return Object.freeze({x,y,rx,ry,leftTrigger:Math.max(0,clamp(pad.buttons?.[6]?.value)),
    rightTrigger:Math.max(0,clamp(pad.buttons?.[7]?.value)),buttons:Object.freeze(buttons)});
}

// Read the first connected standard controller only while this canvas owns
// focus. The same key owner handles keyboard, touch and controller overlap.
export function bindGamepad(canvas,mapping,physical,visible,{signal}={}) {
  const map=gamepadMap(mapping);
  if (!map) return;
  const document=canvas.ownerDocument, window=document.defaultView;
  const listener=new AbortController(), options={signal:listener.signal};
  let state,index,frame,revision,closed=false,armed=true;
  const event=key=>({code:'controller:'+key});
  const keys=sample=>new Set(sample?.buttons.map(name=>map[name]).filter(Boolean));
  function release() {
    const held=keys(state);
    state=index=undefined;
    for (const key of held) physical.up(event(key));
  }
  function reset() {
    if (state?.buttons.length) armed=false;
    release();
  }
  function stop() {
    if (frame!==undefined) window.cancelAnimationFrame(frame);
    frame=undefined;
    reset();
  }
  function close() {
    if (closed) return;
    closed=true;
    stop();
    listener.abort();
    signal?.removeEventListener('abort',close);
  }
  function focused() {
    return !closed && !document.hidden && document.activeElement===canvas &&
      (!document.hasFocus||document.hasFocus());
  }
  function poll() {
    frame=undefined;
    if (!focused()) { reset(); return; }
    const view=visible();
    if (revision!==view?.actionRevision) { reset(); revision=view?.actionRevision; }
    let pad;
    try {
      if (view) pad=Array.from(window.navigator.getGamepads()).find(p=>p?.connected&&p.mapping==='standard');
    } catch { close(); return; }
    if (!pad) release();
    else {
      if (index!==pad.index) release();
      index=pad.index;
      const next=sample(pad,state);
      if (!next.buttons.length) armed=true;
      if (armed) {
        const before=keys(state),after=keys(next);
        state=next;
        for (const key of before) if (!after.has(key)) physical.up(event(key));
        for (const key of after) if (!before.has(key)) physical.down(event(key),rowKey(key));
      }
    }
    request();
  }
  function request() {
    if (frame===undefined && focused()) frame=window.requestAnimationFrame(poll);
  }
  if (signal?.aborted||typeof window.navigator?.getGamepads!=='function') return;
  signal?.addEventListener('abort',close,{once:true});
  for (const target of [canvas,window]) {
    target.addEventListener('focus',request,options);
    target.addEventListener('blur',stop,options);
  }
  document.addEventListener('visibilitychange',()=>document.hidden?stop():request(),options);
  window.addEventListener('pagehide',stop,options);
  window.addEventListener('pageshow',request,options);
  window.addEventListener('gamepaddisconnected',e=>{
    if (e.gamepad?.index===index) release();
  },options);
  request();
  return {close,reset,service:Object.freeze({get state(){return state;}})};
}
