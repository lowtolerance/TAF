// Generated JSX 3b1d7a1c598e124c5d09d44a120259aca920bb028346c68d3449300a2d1ec2d0
import {createElement as h,runView} from '@lowtolerance/taf';
const bound=n=>Math.max(0,Math.min(9999,n));
function bar(value,max,width) {
  const n=Math.floor(Math.min(value,max)*width/max);
  return '█'.repeat(n)+'░'.repeat(width-n);
}
export default function portable(ui) {
  const s=[0,0],ids=["home","away","reset"];
  function act(i,key) {
    if (i===0 && key==='enter') { s[0] = bound(Number(s[0]) + Number(1)); }
    if (i===0 && key==='left') { s[0] = bound(Number(s[0]) - Number(1)); }
    if (i===0 && key==='right') { s[0] = bound(Number(s[0]) + Number(1)); }
    if (i===1 && key==='enter') { s[1] = bound(Number(s[1]) + Number(1)); }
    if (i===1 && key==='left') { s[1] = bound(Number(s[1]) - Number(1)); }
    if (i===1 && key==='right') { s[1] = bound(Number(s[1]) + Number(1)); }
    if (i===2 && key==='enter') { s[0] = 0; s[1] = 0; }
  }
  return runView(ui,({cols,rows})=>h('layer',{
    x:Math.max(0,Math.floor((cols-40)/2)),y:Math.max(0,Math.floor((rows-15)/2)),w:40,h:15},
    h('text',{"x":0,"y":1,"w":40,"h":1,"fg":14,"bg":0,"align":"center"},String("SCOREKEEPER")),
    h('text',{"x":2,"y":3,"w":16,"h":1,"fg":11,"bg":0,"align":"center"},String("Home  ")+String(s[0])+String("")),
    h('text',{"x":22,"y":3,"w":16,"h":1,"fg":13,"bg":0,"align":"center"},String("Away  ")+String(s[1])+String("")),
    h('text',{"x":0,"y":5,"w":40,"h":1,"fg":10,"bg":0,"align":"center"},String(((s[0] === s[1]) ? "Tie" : ((s[0] > s[1]) ? "Home leads" : "Away leads")))),
    h('button',{...{"x":0,"y":7,"w":40,"h":1,"fg":7,"bg":0,"id":"home","focusStyle":{"fg":0,"bg":14}},onActivate:()=>act(0,'enter')},String("Home")),
    h('button',{...{"x":0,"y":8,"w":40,"h":1,"fg":7,"bg":0,"id":"away","focusStyle":{"fg":0,"bg":14}},onActivate:()=>act(1,'enter')},String("Away")),
    h('button',{...{"x":0,"y":10,"w":40,"h":1,"fg":7,"bg":0,"id":"reset","focusStyle":{"fg":0,"bg":14}},onActivate:()=>act(2,'enter')},String("New game")),
    h('text',{"x":0,"y":13,"w":40,"h":1,"fg":11,"bg":0,"align":"center"},String("Left -1    Right / Select +1"))
  ),{pointer:true,initialFocus:ids[0],onKey({key},ctx) {
    if (key.name==='escape'||key.ch==='q') return ctx.exit();
    const i=ids.indexOf(ctx.focused);
    if (i<0) return;
    if (key.name==='down'||key.name==='up')
      ctx.focus(ids[(i+ids.length+(key.name==='down'?1:-1))%ids.length]);
    else act(i,key.name);
  }});
}
