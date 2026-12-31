import assert from 'node:assert/strict';
import test from 'node:test';
import {assertAccessible,assertCleanCapture,captureApp} from '@lowtolerance/taf/testing';
import {runCapture} from '../src/testing/capture.js';
import horizon from '../examples/horizon/app.js';
import lanternRun from '../examples/lantern-run/app.js';

test('Horizon describes scenes and controls without animation in plain mode',async()=>{
  const plain={profile:'ansi',plain:true,cols:40,rows:14};
  const idle=await captureApp(horizon,{...plain,steps:[{advance:160},{advance:1000}]});
  assertCleanCapture(idle);
  assert.equal(idle.diagnostics.flushes,1);
  assert.match(idle.text,/Ember Lake 18:42/);
  assert.match(idle.text,/golden sunset.*pines/);
  assert.match(idle.text,/Left\/Right change scene.*Space pause/);
  assert.match(idle.text,/H hide labels.*Q or Esc quit/);
  const steps=[{key:'left'},{key:'right'},{key:'right'},{key:'space'},{key:'H'},{resize:[20,8]}];
  const result=await captureApp(horizon,{...plain,steps});
  assertCleanCapture(result);
  assertAccessible(result);
  assert.equal(result.cols,20);
  assert.match(result.text,/Midnight 23:06/);
  assert.match(result.text,/Blue Hour 05:28/);
  assert.doesNotMatch(result.text,/No text description|▀|\x1b/);
  const labels=result.semantics.map(item=>item.label).join(' ');
  assert.match(labels,/Labels hidden.*blue ridges.*paused.*H show labels/);
  const exit=await captureApp(horizon,{...plain,steps:[...steps,{key:'h'},{key:'space'},{key:'q'}]});
  assert.equal(exit.result,1);
  assert.match(exit.semantics[0].label,/Blue Hour/);
  const rich=await captureApp(horizon,{profile:'ansi',steps:[{key:'right'},{key:'q'}]});
  assert.equal(rich.result,exit.result);
  assert.match(rich.text,/▀/);
});

test('Lantern Run renegotiates its renderer during replay without losing progress',async()=>{
  const options={profile:'web',cols:40,rows:14,reducedMotion:true};
  const start=[{key:'v'},{advance:100}];
  // A fresh classic renderer gives the expected cell colors at this replay tick.
  const classic=await runCapture(lanternRun,options,(_,i)=>start[i],{open(wire){ wire.caps.color=16; }});
  const resize={resize:[40,14]};
  const steps=[...start,resize,resize,...Array(16).fill({advance:100})];
  let wire,original;
  const result=await runCapture(lanternRun,options,({frame,semantics},i)=>{
    if (i===2) {
      assert.ok(frame.images?.length);
      original=frame;
      delete wire.pixels;
      wire.caps.color=16;
    }
    if (i===3) {
      assert.equal(frame.images,undefined);
      assert.deepEqual(semantics,classic.semantics);
      assert.deepEqual([...frame.fg],classic.frame.fg);
      assert.deepEqual([...frame.bg],classic.frame.bg);
      wire.caps.color='truecolor';
      wire.pixels={width:8,height:16};
    }
    if (i===4) {
      assert.deepEqual(semantics,classic.semantics);
      assert.deepEqual(frame.images,original.images);
    }
    return steps[i];
  },{open(transport){ wire=transport; wire.pixels={width:8,height:16}; }});
  assertCleanCapture(result);
  assertAccessible(result);
  assert.match(result.text,/Route verified/);
  assert.ok(result.semantics.some(item=>item.label.includes('At the lantern.')));
});
