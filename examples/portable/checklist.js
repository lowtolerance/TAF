// Generated JSX be49304815ccd2657686690b87ba7d54afe2bb697538d05c1aaa97d773b011e9
import {createElement as h,runView} from '@lowtolerance/taf';
const bound=n=>Math.max(0,Math.min(9999,n));
function bar(value,max,width) {
  const n=Math.floor(Math.min(value,max)*width/max);
  return '█'.repeat(n)+'░'.repeat(width-n);
}
export default function portable(ui) {
  const s=[false,false,false,false],ids=["tune","level","pedals","record","clear"];
  function act(i,key) {
    if (i===0 && key==='enter') { s[0] = (!s[0]); }
    if (i===1 && key==='enter') { s[1] = (!s[1]); }
    if (i===2 && key==='enter') { s[2] = (!s[2]); }
    if (i===3 && key==='enter') { s[3] = (!s[3]); }
    if (i===4 && key==='enter') { s[0] = false; s[1] = false; s[2] = false; s[3] = false; }
  }
  return runView(ui,({cols,rows})=>h('layer',{
    x:Math.max(0,Math.floor((cols-40)/2)),y:Math.max(0,Math.floor((rows-15)/2)),w:40,h:15},
    h('text',{"x":0,"y":1,"w":40,"h":1,"fg":14,"bg":0,"align":"center"},String("SOUND CHECK")),
    h('text',{"x":4,"y":3,"w":32,"h":1,"fg":11,"bg":0},bar(bound(Number(bound(Number(bound(Number(s[0]) + Number(s[1]))) + Number(s[2]))) + Number(s[3])),4,32)),
    h('button',{...{"x":0,"y":5,"w":40,"h":1,"fg":7,"bg":0,"id":"tune","focusStyle":{"fg":0,"bg":14}},onActivate:()=>act(0,'enter')},String((s[0] ? "Done   Tune guitar" : "Open   Tune guitar"))),
    h('button',{...{"x":0,"y":6,"w":40,"h":1,"fg":7,"bg":0,"id":"level","focusStyle":{"fg":0,"bg":14}},onActivate:()=>act(1,'enter')},String((s[1] ? "Done   Set input gain" : "Open   Set input gain"))),
    h('button',{...{"x":0,"y":7,"w":40,"h":1,"fg":7,"bg":0,"id":"pedals","focusStyle":{"fg":0,"bg":14}},onActivate:()=>act(2,'enter')},String((s[2] ? "Done   Check effects" : "Open   Check effects"))),
    h('button',{...{"x":0,"y":8,"w":40,"h":1,"fg":7,"bg":0,"id":"record","focusStyle":{"fg":0,"bg":14}},onActivate:()=>act(3,'enter')},String((s[3] ? "Done   Arm recorder" : "Open   Arm recorder"))),
    h('text',{"x":0,"y":10,"w":40,"h":1,"fg":10,"bg":0,"align":"center"},String(((((s[0] && s[1]) && s[2]) && s[3]) ? "Ready to play" : "Select toggles a task"))),
    h('button',{...{"x":0,"y":12,"w":40,"h":1,"fg":14,"bg":0,"id":"clear","focusStyle":{"fg":0,"bg":14}},onActivate:()=>act(4,'enter')},String("Start over"))
  ),{pointer:true,initialFocus:ids[0],onKey({key},ctx) {
    if (key.name==='escape'||key.ch==='q') return ctx.exit();
    const i=ids.indexOf(ctx.focused);
    if (i<0) return;
    if (key.name==='down'||key.name==='up')
      ctx.focus(ids[(i+ids.length+(key.name==='down'?1:-1))%ids.length]);
    else act(i,key.name);
  }});
}
