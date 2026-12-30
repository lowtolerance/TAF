// Generated JSX 758e1bdf2717a8fb0b8f1bf8ff0afba900a20d46d21c6b881a30483e0c2e7591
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
async function fetchJSON(spec,signal) {
  const [url,selector]=spec.split('|');
  const response=await fetch(url,{signal,redirect:'manual',credentials:'omit',
    headers:{Accept:'application/json','Accept-Encoding':'identity','User-Agent':'TAF-Embedded/14'}});
  try {
    if (response.status!==200) throw response.status;
    if (!/^application\/(?:[\w.+-]+\+)?json(?:\s*;|$)/i.test(response.headers.get('content-type')??'')||
        response.headers.has('content-encoding')||Number(response.headers.get('content-length'))>16384) throw 0;
    const bytes=new Uint8Array(16384);
    let length=0;
    for await (const chunk of response.body) {
      if (chunk.length>bytes.length-length) throw 0;
      bytes.set(chunk,length);
      length+=chunk.length;
    }
    const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes.subarray(0,length));
    let depth=0,quoted=false;
    for (let i=0;i<text.length;i++) {
      const c=text[i];
      if (quoted&&c==='\\') i++;
      else if (c==='"') quoted=!quoted;
      else if (!quoted&&(c==='{'||c==='[')) { if (++depth>12) throw 0; }
      else if (!quoted&&(c==='}'||c===']')) depth--;
    }
    let value=JSON.parse(text);
    if (selector.startsWith('@')) {
      const fields=[];
      for (const item of selector.slice(1).split(';')) {
        const [format,path]=item.split(':');
        const [kind,width,guard,row]=format.split(',');
        if (+guard>=0 && +fields[+guard]<=+row) { fields.push(''); continue; }
        let part=value;
        for (const key of path?path.split('.'):[]) {
          if (!part||typeof part!=='object'||!Object.hasOwn(part,key)||
              (Array.isArray(part)&&!/^\d+$/.test(key))) throw 0;
          part=part[key];
        }
        if (kind==='a'&&Array.isArray(part)) fields.push(String(Math.min(+width,part.length)));
        else if (kind==='t'&&typeof part==='string') {
          fields.push(part.slice(0,+width).replace(/[^\x20-\x7e]/g,'?'));
        } else if (kind==='d'&&Number.isFinite(part)) {
          const scale=10**width,units=Math.round(Math.abs(part)*scale);
          if (units>=10000*scale) throw 0;
          const fraction=+width?'.'+String(units%scale).padStart(+width,'0'):'';
          fields.push((part<0&&units?'-':'')+Math.floor(units/scale)+fraction);
        } else throw 0;
      }
      return fields;
    }
    for (const key of selector.split('.')) {
      if (!value||typeof value!=='object'||!Object.hasOwn(value,key)||
          (Array.isArray(value)&&!/^\d+$/.test(key))) throw 0;
      value=value[key];
    }
    if (typeof value==='boolean') return Number(value);
    if (!Number.isInteger(value)||value<0||value>9999) throw 0;
    return value;
  } finally {
    if (!response.bodyUsed) await response.body?.cancel();
  }
}
const transport=(path,signal)=>path.startsWith('https:')?fetchJSON(path,signal):fetchInt(path,signal);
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
  return runWithClock(ui,globalThis);
}
export function runWithClock(ui,clock,get=transport) {
  const s=[false,false],ids=["refresh"];
  let fields=Array(24).fill('');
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
      if (ok && id===0) {
        if (Array.isArray(value)) { fields=value; value=1; }
        else { ok=false; value=0; }
      }
      if (!Number.isInteger(value)||value<0||value>9999) { ok=false; value=0; }
      switch (id) {
        case 0: if (ok) { s[1] = false; } else { s[1] = true; } s[0] = false; break;
      }
      redraw();
    }
    promise.then(v=>finish(true,v),err=>finish(false,err));
  }
  function request(id,path) {
    const controller=new AbortController();
    const timeout=clock.setTimeout(()=>controller.abort(),path.startsWith('https:')?12000:3000);
    settle(id,Promise.resolve().then(()=>get(path,controller.signal)),()=>{
      clock.clearTimeout(timeout);
      controller.abort();
    });
  }
  function act(i,key) {
    if (i===0 && key==='enter') { s[0] = true; request(0,"https://api.open-meteo.com/v1/forecast?latitude=36.85&longitude=-75.98&current=temperature_2m&daily=temperature_2m_max&temperature_unit=fahrenheit&timezone=America/New_York|@t,32,-1,0:timezone;d,1,-1,0:current.temperature_2m;a,4,-1,0:daily.temperature_2m_max;d,1,2,0:daily.temperature_2m_max.0;d,1,2,1:daily.temperature_2m_max.1;d,1,2,2:daily.temperature_2m_max.2;d,1,2,3:daily.temperature_2m_max.3;a,9999,-1,0:daily.temperature_2m_max;d,4,-1,0:current.temperature_2m"); }
  }
  return runView(ui,({cols,rows,invalidate})=>{ redraw=invalidate; return h('layer',{
    x:Math.max(0,Math.floor((cols-40)/2)),y:Math.max(0,Math.floor((rows-15)/2)),w:40,h:15},
    h('text',{"x":0,"y":1,"w":40,"h":1,"fg":14,"bg":0,"align":"center"},String("VIRGINIA BEACH")),
    h('text',{"x":0,"y":3,"w":40,"h":1,"fg":7,"bg":0,"align":"center"},String(((fields[0]).replace("_",()=>" ").slice(0,40)).toUpperCase())),
    h('text',{"x":0,"y":4,"w":40,"h":1,"fg":7,"bg":0,"align":"center"},String("Now  ")+String(fields[1])+String(" F")),
    h('text',{"x":0,"y":6,"w":40,"h":1,"fg":7,"bg":0,"align":"center"},String("Daily highs")),
    Number(fields[2])>0 ? h('text',{"x":0,"y":7,"w":40,"h":1,"fg":7,"bg":0,"align":"center"},String("Day ")+String(bound(Number(0) + Number(1)))+String("   ")+String(fields[3])+String(" F")) : null,
    Number(fields[2])>1 ? h('text',{"x":0,"y":8,"w":40,"h":1,"fg":7,"bg":0,"align":"center"},String("Day ")+String(bound(Number(1) + Number(1)))+String("   ")+String(fields[4])+String(" F")) : null,
    Number(fields[2])>2 ? h('text',{"x":0,"y":9,"w":40,"h":1,"fg":7,"bg":0,"align":"center"},String("Day ")+String(bound(Number(2) + Number(1)))+String("   ")+String(fields[5])+String(" F")) : null,
    Number(fields[2])>3 ? h('text',{"x":0,"y":10,"w":40,"h":1,"fg":7,"bg":0,"align":"center"},String("Day ")+String(bound(Number(3) + Number(1)))+String("   ")+String(fields[6])+String(" F")) : null,
    h('text',{"x":0,"y":5,"w":40,"h":1,"fg":7,"bg":0,"align":"center"},String(((s[0] || (Number(fields[7]) === 0)) ? "" : (pvFixed(pvOp(pvOp(pvOp(Number(fields[8].replace('.','')),'-',(32*10000)),'*',(5*10000)),'/',(9*10000)),1)+" C").slice(0,40)))),
    h('button',{...{"x":0,"y":12,"w":40,"h":1,"fg":7,"bg":0,"id":"refresh","focusStyle":{"fg":0,"bg":14}},onActivate:()=>act(0,'enter')},String((s[0] ? "Updating..." : (s[1] ? "Unavailable - retry" : "Refresh")))),
    h('text',{"x":0,"y":14,"w":40,"h":1,"fg":7,"bg":0,"align":"center"},String("Weather data by Open-Meteo"))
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
