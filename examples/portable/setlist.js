// Generated JSX 3144b346654e5bf39abe0c4a4430ef3e98d91ed8dd7bf651f0e3b037d76ce9fa
import {createElement as h,runView} from '@lowtolerance/taf';
const bound=n=>Math.max(0,Math.min(9999,n));
function bar(value,max,width) {
  const n=Math.floor(Math.min(value,max)*width/max);
  return '█'.repeat(n)+'░'.repeat(width-n);
}
export default function portable(ui) {
  return runWithClock(ui,globalThis);
}
export function runWithClock(ui,clock) {
  const s=[1,false,0,2],ids=["add","next","undo","reset"];
  const items=[[3,7]];
  let previous;
  function commit(mount=false) {
    if (mount || previous[3] !== s[3]) { s[2] = s[3]; }
    previous=s.slice();
  }
  let redraw=()=>{},closed=false;
  const timers=[];
  function schedule(id,ms) {
    clock.clearTimeout(timers[id]);
    timers[id]=clock.setTimeout(()=>{
      if (closed) return;
      switch (id) {
        case 0: if (s[3]) { for (let j=1;j<s[3];j++) items[0][j-1] = items[0][j]; s[3]--; } s[1] = false; break;
      }
      commit(); redraw();
    },ms);
  }
  commit(true);
  function act(i,key) {
    if (i===0 && key==='enter') { if (s[3] < 5) { items[0][s[3]] = s[0]; s[3]++; } }
    if (i===0 && key==='left') { s[0] = bound(Number(s[0]) - Number(1)); }
    if (i===0 && key==='right') { s[0] = bound(Number(s[0]) + Number(1)); }
    if (i===1 && key==='enter') { s[1] = true; schedule(0,1000); }
    if (i===2 && key==='enter') { if (s[3]) { s[3]--; } }
    if (i===3 && key==='enter') { s[3] = 0; }
    commit();
  }
  return runView(ui,({cols,rows,invalidate})=>{ redraw=invalidate; return h('layer',{
    x:Math.max(0,Math.floor((cols-40)/2)),y:Math.max(0,Math.floor((rows-15)/2)),w:40,h:15},
    h('text',{"x":0,"y":0,"w":40,"h":1,"fg":14,"bg":0,"align":"center"},String("SET LIST   ")+String(s[2])+String(" / 5")),
    s[3]>0 ? h('text',{"x":0,"y":2,"w":40,"h":1,"fg":7,"bg":0,"align":"center"},String("")+String(bound(Number(0) + Number(1)))+String(". Song ")+String(items[0][0])+String("")) : null,
    s[3]>1 ? h('text',{"x":0,"y":3,"w":40,"h":1,"fg":7,"bg":0,"align":"center"},String("")+String(bound(Number(1) + Number(1)))+String(". Song ")+String(items[0][1])+String("")) : null,
    s[3]>2 ? h('text',{"x":0,"y":4,"w":40,"h":1,"fg":7,"bg":0,"align":"center"},String("")+String(bound(Number(2) + Number(1)))+String(". Song ")+String(items[0][2])+String("")) : null,
    s[3]>3 ? h('text',{"x":0,"y":5,"w":40,"h":1,"fg":7,"bg":0,"align":"center"},String("")+String(bound(Number(3) + Number(1)))+String(". Song ")+String(items[0][3])+String("")) : null,
    s[3]>4 ? h('text',{"x":0,"y":6,"w":40,"h":1,"fg":7,"bg":0,"align":"center"},String("")+String(bound(Number(4) + Number(1)))+String(". Song ")+String(items[0][4])+String("")) : null,
    h('button',{...{"x":0,"y":8,"w":40,"h":1,"fg":7,"bg":0,"id":"add","focusStyle":{"fg":0,"bg":14}},onActivate:()=>act(0,'enter')},String("Add song ")+String(s[0])+String("")),
    h('button',{...{"x":0,"y":9,"w":40,"h":1,"fg":7,"bg":0,"id":"next","focusStyle":{"fg":0,"bg":14}},onActivate:()=>act(1,'enter')},String((s[1] ? "Counting in..." : "Play next in 1 second"))),
    h('button',{...{"x":0,"y":10,"w":40,"h":1,"fg":7,"bg":0,"id":"undo","focusStyle":{"fg":0,"bg":14}},onActivate:()=>act(2,'enter')},String("Remove last")),
    h('button',{...{"x":0,"y":11,"w":40,"h":1,"fg":7,"bg":0,"id":"reset","focusStyle":{"fg":0,"bg":14}},onActivate:()=>act(3,'enter')},String("Clear"))
  ); },{pointer:true,initialFocus:ids[0],onKey({key},ctx) {
    if (key.name==='escape'||key.ch==='q') return ctx.exit();
    const i=ids.indexOf(ctx.focused);
    if (i<0) return;
    if (key.name==='down'||key.name==='up')
      ctx.focus(ids[(i+ids.length+(key.name==='down'?1:-1))%ids.length]);
    else act(i,key.name);
  }}).finally(()=>{
    closed=true;
    for (const timer of timers) clock.clearTimeout(timer);
  });
}
