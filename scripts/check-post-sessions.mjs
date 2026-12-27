// A short concurrent isolation check. There are no sockets or real account grants.
import assert from 'node:assert/strict';
import { captureApp, assertCleanCapture, assertCaptureBudget } from '@lowtolerance/taf/testing';
import post from '../packages/kit/example/post.js';

const down = count => Array.from({length:count},()=>({key:'down'}));
async function visit(i) {
  const selected = i % 3, activity = Math.floor(i / 3) % 3, open = i % 2 === 0;
  const profile = ['ansi','modern','web'][Math.floor(i / 6) % 3];
  const options = {profile,cols:120,rows:40,timeoutMs:60_000,reducedMotion:i % 4 === 0};
  const steps = [
    ...down(selected),
    ...(open ? [{text:'p'},{key:'tab'},{key:'left'}] : []),
    {resize:[40,13]},{key:'f2'},...down(activity),{key:'escape'},
    {resize:i % 5 ? [80,25] : [160,50]},{key:'escape'},
  ];
  const capture = await captureApp(post,{...options,steps});
  assertCleanCapture(capture);
  assert.deepEqual(capture.result,{selected,activity,open,preferred:open ? 36 : 35});
  const {cols,rows,diagnostics,wireBase64} = capture;
  return {profile,cols,rows,diagnostics,wireBase64};
}

const captures = await Promise.all(Array.from({length:200},(_,i)=>visit(i)));
console.log(JSON.stringify(assertCaptureBudget(captures,{overflows:0,blockedWrites:0})));
