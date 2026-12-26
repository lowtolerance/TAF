// Local two-caller rehearsal. Timings run from the write through both loopback
// frame streams. They exclude browser painting. Only the main heap gets an
// explicit collection. RSS includes the compiler, live and retiring workers.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {parseArgs} from 'node:util';
import {previewProject,scaffold} from '@lowtolerance/taf/dev';
import {withHotTabs} from './check-hot.mjs';

const {values} = parseArgs({options:{edits:{type:'string',default:'100'}}});
const edits = Number(values.edits);
if (!Number.isSafeInteger(edits) || edits<1 || edits>1000) throw RangeError('Use --edits 1 to 1000');
const temporary = mkdtempSync(join(tmpdir(),'taf preview '));
const memory = ()=>{
  global.gc?.();
  const {heapUsed,rss} = process.memoryUsage();
  const ports = process.getActiveResourcesInfo().filter(type=>type==='MessagePort').length;
  return {rssMiB:Math.round(rss/1048576),mainHeapMiB:+(heapUsed/1048576).toFixed(2),ports};
};
const timings = [];
let peak = 0;
try {
  const directory = scaffold(join(temporary,'set-list'),'tsx');
  await withHotTabs(previewProject,directory,async ({a,b,both,app,source})=>{
    for (let edit=1;edit<=edits;edit++) {
      const title = 'Edit '+edit;
      const start = performance.now();
      writeFileSync(app,source.replace('Set List',title));
      const updates = await both('preserved');
      const elapsedMs = Math.round(performance.now()-start);
      timings.push(elapsedMs);
      for (const update of updates) assert.equal(update.rebuilt,1);
      for (const tab of [a,b]) {
        assert.equal(tab.generation,edit+1);
        assert.ok(tab.frame.ch.join('').includes(title));
        assert.equal(tab.frame.cols,tab===a ? 40 : 80);
      }
      assert.match(a.frame.ch.join(''),/Verse/);
      assert.match(a.frame.inspector.summary,/Focus 2 of 2/);
      assert.match(b.frame.ch.join(''),/Intro/);
      assert.match(b.frame.inspector.summary,/Focus 1 of 2/);
      await delay(120);
      const sample = memory();
      peak = Math.max(peak,sample.rssMiB);
      console.log(JSON.stringify({edit,elapsedMs,...sample}));
    }
  },120000+edits*5000);
  await delay(200);
  const closed = memory();
  assert.equal(closed.ports,0,'live worker ports after preview close');
  timings.sort((a,b)=>a-b);
  console.log(JSON.stringify({node:process.version,platform:process.platform,edits,
    medianMs:(timings[Math.floor((edits-1)/2)]+timings[Math.floor(edits/2)])/2,
    p95Ms:timings[Math.ceil(edits*.95)-1],maxMs:timings.at(-1),peakSampledRssMiB:peak,closed}));
} finally {
  rmSync(temporary,{recursive:true,force:true,maxRetries:5});
}
