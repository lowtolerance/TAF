import assert from 'node:assert/strict';
import test from 'node:test';
import {assertCleanCapture} from '@lowtolerance/taf/testing';
import {referenceProject} from '../../examples/studio/project.js';
import {previewFrame,simulate} from '../../examples/studio/preview.js';

const sample=(index=0)=>({project:referenceProject(index),size:0,profile:0,reduced:false,steps:[{key:'enter'}]});

test('concurrent bundled demonstrations share only immutable prepared frames',async()=>{
  for (const profile of [0,1,2]) {
    const views=Array.from({length:20},()=>({...sample(),profile}));
    await Promise.all(views.map(view=>simulate(view,{})));
    const [first,second]=views;
    for (const view of views) {
      assertCleanCapture(view.report);
      assert.equal(view.frame,first.frame);
    }
    assert.ok(Object.isFrozen(first.frame) && Object.isFrozen(first.frame.ch));
    assert.notEqual(first.report,second.report);
    assert.deepEqual(first.report,second.report);
    const x=second.report.frame.cursor.x;
    first.report.frame.cursor.x++;
    assert.equal(second.report.frame.cursor.x,x);
    for (const plane of ['fg','bg','at']) {
      const initial=second.report.frame[plane][0];
      first.report.frame[plane][0]=initial+1;
      assert.equal(second.report.frame[plane][0],initial);
    }
    first.report.frame.ch[0]='!';
    first.report.debug.events.length=0;
    assert.notEqual(second.report.frame.ch[0],'!');
    assert.ok(second.report.debug.events.length);
    const fresh={...sample(),profile};
    await simulate(fresh,{});
    assert.notEqual(fresh.frame,first.frame);
    assert.deepEqual(fresh.frame,second.frame);
    assert.deepEqual(fresh.report.semantics,second.report.semantics);
    assert.equal(fresh.report.wireBase64,second.report.wireBase64);
  }
});

test('project inputs, private actions, distinct settings and wall clocks stay independent',async()=>{
  const views=[sample(),sample(2),{...sample(),size:1},{...sample(),profile:1},
    {...sample(),reduced:true},{...sample(),steps:[{key:'tab'}]},
    ...Array.from({length:2},()=>({...sample(),steps:[{key:'n'}]})),
    ...Array.from({length:2},()=>({...sample(),steps:Array.from({length:33},()=>({key:'tab'}))}))];
  assert.equal(sample(1).project.preview,undefined);
  await Promise.all(views.map(view=>simulate(view,{})));
  assert.equal(new Set(views.map(v=>v.frame)).size,views.length);
  for (const v of views) assert.deepEqual(v.frame,previewFrame(v.report));
  const project={capture:sample().project.capture};
  const a={...sample(),project}, b={...sample(),project};
  await Promise.all([simulate(a,{}),simulate(b,{})]);
  assert.notEqual(a.frame,b.frame);
});

test('a cancelled gallery caller cannot cancel peers or install a late frame',async()=>{
  const controller=new AbortController(), a=sample(), b=sample();
  const cancelled=simulate(a,{},controller.signal);
  const completed=simulate(b,{});
  controller.abort();
  await assert.rejects(cancelled,{name:'AbortError'});
  await completed;
  assert.equal(a.frame,undefined);
  assertCleanCapture(b.report);
  assert.match(b.report.text,/Night +\/ +Summit/);
});

test('Studio yields after four shared draws and rechecks cancelled viewers before delivery',async()=>{
  const views=Array.from({length:9},()=>sample());
  const stop=new AbortController();
  const settled=[];
  const runs=views.map((view,i)=>simulate(view,{},i===4 ? stop.signal : undefined).then(()=>settled.push(i)));
  const cancelled=assert.rejects(runs[4],{name:'AbortError'});
  await runs[3];
  assert.deepEqual(settled,[0,1,2,3]);
  stop.abort();
  await Promise.all([...runs.slice(0,4),cancelled,...runs.slice(5)]);
  assert.equal(views[4].report,undefined);
  assert.deepEqual(settled,[0,1,2,3,5,6,7,8]);
});
