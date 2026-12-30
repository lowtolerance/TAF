// Generated JSX 1b8adf2bbcebf7721c56885afd06fd70ab44703a29306e058485a2505d0d7add
import {createElement as h,runView} from '@lowtolerance/taf';
async function fetchInt(path,signal,port=8787) {
  const response=await fetch('http://127.0.0.1:'+port+path,{
    signal,redirect:'manual',headers:{'Accept-Encoding':'identity'}
  });
  const size=response.headers.get('content-length');
  if (response.status!==200||! /^[1-4]$/.test(size)||response.headers.has('content-encoding')) {
    await response.body?.cancel();
    throw response.status===200?0:response.status;
  }
  const body=await response.text();
  if (body.length!==Number(size)||!/^[0-9]+$/.test(body)) throw 0;
  return Number(body);
}
const bound=n=>Math.max(0,Math.min(9999,n));
function bar(value,max,width) {
  const n=Math.floor(Math.min(value,max)*width/max);
  return '█'.repeat(n)+'░'.repeat(width-n);
}
export default function portable(ui) {
  return runWithClock(ui,globalThis);
}
export function runWithClock(ui,clock,get=fetchInt) {
  const s=[0,false,false,0],ids=["sync","local"];
  let redraw=()=>{},closed=false;
  const timers=[];
  const pending=new Map();
  function settle(id,promise,abort=()=>{}) {
    pending.get(id)?.();
    pending.set(id,abort);
    function finish(ok,value) {
      if (closed||pending.get(id)!==abort) return;
      pending.delete(id);
      abort();
      if (!Number.isInteger(value)||value<0||value>9999) { ok=false; value=0; }
      switch (id) {
        case 0: if (ok) { s[0] = value; s[2] = false; s[3] = 0; } else { s[2] = true; s[3] = value; } s[1] = false; break;
        case 1: if (ok) {  } else {  } s[0] = value; s[2] = false; s[3] = 0; break;
      }
      redraw();
    }
    promise.then(v=>finish(true,v),err=>finish(false,err));
  }
  function request(id,path) {
    const controller=new AbortController();
    const timeout=clock.setTimeout(()=>controller.abort(),3000);
    settle(id,Promise.resolve().then(()=>get(path,controller.signal)),()=>{
      clock.clearTimeout(timeout);
      controller.abort();
    });
  }
  function act(i,key) {
    if (i===0 && key==='enter') { s[1] = true; request(0,"/tempo"); }
    if (i===1 && key==='enter') { settle(1,Promise.resolve(120)); }
  }
  return runView(ui,({cols,rows,invalidate})=>{ redraw=invalidate; return h('layer',{
    x:Math.max(0,Math.floor((cols-40)/2)),y:Math.max(0,Math.floor((rows-15)/2)),w:40,h:15},
    h('text',{"x":0,"y":1,"w":40,"h":1,"fg":14,"bg":0,"align":"center"},String("TEMPO SYNC")),
    h('text',{"x":0,"y":3,"w":40,"h":1,"fg":7,"bg":0,"align":"center"},String("Tempo   ")+String(s[0])+String(" BPM")),
    h('text',{"x":0,"y":5,"w":40,"h":1,"fg":7,"bg":0,"align":"center"},String((s[1] ? "Requesting..." : (s[2] ? "Unavailable" : "Ready")))),
    h('text',{"x":0,"y":6,"w":40,"h":1,"fg":7,"bg":0,"align":"center"},String("Error code   ")+String(s[3])+String("")),
    h('button',{...{"x":0,"y":8,"w":40,"h":1,"fg":7,"bg":0,"id":"sync","focusStyle":{"fg":0,"bg":14}},onActivate:()=>act(0,'enter')},String("Get tempo")),
    h('button',{...{"x":0,"y":10,"w":40,"h":1,"fg":7,"bg":0,"id":"local","focusStyle":{"fg":0,"bg":14}},onActivate:()=>act(1,'enter')},String("Use 120 BPM"))
  ); },{pointer:true,initialFocus:ids[0],onKey({key},ctx) {
    if (key.name==='escape'||key.ch==='q') return ctx.exit();
    const i=ids.indexOf(ctx.focused);
    if (i<0) return;
    if (key.name==='down'||key.name==='up')
      ctx.focus(ids[(i+ids.length+(key.name==='down'?1:-1))%ids.length]);
    else act(i,key.name);
  }}).finally(()=>{
    closed=true;
    for (const abort of pending.values()) abort();
    for (const timer of timers) clock.clearTimeout(timer);
  });
}
