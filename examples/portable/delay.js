// Generated JSX b09b80201b159a4b0464d281cbdf605984801a1706b7d2fb2e68a6b01742bd58
import {createElement as h,runView} from '@lowtolerance/taf';
const bound=n=>Math.max(0,Math.min(9999,n));
function pvOp(a,op,b) {
  const x=BigInt(a),y=BigInt(b);
  let n=op==='+'?x+y:op==='-'?x-y:op==='*'?x*y:x*10000n;
  let d=op==='*'?10000n:op==='/'?y:1n;
  if (!d) return 0;
  const negative=(n<0n)!==(d<0n);
  if (n<0n) n=-n;
  if (d<0n) d=-d;
  const units=Number((n+d/2n)/d);
  return units?(negative?-1:1)*Math.min(99999999,units):0;
}
function pvFixed(value,digits) {
  const divisor=10**(4-digits);
  const units=Math.floor((Math.abs(value)+Math.floor(divisor/2))/divisor);
  const text=String(units).padStart(digits+1,'0');
  return (value<0&&units?'-':'')+(digits?text.slice(0,-digits)+'.'+text.slice(-digits):text);
}
function bar(value,max,width) {
  const n=Math.floor(Math.min(value,max)*width/max);
  return '█'.repeat(n)+'░'.repeat(width-n);
}
export default function portable(ui) {
  const s=[1200000,"quarter",10000],ids=["tempo","note"];
  function act(i,key) {
    if (i===0 && key==='enter') { s[0] = (120*10000); }
    if (i===0 && key==='left') { s[0] = ((s[0]>(30*10000)) ? pvOp(s[0],'-',(5000)) : s[0]); }
    if (i===0 && key==='right') { s[0] = ((s[0]<(300*10000)) ? pvOp(s[0],'+',(5000)) : s[0]); }
    if (i===1 && key==='enter') { s[1] = ((s[1]==="quarter") ? "dotted eighth" : "quarter"); s[2] = ((s[1]).startsWith("dotted") ? (7500) : (10000)); }
  }
  return runView(ui,({cols,rows})=>h('layer',{
    x:Math.max(0,Math.floor((cols-40)/2)),y:Math.max(0,Math.floor((rows-15)/2)),w:40,h:15},
    h('text',{"x":0,"y":1,"w":40,"h":1,"fg":14,"bg":0,"align":"center"},String("DELAY TIME")),
    h('text',{"x":0,"y":3,"w":40,"h":1,"fg":7,"bg":0,"align":"center"},String(((((s[1]).trim()).toUpperCase()+" NOTE").slice(0,40)).slice(0,24))),
    h('text',{"x":0,"y":5,"w":40,"h":1,"fg":7,"bg":0,"align":"center"},String("")+String(pvFixed(pvOp(pvOp(pvOp((60000000),'*',s[2]),'/',s[0]),'*',(10*10000)),2))+String(" ms")),
    h('button',{...{"x":0,"y":8,"w":40,"h":1,"fg":7,"bg":0,"id":"tempo","focusStyle":{"fg":0,"bg":14}},onActivate:()=>act(0,'enter')},String("Tempo  ")+String(pvFixed(s[0],1))+String(" BPM")),
    h('button',{...{"x":0,"y":10,"w":40,"h":1,"fg":7,"bg":0,"id":"note","focusStyle":{"fg":0,"bg":14}},onActivate:()=>act(1,'enter')},String("Switch subdivision"))
  ),{pointer:true,initialFocus:ids[0],onKey({key},ctx) {
    if (key.name==='escape'||key.ch==='q') return ctx.exit();
    const i=ids.indexOf(ctx.focused);
    if (i<0) return;
    if (key.name==='down'||key.name==='up')
      ctx.focus(ids[(i+ids.length+(key.name==='down'?1:-1))%ids.length]);
    else act(i,key.name);
  }});
}
