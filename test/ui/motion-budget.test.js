import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement as h,createView} from '@lowtolerance/taf';
import {Screen} from '@lowtolerance/taf/term/screen';

function strip(value) {
  const result = new Screen(value.length,1);
  result.put(0,0,value);
  return result.snapshot();
}
const surface = (id,outgoing,incoming,extra)=>h('surface',{
  id,frame:strip(incoming),outgoingFrame:strip(outgoing),continueTransition:true,...extra,
});
const swap = (...ids)=>({id:'swap',tracks:ids.map(target=>({target,transition:'wipe',durationMs:100}))});

test('multiple replacements before redraw carry only the last visible blend',async()=>{
  let now=0;
  const v=createView({now:()=>now}), s=new Screen(4,1);
  const play=()=>v.motion.play(swap('target'));
  const original=play();
  now=50;
  v.draw(s,surface('target','abcd','WXYZ'));
  assert.equal(s.ch.join(''),'WXcd');
  const skipped=play();
  const current=play();
  v.draw(s,surface('target','1234','abcd'));
  assert.equal(s.ch.join(''),'WXcd');
  assert.equal(await original.finished,'cancelled');
  assert.equal(await skipped.finished,'cancelled');
  // Dropping the opt-in takes immediate effect and cannot be undone later.
  v.draw(s,surface('target','1234','abcd',{continueTransition:false}));
  assert.equal(s.ch.join(''),'1234');
  v.draw(s,surface('target','1234','abcd'));
  assert.equal(s.ch.join(''),'1234');
  v.motion.dispose();
  assert.equal(await current.finished,'cancelled');
});

test('a layer cut to fit the budget cannot flash back when capacity returns',()=>{
  let now=0;
  const v=createView({now:()=>now}), s=new Screen(4,1);
  v.motion.play(swap('A','B'));
  const layer=surface('B','abcd','5678');
  v.draw(s,[surface('A','AAAA','BBBB'),layer]);
  assert.equal(s.ch.join(''),'5678');
  now=30;
  v.draw(s,[surface('A','AAAA','BBBB',{x:4}),layer]);
  assert.equal(s.ch.join(''),'5678');
  assert.deepEqual(v.motion.stats(),{cells:0,cuts:1});
  v.motion.play(swap('B'));
  v.draw(s,layer);
  assert.equal(s.ch.join(''),'abcd');
});

test('frame size mismatch is a sticky cut even if the scene is immediately resized back',()=>{
  const v=createView({now:()=>0}), s=new Screen(4,1);
  v.motion.play(swap('target'));
  v.draw(s,surface('target','ab','5678'));
  assert.equal(s.ch.join(''),'5678');
  v.draw(s,surface('target','abcd','5678'));
  assert.equal(s.ch.join(''),'5678');
});

test('per-view caps bound replacement work without suppressing markers or key dispatch',async()=>{
  for(const maxCompositeCells of [-1,262145,1.1,Infinity])
    assert.throws(()=>createView({motion:{maxCompositeCells}}),/budget/);
  let now=0;
  for(const maxCompositeCells of [0,3,4]) {
    now=0;
    const v=createView({now:()=>now,motion:{maxCompositeCells}}), s=new Screen(4,1);
    const calls=[];
    const p=v.motion.play({...swap('target'),markers:[{name:'done',atMs:100}]},
      {onMarker:name=>calls.push(name)});
    const target=surface('target','abcd','5678',{onKey:e=>calls.push(e.key.ch)});
    v.draw(s,target);
    assert.equal(s.ch.join(''),maxCompositeCells<4?'5678':'abcd');
    assert.ok(v.motion.stats().cells<=maxCompositeCells);
    await v.dispatch({name:'char',ch:'k'});
    now=100;
    v.draw(s,target);
    assert.deepEqual(calls,['k','done']);
    assert.equal(await p.finished,'finished');
    assert.equal(v.nextUpdateIn(),undefined);
    v.motion.dispose();
  }
});
