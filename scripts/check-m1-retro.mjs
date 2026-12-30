// Migration fixture for the pinned TAF-Retro CHIP-8 core and its button-test
// cartridge. Exercise the real frame API in a view without modifying Retro.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createElement as h,runView} from '@lowtolerance/taf';
import {createAudio} from '@lowtolerance/taf/audio';
import {assertCleanCapture,captureApp} from '@lowtolerance/taf/testing';

const path=file=>resolve(process.argv[2],file);
const {Core,PAD}=await import(pathToFileURL(path('src/engine.js')));
const {CARTRIDGES}=await import(pathToFileURL(path('test/data/cartridges.js')));
const module=await WebAssembly.compile(readFileSync(path('cores/chip8.wasm')));
const create=()=>new Core({module,rom:CARTRIDGES.chip8,name:'test.ch8'});
function run(core,button) {
  core.run(button ? PAD.a : 0);
  const {pixels,pitch}=core.frame;
  return pixels[2*pitch+2];
}
const direct=create();
assert.equal(direct.fps,60);
// A discrete key triggers one 200 ms button pulse (12 frames at 60 Hz).
const reference=Array.from({length:240},(_,i)=>run(direct,i>=204 && i<216));
assert.notEqual(reference[203],reference[215]);
assert.equal(reference[239],reference[203]);

for (const profile of ['ansi','modern','web']) {
  for (const ms of [25,100,200]) {
    const core=create(), pixels=[];
    const wait=time=>Array.from({length:time/ms},()=>({advance:ms}));
    // An opted-in host issues one transient cue on the button edge. The
    // slowest batch is intentionally late. Neither case may change a frame.
    const events=[];
    const audio=createAudio({granted:true,consent:profile==='web',effects:true,assets:['button'],
      adapter:{latencyMs:10,start(_token,id){events.push(id);},stop(){events.push('stop');}}});
    let remaining=0;
    const r=await captureApp(ui=>runView(ui,()=>h('text',{},String(pixels.at(-1)??0)),{
      actions:{button:['space','z']},
      onAction({name,phase},ctx) {
        assert.equal(phase,'tap');
        assert.ok(ctx.simulation.enqueue(name));
      },
      simulation:{tickRate:60,maxFPS:15,maxSteps:12,audio:ui.services.audio,
        cues:[{name:'press',asset:'button',maxLateMs:120}],update(dt,n,actions,ctx) {
        if (actions.includes('button')) {
          remaining=12;
          ctx.simulation.audio.cue('press');
        }
        pixels.push(run(core,remaining>0));
        if (remaining) remaining--;
        if (n===240) ctx.exit();
      }},
    }),{profile,services:{audio},mouse:false,steps:[...wait(3400),{key:ms===100?'z':'space'},...wait(600)]});
    assertCleanCapture(r);
    assert.equal(r.exited,true);
    assert.equal(core.frames,240);
    assert.deepEqual(events,profile==='web' && ms<200 ? ['button','stop'] : []);
    audio.dispose();
    assert.deepEqual(pixels,reference,profile+' '+ms+' ms');
  }
}
console.log('9 Retro CHIP-8 comparisons matched all 240 frame samples',
  createHash('sha256').update(JSON.stringify(reference)).digest('hex'));
