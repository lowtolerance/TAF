import test from 'node:test';
import assert from 'node:assert/strict';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {TerminalSession} from '@lowtolerance/taf/session';
import {runApp} from '@lowtolerance/taf/runtime';
import {RATE,createNote} from '../examples/taut/string.js';
import {createBakery} from '../examples/taut/bakery.js';
import {createEngine,strings} from '../examples/taut/engine.js';
import taut from '../examples/taut/app.js';

async function play(options) {
  const note=await createNote({at:0.14,seconds:1,...options});
  try { return note.run(1e9).sound; } finally { note.free(); }
}
function level(sound,hz) { // Goertzel over a Hann window
  const c=2*Math.cos(2*Math.PI*hz/RATE); let a=0,b=0;
  for(let i=0;i<8192;i++) { const next=sound[i+500]*(0.5-0.5*Math.cos(2*Math.PI*i/8192))+c*a-b; b=a; a=next; }
  return Math.sqrt(Math.max(0,a*a+b*b-c*a*b));
}
function pitch(sound,near) {
  let best=0, at=0;
  for(let hz=near*0.94;hz<near*1.06;hz+=0.1) { const n=level(sound,hz); if(n>best) { best=n; at=hz; } }
  return at;
}

test('rigid-body strings sound at their written pitch, with harmonics',async()=>{
  for(const {name,hz} of strings) {
    const sound=await play({hz});
    const cents=1200*Math.log2(pitch(sound,hz)/hz);
    assert.ok(Math.abs(cents)<12,name+' is '+cents.toFixed(1)+' cents out');
    assert.ok(level(sound,hz*2)>level(sound,hz*1.5)*4,name+' has an octave partial');
  }
});

test('hung weight, marble and bar each change the motion and stay bounded',async()=>{
  const open=await play({hz:146.83});
  for(const kind of ['weight','marble','bar']) {
    const sound=await play({hz:146.83,prep:{kind,at:0.4}});
    assert.ok(sound.every(Number.isFinite));
    assert.ok(Math.max(...sound.map(Math.abs))<0.6,kind+' gains no energy');
    assert.ok(sound.some((n,i)=>Math.abs(n-open[i])>0.02),kind+' is audible');
  }
});

test('one clock carries a note from motion to sound',async()=>{
  const bakery=await createBakery({workers:false}), engine=createEngine(bakery);
  try {
    engine.pluck(3,0.14);
    while(bakery.pending) { bakery.idle(50); await new Promise(setImmediate); }
    const loud=samples=>samples.reduce((n,x)=>Math.max(n,Math.abs(x)),0);
    const slow=engine.time;
    engine.advance(100);
    assert.ok(Math.abs(engine.time-slow-RATE/2560)<1,'slowed 256 times');
    engine.swoop();
    engine.advance(2400);
    assert.equal(engine.rate,1);
    assert.ok(loud(engine.advance(100))>500);
  } finally { bakery.close(); }
});

test('the app runs on a text terminal and leaves cleanly',async()=>{
  const transport=new MemoryTransport({cells:true}), session=new TerminalSession(transport);
  try {
    const done=runApp(session,taut);
    await new Promise(resolve=>setTimeout(resolve,300));
    for(const ch of ['m','3',' ','1','q']) transport.send({name:'char',ch});
    await done;
  } finally { session.close(); }
});
