// Each sample gets a fresh process. Alternate order on the same runner and
// preserve the complete phase breakdown, including slow runs.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';

const directories={before:resolve(process.argv[2]),after:process.cwd()};
assert.notEqual(directories.before,directories.after);
const results={before:[],after:[]};
for (let pair=1;pair<=3;pair++) {
  for (const variant of pair%2 ? ['before','after'] : ['after','before']) {
    const raw=execFileSync(process.execPath,['--expose-gc','scripts/bench-studio.mjs','--diagnose'],
      {cwd:directories[variant],encoding:'utf8',timeout:90000});
    const data=JSON.parse(raw);
    console.log('Studio pair',pair,variant,JSON.stringify(data));
    const baseline=results.before[0] ?? data;
    for (const field of ['mix','environment','peak','captures','inputSamples','flushes'])
      assert.equal(data[field],baseline[field]);
    assert.equal(data.peak,200);
    assert.equal(data.active,0);
    assert.equal(data.inputSamples,1700);
    assert.equal(data.flushes,1900);
    assert.equal(data.blockedWrites+data.deferredFlushes+data.overflows,0);
    assert.ok(data.eventLoop.samples>0);
    results[variant].push(data);
  }
}
for (const [variant,runs] of Object.entries(results)) {
  const median=pick=>runs.map(pick).sort((a,b)=>a-b)[1];
  console.log('Studio median',variant,JSON.stringify({
    elapsedMs:median(r=>r.elapsedMs),p95CallerMaxMs:median(r=>r.p95CallerMaxMs),
    peakLagMs:median(r=>r.eventLoop.maxMs),
    worstInputMs:Math.max(...runs.map(r=>r.maxInputToFlushMs)),
    worstLagMs:Math.max(...runs.map(r=>r.eventLoop.maxMs)),
  }));
}
