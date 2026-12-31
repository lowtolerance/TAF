import test from 'node:test';
import assert from 'node:assert/strict';
import {assertCleanCapture,assertProgressiveApp} from '@lowtolerance/taf/testing';
import {runCapture} from '../src/testing/capture.js';
import horizon from '../examples/horizon/app.js';

test('Horizon keeps every scene, label toggle and pause across tier and size changes',async()=>{
  const steps=['right','right','right','space','h','h','left','q'].map(key=>({key}));
  const {runs}=await assertProgressiveApp(horizon,{
    steps,withdrawAfter:4,requirePixels:true,expectedResult:2,
    check({tier,frame,cols,step,semantics,text}) {
      const label=semantics[0].label;
      if (step===5) assert.match(label,/Labels hidden/);
      else assert.ok(label.includes(['Ember Lake','Blue Hour','Rose Summit','Midnight',
        'Midnight',null,'Midnight','Rose Summit','Rose Summit'][step]));
      if (step>=4) assert.match(label,/resume \(paused\)/);
      if (tier==='plain') return assert.doesNotMatch(text,/\x1b/);
      if (tier==='graphics') {
        assert.equal(frame.images.length,1);
        const {width,pixels}=frame.images[0];
        assert.ok(width>cols);
        assert.ok(new Set(pixels).size>64);
      } else assert.equal(frame.images,undefined);
      if (cols===80 && step<4) {
        const inks=new Set([...frame.fg,...frame.bg]);
        if (tier==='ansi16') {
          assert.ok(inks.size>=8);
          assert.ok(frame.ch.includes('▀') && frame.ch.includes('▄'));
        }
        if (tier==='indexed256') assert.ok([...inks].some(v=>v>15));
        if (tier==='truecolor') assert.ok(inks.size>100);
      }
    },
  });
  assert.equal(runs.length,21);
});

test('Horizon keeps indexed labels around live web pixels and restores the paused view',async()=>{
  let wire,original;
  const steps=[{key:'right'},{key:'space'},{resize:[80,25]},{resize:[80,25]},{key:'q'}];
  const result=await runCapture(horizon,{profile:'web'},({frame},i)=>{
    for (const plane of [frame.fg,frame.bg]) assert.ok(plane.slice(0,240).every(c=>c<=255));
    if (i===2) {
      original=frame;
      assert.equal(frame.images.length,1);
      delete wire.pixels;
    }
    if (i===3) {
      assert.equal(frame.images,undefined);
      assert.match(frame.ch.join(''),/PAUSED.*Blue Hour/);
      assert.ok(frame.fg.every(c=>c<=255) && frame.bg.every(c=>c<=255));
      wire.pixels={width:8,height:16};
    }
    if (i===4) assert.deepEqual(frame.images,original.images);
    return steps[i];
  },{open(transport){ wire=transport; wire.caps.color=256; wire.pixels={width:8,height:16}; }});
  assertCleanCapture(result);
  assert.equal(result.result,1);
});
