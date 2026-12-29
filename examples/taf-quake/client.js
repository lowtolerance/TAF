import {startup} from './startup.js';
import {viewerDecoder} from './viewer-decoder.js';
import {presentation} from './frame-clock.js';
import {streamParser} from './media-writes.js';
import {decodePCM} from './pcm-codec.js';
import {decodePixels,readyLimit} from './web-pixels.js';
import {Terminal} from '@xterm/headless';
import {createPageAudio} from '../../packages/audio/src/web/page.js';
import {encodeFrame,paintCells} from '../../src/dev/web/painter.js';
import {actionKeys,frameScheduler} from '../../src/dev/web/responsive.js';
import {bindTouch,keyPad,rowKey} from '../../src/dev/web/touch.js';
import {createWebDisplay} from './web-display.js';
import {pcmStream} from './web-audio.js';
import {bindMouseLook} from './mouse.js';

const el=id=>document.getElementById(id);
const screen=el('screen'), image=el('image'), status=el('status');
const ctx=screen.getContext('2d',{alpha:false});
const lifetime=new AbortController(), {signal}=lifetime;
const layout={cols:80,rows:25,multiTouch:true,actionRevision:1};
const grid=()=>layout;
const term=new Terminal({cols:layout.cols,rows:layout.rows,scrollback:0,allowProposedApi:true});
screen.width=1280;
screen.height=800;

// Decode ordinary TAF terminal bytes, then use TAF's own cell painter for
// menus, partial-screen overlays and fallback video.
const paint=frameScheduler(requestAnimationFrame,()=>{
  if (signal.aborted) return;
  const {cols,rows}=layout;
  const buffer=term.buffer.active, ch=[],fg=[],bg=[],at=[];
  for(let y=0;y<rows;y++) {
    const line=buffer.getLine(y);
    for(let x=0;x<cols;x++) {
      const cell=line.getCell(x);
      ch.push(cell.getWidth() ? cell.getChars() || ' ' : '');
      fg.push(cell.isFgDefault() ? -1 : cell.getFgColor() | (cell.isFgRGB()?0x1000000:0));
      bg.push(cell.isBgDefault() ? -1 : cell.getBgColor() | (cell.isBgRGB()?0x1000000:0));
      at.push((cell.isBold()?1:0) | (cell.isInverse()?32:0));
    }
  }
  paintCells(ctx,encodeFrame({cols,rows,ch,fg,bg,at,cursor:{visible:false}}));
  loading.paint('lobby');
});
const overlay=createWebDisplay(image,{
  onPaint:()=>loading.paint('game'),
  grid,write:bytes=>term.write(bytes,paint),
  onError:()=>{status.textContent='Cannot decode image';},
});

// Per-tab local save capability. Keep it out of URLs and page content.
const ticket=location.hash.slice(1);
const embedded=/^tafquake-[a-f0-9]{32}$/.test(ticket);
if(embedded)history.replaceState(null,'',location.pathname);
const boardOrigin=location.hostname==='127.0.0.1'?'*':'https://nightlinebbs.com';
if(embedded)parent.postMessage({nightline:'quake-loaded'},boardOrigin);
const loading=startup(el('loading'),el('stage'),el('retry'),()=>{
  if(embedded) parent.postMessage({nightline:'quake-return'},boardOrigin);
  else location.reload();
});
if(embedded)el('retry').textContent='Back to Games';
const secret=embedded ? ticket : (sessionStorage.tafQuake ??= 'tafquake-'+crypto.randomUUID().replaceAll('-',''));
const socket=new WebSocket(location.origin.replace(/^http/,'ws')+location.pathname+'ws',secret);
socket.binaryType='arraybuffer';
function send(data) {
  if (socket.readyState===WebSocket.OPEN) socket.send(JSON.stringify({t:'x',d:data}));
}
const audio=createPageAudio({allow:['effects'],playbackSession:true});
let stream;
function silence() {
  send({name:'sound',enabled:false});
  stream?.stop();
  stream=undefined;
  el('sound').textContent='Enable sound';
}
el('sound').addEventListener('click',async()=>{
  if (audio.running && stream) return silence();
  if (await audio.start()) {
    stream=pcmStream(audio.service);
    send({name:'sound',enabled:true});
    el('sound').textContent='Mute';
  } else status.textContent='Audio unavailable. Try again.';
  screen.focus();
},{signal});
function hello(stream){
  performance.mark(stream?"taf-quake:http":"taf-quake:ws");
  socket.send(JSON.stringify({t:'hello',cols:80,rows:25,stream,reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches}));
  status.textContent='Connected';
  screen.focus();
}
socket.onopen=()=>{
  loading.connected();
  // WebKit can deliver only the beginning of an idle lobby response,
  // then buffer its tail indefinitely. Keep message boundaries on this path.
  const webkit=/AppleWebKit/.test(navigator.userAgent) && !/Chrome\//.test(navigator.userAgent);
  if(TAF_STREAM && !webkit)socket.send(JSON.stringify({t:'output'}));
  else hello(false);
};
async function openOutput(offer){
  // Fall back before hello if the browser has exhausted its HTTP slots.
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),900);
  const stop=()=>controller.abort();
  signal.addEventListener('abort',stop,{once:true});
  let reader;
  try {
    const response=await fetch('./output',{method:'POST',headers:{'X-TAF-Stream':offer,'X-TAF-Probe':'1'},signal:controller.signal});
    if(response.ok && response.body){
      const candidate=response.body.getReader();
      const {value}=await candidate.read();
      if(value?.length===1 && value[0]===1)reader=candidate;
      else controller.abort();
    }
  } catch {} finally {clearTimeout(timer);}
  if(signal.aborted)return;
  if(!reader){hello(false);return;}
  hello(true);
  const parse=streamParser(data=>{
    if(typeof data!=='string')socket.dispatchEvent(new CustomEvent('stream-packet',{detail:data}));
    receive(data);
  });
  try {
    for(;;){
      const {done,value}=await reader.read();
      if(done || signal.aborted)break;
      parse(value);
    }
  } catch {} finally {socket.close();}
}
// Deltas depend on the preceding accepted image. Bound the backlog and
// request an independent frame instead of painting against a stale reference.
const pending=[],ready=[];
let animation=0,due=0,period=1000/30;
function present(time) {
  animation=0;
  if(!ready.length) return;
  const next=presentation(time,due,period,ready.length);
  due=next.due;
  if(next.draw){ready.shift()(image);loading.paint('game');}
  if(ready.length) animation=requestAnimationFrame(present);
}
function enqueue(draw) {
  if(ready.length>=readyLimit) ready.shift();
  ready.push(draw);
  if(!animation) animation=requestAnimationFrame(present);
}
const decode=viewerDecoder(signal);
let decoding=false,generation=0,direct=false,waiting=false;
function invalidate() {
  generation++;
  cancelAnimationFrame(animation);
  animation=due=0;
  ready.length=0;
  pending.length=0;
}
function clearDirect() {
  invalidate();
  waiting=direct=false;
  overlay.clear();
  image.style.objectFit='';
}
function resync() {
  invalidate();
  waiting=true;
  send({name:'refresh'});
}
async function pixels(bytes) {
  if (bytes[0]===1) {
    if (bytes.length===1) return clearDirect();
    if (!direct) {overlay.clear();direct=true;}
    waiting=false;
    if(pending.length>=16) invalidate();
  } else {
    if (waiting) return;
    if (!direct || pending.length>=16) return resync();
  }
  pending.push(bytes);
  if (decoding) return;
  decoding=true;
  try {
    while(pending.length) {
      const current=generation, frame=pending.shift();
      try {
        const draw=await decodePixels(frame,decode);
        if (current===generation) enqueue(draw);
      } catch {
        if (current===generation) resync();
      }
    }
  } finally {decoding=false;}
}
socket.onmessage=event=>receive(event.data);
function receive(data){
  if (typeof data==='string') {
    const {message,mode,fps,offer,probe,elapsedMs}=JSON.parse(data);
    if(mode==='loading')return loading.progress(message,elapsedMs);
    if(mode==='lobby')loading.lobby();
    if(probe)return void socket.dispatchEvent(new CustomEvent('input-reply',{detail:probe}));
    if(offer)return void openOutput(offer);
    if(fps>=10 && fps<=60) period=1000/fps;
    status.textContent=message;
    if (mode) {
      controls(mode==='playing' ? movement : mode==='watching' ? viewing : choices);
      if (mode!=='playing' && document.pointerLockElement===screen) document.exitPointerLock();
    }
    return;
  }
  const bytes=new Uint8Array(data);
  if (bytes[0]===0 || bytes[0]===3) {
    try { stream?.push(decodePCM(bytes)); } catch { /* Packet-local audio fault. */ }
  }
  else if (bytes[0]===1 || bytes[0]===2) void pixels(bytes);
  else overlay.packet(bytes);
};
socket.onclose=()=>{
  lifetime.abort();
  clearDirect();
  silence();
  audio.close();
  term.dispose();
  status.textContent='Disconnected';
  loading.fail('Connection closed');
  if(embedded)return;
  const retry=document.createElement('button');
  retry.textContent='Reconnect';
  retry.onclick=()=>location.reload();
  el('pad').replaceChildren(retry);
};

function emit(message) {
  if (message.type==='keys') {
    for(const key of message.keys) send({...key,phase:key.phase??'tap'});
  } else if (message.type==='touch') send({name:'touch',...message.event});
}
const physical=actionKeys(grid,emit);
const pad=keyPad(physical,emit,()=>screen.focus(),signal);
const cancelTouches=bindTouch(screen,grid,emit,{signal});
const keys={ArrowLeft:'left',ArrowRight:'right',ArrowUp:'up',ArrowDown:'down',
  PageUp:'pageup',PageDown:'pagedown',Escape:'escape',Tab:'tab',Enter:'enter',F5:'f5',F9:'f9'};
window.addEventListener('keydown',event=>{
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  if (event.target.tagName==='BUTTON' && ['Enter',' '].includes(event.key)) return;
  const key=keys[event.key] ?? event.key.toLowerCase();
  if (!keys[event.key] && !/^[a-z1-8 ]$/.test(key)) return;
  event.preventDefault();
  if (!event.repeat) physical.down(event,rowKey(key));
},{signal});
window.addEventListener('keyup',event=>physical.up(event),{signal});
function blur() {
  pad.reset(); physical.reset(); cancelTouches();
  send({name:'blur'});
}
window.addEventListener('blur',blur,{signal});
document.addEventListener('visibilitychange',()=>{ if (document.hidden) { blur(); silence(); } },{signal});
window.addEventListener('pagehide',()=>socket.close(),{signal});
bindMouseLook(screen,({dx,dy,buttons})=>{
  const limit=n=>Math.max(-2048,Math.min(2048,Math.round(n)));
  send({name:'mouse',dx:limit(dx),dy:limit(dy),buttons});
},{signal});
screen.addEventListener('wheel',e=>{
  if (!e.ctrlKey) { e.preventDefault(); send({name:'enter',phase:'tap'}); }
},{signal,passive:false});

const choices=[['1','1'],['2','2'],['3','3'],['4','4'],['5','5'],['6','6'],
  ['b','Scores'],['s','Share'],['left','‹'],['right','›'],['w','Watch'],['p','PiP'],['f','Full'],['f5','Save'],['f9','Load'],['q','Quit']];
const movement=[['a','Left'],['w','Forward'],['s','Back'],['d','Right'],['space','Jump'],['f','Fire'],['enter','Weapon'],['tab','Scores'],['escape','Leave']];
const viewing=[['left','Previous'],['right','Next'],['p','PiP'],['f','Full'],['escape','Leave']];
const rows=new Map();
function controls(list) {
  if (rows.has(list)) return el('pad').replaceChildren(...rows.get(list));
  const buttons=list.map(([key,label])=>{
    const button=document.createElement('button');
    button.textContent=label;
    pad.bind(button,rowKey(key));
    return button;
  });
  const toggle=document.createElement('button');
  toggle.textContent=list===choices ? 'Controls' : 'Menu keys';
  toggle.onclick=()=>{blur();controls(list===choices?movement:choices);};
  rows.set(list,[...buttons,toggle]);
  el('pad').replaceChildren(...buttons,toggle);
}
controls(choices);
