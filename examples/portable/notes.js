// Generated JSX 9698a3356d90a6820b7b16afcc7bb7893dd167236f809d3cbc8891a2d3b9dab6
import {createElement as h,runView} from '@lowtolerance/taf';
import {charWidth} from '@lowtolerance/taf/term/width';
function pvText(s,start=0,end=160) {
  let out='',i=0,bytes=0;
  for (const ch of s) {
    if (i>=end) break;
    if (i++<start) continue;
    const c=ch.codePointAt(0);
    bytes+=c<128?1:c<2048?2:c<65536?3:4;
    if (bytes>160) break;
    out+=ch;
  }
  return out;
}
function pvCase(s,upper) {
  return Array.from(s,ch=>{
    const b=ch.codePointAt(0)-(upper?32:0);
    return (b>=65&&b<=90)||(b>=192&&b<=214)||(b>=216&&b<=222)||
      (b>=913&&b<=929)||(b>=931&&b<=939)||(b>=1040&&b<=1071)
      ? String.fromCodePoint(b+(upper?0:32)):ch;
  }).join('');
}
function pvCompare(a,b) {
  const x=Array.from(a),y=Array.from(b);
  for (let i=0;i<Math.min(x.length,y.length);i++)
    if (x[i]!==y[i]) return x[i].codePointAt(0)-y[i].codePointAt(0);
  return x.length-y.length;
}
function pvLine(s,width,row) {
  let line=0,col=0,out='';
  for (let ch of s) {
    let n=charWidth(ch);
    if (n>width) { ch='?'; n=1; }
    if (col+n>width) { line++; col=0; }
    if (line>row) break;
    if (line===row && (n||col)) out+=ch;
    col+=n;
  }
  return out;
}
const bound=n=>Math.max(0,Math.min(9999,n));
function bar(value,max,width) {
  const n=Math.floor(Math.min(value,max)*width/max);
  return '█'.repeat(n)+'░'.repeat(width-n);
}
export default function portable(ui) {
  const s=["Café del Mar — clean intro, soft attack. Add the dotted eighth delay for verse 2. 東京 🎸"],ids=["upper","edit"];
  function act(i,key) {
    if (i===0 && key==='enter') { s[0] = pvCase(s[0],true); }
    if (i===1 && key==='enter') { s[0] = pvText(s[0]+" Écho"); }
  }
  return runView(ui,({cols,rows})=>h('layer',{
    x:Math.max(0,Math.floor((cols-40)/2)),y:Math.max(0,Math.floor((rows-15)/2)),w:40,h:15},
    h('text',{"x":0,"y":1,"w":40,"h":1,"fg":14,"bg":0,"align":"center"},pvLine(String("Répétition · 120 BPM"),40,0)),
    h('text',{"x":0,"y":3,"w":40,"h":1,"fg":7,"bg":0,"align":"start"},pvLine(String(s[0]),40,0)),
    h('text',{"x":0,"y":4,"w":40,"h":1,"fg":7,"bg":0,"align":"start"},pvLine(String(s[0]),40,1)),
    h('text',{"x":0,"y":5,"w":40,"h":1,"fg":7,"bg":0,"align":"start"},pvLine(String(s[0]),40,2)),
    h('text',{"x":0,"y":6,"w":40,"h":1,"fg":7,"bg":0,"align":"start"},pvLine(String(s[0]),40,3)),
    h('text',{"x":0,"y":8,"w":40,"h":1,"fg":7,"bg":0,"align":"center"},pvLine(String("Length  ")+String(Array.from(s[0]).length)+String(""),40,0)),
    h('button',{...{"x":0,"y":10,"w":40,"h":1,"fg":7,"bg":0,"id":"upper","focusStyle":{"fg":0,"bg":14}},onActivate:()=>act(0,'enter')},pvLine(String("Uppercase"),36,0)),
    h('button',{...{"x":0,"y":11,"w":40,"h":1,"fg":7,"bg":0,"id":"edit","focusStyle":{"fg":0,"bg":14}},onActivate:()=>act(1,'enter')},pvLine(String("Append Écho"),36,0))
  ),{pointer:true,initialFocus:ids[0],onKey({key},ctx) {
    if (key.name==='escape'||key.ch==='q') return ctx.exit();
    const i=ids.indexOf(ctx.focused);
    if (i<0) return;
    if (key.name==='down'||key.name==='up')
      ctx.focus(ids[(i+ids.length+(key.name==='down'?1:-1))%ids.length]);
    else act(i,key.name);
  }});
}
