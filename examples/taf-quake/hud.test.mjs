import test from 'node:test';
import assert from 'node:assert/strict';
import {textHUD} from './hud.js';
import {parser} from './engine.js';
test('fit, alerts, persistent keys, crosshair and expiry',()=>{
  let time=0;
  const hud=textHUD(()=>time);
  const s={health:18,ammo:4,armor:10,weapon:1,items:1};
  hud.observe(s);
  hud.observe({...s,items:1|(1<<17)|(1<<22)});
  for(const cols of [20,40,80]){
    const out=[];
    const screen={cols,set(x,y,t){out.push([x,y,t]);},put(x,y,t,style){
      assert.ok(x+t.length<cols);out.push([x,y,t,style.fg]);
    }};
    hud.paint(screen,12,3);
    assert.ok(out.some(([x,y,t])=>x===cols/2 && y===6 && t==='+'));
    assert.equal(out[0][3],9);
    assert.equal(out.at(-1)[2],'Got Silver');
    if(cols===80)assert.match(out.map(a=>a[2]).join(''),/Shotgun Silver Quad/);
    time+=1500;out.length=0;hud.paint(screen,12);
    assert.ok(out.every(a=>a[1]!==0));
    time=0;
  }
});
test('status parser accepts fragmented legacy and extended packets only',()=>{
  for(const n of [24,32,60,59]){
    const buf=Buffer.alloc(n+5);buf[0]=84;buf.writeUInt32LE(n,1);
    let got;const feed=parser(200,(type,data)=>got=data.length);
    feed(buf.subarray(0,3));
    if(n===59)assert.throws(()=>feed(buf.subarray(3)),/Malformed/);
    else {feed(buf.subarray(3));assert.equal(got,n);}
  }
});
