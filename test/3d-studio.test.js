import test from 'node:test';
import assert from 'node:assert/strict';
import {captureApp,assertAccessible,assertCleanCapture} from '@lowtolerance/taf/testing';
import {referenceProject} from '../examples/studio/project.js';
import {samples} from '../examples/studio/samples.js';
import workshop from '../examples/scene3d/app.js';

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
