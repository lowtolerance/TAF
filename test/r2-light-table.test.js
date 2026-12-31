import test from 'node:test';
import assert from 'node:assert/strict';
import {assertAccessible,assertCleanCapture} from '@lowtolerance/taf/testing';
import {runCapture} from '../src/testing/capture.js';
import app from '../examples/light-table/app.js';

const compact={cols:40,rows:14,reducedMotion:true};
function panel(frame) {
  const cells=frame.ch.join('');
  assert.match(cells,/LIGHT TABLE.+North Pass/);
  assert.match(cells,/0 km.+6 km.+12 km/);
  assert.equal(cells.indexOf('■'),3*40+23);
  assert.equal(cells.lastIndexOf('■'),3*40+23);
}
function bounded({fg,bg},max) {
  assert.ok(fg.every(c=>c>=-1 && c<=max));
  assert.ok(bg.every(c=>c>=-1 && c<=(max===15 ? 7 : max)));
}

test('Light Table projects the same summit onto native palettes and pixels',async()=>{
  let reference;
  for (const tier of ['ansi','indexed','modern','web']) {
    const profile=tier==='indexed'?'modern':tier;
    const states=[];
    const result=await runCapture(app,{...compact,profile},({frame,semantics,wireBase64},i)=>{
      if (i===2) return;
      panel(frame);
      states.push(semantics);
      const bytes=Buffer.from(wireBase64,'base64').toString('latin1');
      if (tier==='ansi') {
        bounded(frame,15);
        assert.doesNotMatch(bytes,/\x1b\[[\d;]*(?:38|48);[25];/);
        assert.equal(frame.fg[41],i===0?4:0);
        assert.ok(frame.fg.includes(i===0?11:14));
      } else if (tier==='indexed') {
        bounded(frame,255);
        assert.equal(frame.fg[41],i===0?98:17);
        assert.match(bytes,/(?:38|48);5;/);
        assert.doesNotMatch(bytes,/(?:38|48);2;/);
      } else if (tier==='modern') {
        assert.ok(new Set(frame.fg).size>30);
        assert.match(bytes,/(?:38|48);2;/);
      } else {
        const [image]=frame.images;
        assert.deepEqual([image.width,image.height],[114,60]);
        assert.ok(new Set(image.pixels).size>30);
        // The overlay may paint neither the summit marker nor kilometre labels.
        const covers=(x,y)=>image.runs.some(([row,x0,x1])=>row===y && x0<=x && x<x1);
        assert.equal(covers(23,3),false);
        for (const x of [2,18,33]) assert.equal(covers(x,10),false);
        assert.equal(covers(20,2),true);
      }
      return {key:i===0?'enter':'q'};
    },{open(wire){
      if (tier==='indexed') wire.caps.color=256;
      if (tier==='web') wire.pixels={width:8,height:16};
    }});
    assertCleanCapture(result);
    assert.equal(result.exited,true);
    if (reference) assert.deepEqual(states,reference);
    else reference=states;
  }
});

test('North Pass retains lighting, focus and native paper on live grant changes',async()=>{
  let wire,night,image;
  const result=await runCapture(app,{...compact,profile:'web'},({frame,semantics},i)=>{
    if (i===0) return {key:'n'};
    if (i===7) return;
    panel(frame);
    assertAccessible({semantics},{focus:'N Dawn'});
    if (i===1) night=semantics;
    assert.deepEqual(semantics,night);
    if (i===1) {
      bounded(frame,15);
      wire.caps.color=256;
    } else if (i===2) {
      bounded(frame,255);
      assert.ok(frame.fg.includes(17));
      wire.caps.color='truecolor';
    } else if (i===3) {
      assert.ok(frame.fg.some(c=>c>=0x1000000));
      wire.pixels={width:8,height:16};
    } else if (i===4) {
      [image]=frame.images;
      wire.caps.color=16;
    } else if (i===5) {
      bounded(frame,15);
      assert.equal(frame.images,undefined);
      wire.caps.color=256;
    } else {
      bounded(frame,255);
      assert.deepEqual(frame.images,[image]);
      return {key:'q'};
    }
    return {resize:[40,14]};
  },{open(transport){ wire=transport; wire.caps.color=16; }});
  assertCleanCapture(result);
  assert.equal(result.exited,true);
});
