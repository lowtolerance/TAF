import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createViewport3D} from '@lowtolerance/taf/3d';
import {assertCleanCapture} from '@lowtolerance/taf/testing';
import {runCapture} from '../src/testing/capture.js';
import workshop from '../examples/scene3d/app.js';

const size=(cols,rows)=>({resize:[cols,rows]});
const steps=['a','h','h',']','l','u','enter','right','b','h','h','u',
  size(91,28),size(40,14),size(80,25),'[','l','u','a','t','v','t','p','h','h'];
async function run(reuse,trace) {
  let allocations=0,projections=0;
  function viewport(options) {
    const view=createViewport3D(options);
    allocations++;
    return {render(...args){ projections++;return view.render(...args); }};
  }
  const start=performance.now();
  const result=await runCapture(ui=>workshop(ui,{viewport,reuse}),
    {profile:'web',cols:80,rows:25,inspect:true},({frame,semantics},index)=>{
      trace?.push({frame,semantics});
      const step=steps[index];
      return typeof step==='string'?{key:step}:step;
    },{open(w){w.pixels={width:8,height:16};}});
  const ms=performance.now()-start;
  assertCleanCapture(result);
  return {allocations,projections,ms};
}

// Verify full frames and labels outside the timed passes. This also warms
// both paths. The times include the editor, compositor and memory capture.
const reference=[],actual=[];
const full=await run(false,reference),reuse=await run(true,actual);
assert.equal(actual.length,steps.length+1);
assert.deepEqual(actual,reference);
assert.ok(reuse.allocations<full.allocations && reuse.projections<full.projections);
const pixelFrames=actual.filter(p=>p.frame.images?.length).length;
assert.ok(pixelFrames>0);
const sha256=createHash('sha256').update(JSON.stringify(actual)).digest('hex');
const rounds=4,totals=[0,0];
for(let i=0;i<rounds;i++) {
  for(const mode of i%2?[1,0]:[0,1]) {
    const {ms,projections,allocations}=await run(Boolean(mode));
    const expected=mode?reuse:full;
    assert.equal(projections,expected.projections);
    assert.equal(allocations,expected.allocations);
    totals[mode]+=ms;
  }
}
[full.ms,reuse.ms]=totals.map(t=>+(t/rounds).toFixed(2));
console.log(JSON.stringify({os:process.platform,node:process.version,frames:actual.length,pixelFrames,
  exactFrames:true,rounds,full,reuse,sha256}));
