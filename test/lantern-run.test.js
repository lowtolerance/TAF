import assert from 'node:assert/strict';
import test from 'node:test';
import {captureApp,assertCleanCapture,assertAccessible} from '@lowtolerance/taf/testing';
import {samples} from '../examples/studio/samples.js';
import {referenceProject} from '../examples/studio/project.js';
import game from '../examples/lantern-run/app.js';

test('Lantern Run exposes a tested level in the installed Studio gallery',async()=>{
  const index=samples.findIndex(([,folder])=>folder==='lantern-run');
  assert.notEqual(index,-1);
  const project=referenceProject(index);
  assert.match(project.read().text,/solveLevel/);
  assert.match((await project.test())[0],/Route verified/);
});
for (const profile of ['ansi','web']) test('replay, restart and quit in '+profile,async()=>{
  const run=steps=>captureApp(game,{profile,cols:40,rows:14,seed:42,reducedMotion:true,steps,timeout:15000});
  const sequence=[{key:'v'},...Array(20).fill({advance:100})];
  const result=await run(sequence);
  assertCleanCapture(result);
  assertAccessible(result);
  assert.match(result.text,/Route verified/);
  assert.ok(result.semantics.some(item=>item.label.includes('At the lantern.')));
  assert.match((await run([...sequence,{key:'r'}])).text,/Reach the lantern/);
  assertCleanCapture(await run([{key:'q'}]));
});
