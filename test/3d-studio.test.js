import test from 'node:test';
import assert from 'node:assert/strict';
import {captureApp,assertAccessible,assertCleanCapture} from '@lowtolerance/taf/testing';
import {referenceProject} from '../examples/studio/project.js';
import {samples} from '../examples/studio/samples.js';
import workshop,{stage} from '../examples/scene3d/app.js';

test('Scene workshop is a bundled Studio project with source, cleanup and resize',async()=>{
  const entry=samples.findIndex(([,folder])=>folder==='scene3d');
  assert.ok(entry>=0);
  const project=referenceProject(entry);
  assert.match(project.read().text,/createViewport3D/);
  assert.equal((await project.test()).length,2);
});
for(const profile of ['web','ansi']) test('Scene workshop edits and camera scrubbing in '+profile,async()=>{
  const show=async keys=>{
    const r=await captureApp(workshop,{profile,cols:40,rows:14,inspect:true,steps:keys.map(key=>({key}))});
    assertCleanCapture(r);
    assertAccessible(r);
    return r;
  };
  const old=await show([]);
  assert.match(old.text,/1\/3 +Shot 5\/10/);
  const changed=await show(['n','right','up','c','w',']']);
  assert.match(changed.text,/4\/4 +Shot 6\/10/);
  assert.match(changed.text,/X 0 +Y 1.25 +Z 6.5 +Size 1 +Ink 3/);
  assert.notDeepEqual(changed.frame.ch,old.frame.ch);
  assert.equal((await show(['x','u'])).text,old.text);
  assert.equal((await show(['n','r'])).text,old.text);
});

async function preview(profile,...steps) {
  const capture=await captureApp(workshop,{profile,cols:80,rows:25,inspect:true,
    steps:steps.map(key=>typeof key==='string'?{key}:key)});
  assertCleanCapture(capture);
  assertAccessible(capture);
  return capture;
}

test('Every workshop mesh has an authored ANSI material and two color refinements',()=>{
  const scene=stage([{x:0,y:1,z:6,scale:1,color:0,inlay:true}],0);
  function* meshes(group) {
    for(const item of group.children) {
      if(item.kind==='group') yield* meshes(item);
      if(item.kind==='mesh') yield item.material;
    }
  }
  const materials=[...meshes(scene)];
  assert.ok(materials.some(m=>m.ansi16.pattern));
  for(const m of materials) {
    assert.ok(m.ansi16.base>=0 && m.ansi16.base<16);
    assert.ok(m.indexed256.base>=16 && m.indexed256.base<256);
    assert.equal(m.truecolor.base,m.color);
  }
});

test('ANSI is the default even on rich clients. Tier shortcuts respect client limits',async()=>{
  for(const profile of ['web','ansi']) {
    const r=profile==='ansi'?await preview(profile,'t','v'):await preview(profile);
    assert.match(r.text,/ANSI 16/);
    assert.equal(Math.max(...r.frame.fg),15);
    assert.ok(Math.max(...r.frame.bg)<=7);
    assert.equal(r.semantics.filter(s=>s.role==='surface').length,1);
  }
  const indexed=await preview('web','t');
  assert.match(indexed.text,/Indexed 256/);
  assert.ok(Math.max(...indexed.frame.fg)>15 && Math.max(...indexed.frame.fg)<256);
  const rgb=await preview('modern','t','t');
  assert.match(rgb.text,/Truecolor/);
  assert.ok(Math.max(...rgb.frame.fg)>=0x1000000);
  const reset=await preview('web','t','t','t');
  assert.deepEqual(reset.frame.fg,(await preview('web')).frame.fg);
});

test('Both previews track the same edit and shot. Resizing restores a single view',async()=>{
  const both=await preview('web','v','t','b',']');
  assert.match(both.text,/Shot 6\/10.*ANSI 16  \/  Indexed 256/);
  const labels=both.semantics.filter(s=>s.role==='surface').map(s=>s.label.replace(/^[^.]+\. /,''));
  assert.equal(labels.length,2);
  assert.equal(labels[0],labels[1]);
  assert.match(labels[0],/Ink 1 \*/);
  const {fg,cols,rows}=both.frame;
  const width=Math.floor((cols-1)/2);
  for(let y=1;y<=rows-4;y++) {
    assert.ok(fg.slice(y*cols,y*cols+width).every(c=>c<16));
    assert.ok(fg.slice((y+1)*cols-width,(y+1)*cols).every(c=>c>=16 && c<256));
  }
  const small=await preview('web','v',{resize:[36,10]},'t');
  assert.equal(small.semantics.filter(s=>s.role==='surface').length,1);
  assert.doesNotMatch(small.text,/V compare/);
  assert.match(small.text,/ANSI 16/);
});

test('The inlay is visible on CP437 and undo restores the original cells',async()=>{
  const old=await preview('ansi');
  const carved=await preview('ansi','b');
  const undo=await preview('ansi','b','u');
  const scene=r=>r.text.split('\n').slice(1,-3).join('\n');
  assert.notEqual(scene(carved),scene(old));
  assert.deepEqual(undo.frame,old.frame);
});
