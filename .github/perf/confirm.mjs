import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const [reference,frozen,candidate]=process.argv.slice(2);
const builds={reference,frozen,candidate};
const {regressions}=await import(pathToFileURL(resolve(frozen,'scripts/load-budget.js')));
function record(label,data) {
  console.log('TAF_PERF '+JSON.stringify({label,data}));
}
function run(name,script,...args) {
  return JSON.parse(execFileSync(process.execPath,['--expose-gc','scripts/'+script,...args],
    {cwd:builds[name],encoding:'utf8',stdio:['ignore','pipe','inherit']}));
}
for (const file of ['bench-callers.js','caller-load.js','load-budget.js']) {
  const bytes=dir=>readFileSync(resolve(dir,'scripts',file),'utf8').replaceAll('\r\n','\n');
  assert.equal(bytes(reference),bytes(candidate));
  assert.equal(bytes(frozen),bytes(candidate));
}
const all={};
const order=['candidate','frozen','reference'];
// Rotate every build through every slot once.
// Three rounds per batch per mode, nine per build on one runner.
for (let batch=0;batch<3;batch++) {
  for (const name of order) {
    const r=run(name,'bench-callers.js','--callers=200','--rounds=3');
    assert.equal(r.runs.length,6);
    for (const row of r.runs) {
      assert.equal(row.sequentialMs.samples,20000);
      assert.equal(row.burstMs.samples,25600);
    }
    record('cells-'+batch+'-'+name,r);
    if (all[name]) {
      regressions(r,all[name]); // validates host and workload identity
      all[name].runs.push(...r.runs);
    } else all[name]=r;
  }
  order.unshift(order.pop());
}
const compare={};
for (const [label,current,baseline] of [['candidateVs15','candidate','reference'],
  ['candidateVsFrozen','candidate','frozen'],['frozenVs15','frozen','reference']]) {
  compare[label]=regressions(all[current],all[baseline]);
}
record('gate',compare);
for (let batch=0;batch<2;batch++) {
  for (const name of batch ? ['frozen','candidate'] : ['candidate','frozen']) {
    const r=run(name,'bench-responsive.mjs','--w10','--rounds=100');
    assert.equal(r.sessions,200);
    assert.equal(r.resizes,20000);
    assert.equal(r.overflows,0);
    assert.equal(r.keys,r.burstToEditMs.n);
    assert.ok(r.retainedHeap.length>=2 && r.deferredFlushes>0);
    assert.ok(r.w10.rollbacks>0 && r.w10.interrupted>0 && r.pcmBlocks>0);
    record('mixed-'+batch+'-'+name,r);
  }
}
for (let pair=0;pair<6;pair++) {
const graphics={};
for (const name of pair%2 ? ['frozen','candidate'] : ['candidate','frozen']) {
  const r=run(name,'bench-graphics.mjs');
  record('graphics-'+pair+'-'+name,r);
  graphics[name]=r.runs.map(({profile,mode,initialBytes,totalBytes})=>({profile,mode,initialBytes,totalBytes}));
}
assert.deepEqual(graphics.candidate,graphics.frozen);
}
record('complete',{node:process.version,os:process.platform});
if (compare.candidateVs15.length || compare.candidateVsFrozen.length) process.exitCode=1;
