// Exercise concurrent ownership and teardown with independent virtual clocks.
// These synthetic captures do not measure real terminal or network latency.
import assert from 'node:assert/strict';
import {captureApp,assertCleanCapture} from '@lowtolerance/taf/testing';
import pulse from '../examples/pulse-lab/src/app.js';

const profiles=['ansi','modern','web'];
const reports=await Promise.all(Array.from({length:200},async (_,i)=>{
  const profile=profiles[i%profiles.length], quit=i%2===1;
  const report=await captureApp(pulse,{
    profile,mouse:false,reducedMotion:i%4<2,timeoutMs:60000,debug:true,
    steps:[{key:'left'},{key:'space'},...Array.from({length:15},()=>({advance:100})),
      {key:'escape'},...(quit?[{key:'q'}]:[])],
  });
  assertCleanCapture(report);
  assert.equal(Boolean(report.exited),quit);
  assert.match(report.text,/Probe 7,3  Ping 1500ms/);
  const state=report.debug.frame.simulation;
  // Byte clients spend another 50 ms resolving the standalone Escape key.
  assert.equal(state.tick,profile==='web'?30:31);
  assert.equal(state.dropped,0);
  assert.equal(state.rejected,0);
  assert.equal(report.diagnostics.overflows,0);
  return quit;
}));
const exits=reports.filter(Boolean).length;
console.log(reports.length,'clean Pulse Lab sessions,',exits,'exits and',reports.length-exits,'disconnects');
