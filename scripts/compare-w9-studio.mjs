// Run the same probe against two trusted checkouts. Each arm has one fresh
// process, a newly provisioned offline Studio host and an independent worker.
// Keep every run. Latency on a shared runner is evidence, not a pass/fail gate.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {parseArgs} from 'node:util';

const {values:{quick,matrix},positionals}=parseArgs({allowPositionals:true,
  options:{quick:{type:'boolean'},matrix:{type:'boolean'}}});
assert.equal(positionals.length,1,'Usage: node scripts/compare-w9-studio.mjs BASELINE [--quick] [--matrix]');
const directories={before:realpathSync(positionals[0]),after:realpathSync(join(import.meta.dirname,'..'))};
assert.notEqual(directories.before,directories.after);
const script=join(import.meta.dirname,'bench-w9-studio.mjs');
const modes=matrix ? ['idle','live','compile','both'] : ['both'];
const pairs=quick ? 1 : 3;
const revisions={};
for (const [variant,cwd] of Object.entries(directories)) {
  // Archive snapshots have no revision metadata. Do not label them as a pin.
  revisions[variant]=existsSync(join(cwd,'.git')) ?
    execFileSync('git',['rev-parse','HEAD'],{cwd,encoding:'utf8'}).trim() : null;
}
if (revisions.before) assert.equal(revisions.before,'be32bb475766d1be8395f1ad1815ea18cc1544b5');
console.log(JSON.stringify({revisions,pairs,modes,platform:process.platform,arch:process.arch,node:process.version}));

const samples=[];
let bundle;
for (let pair=1;pair<=pairs;pair++) {
  for (const mode of modes) {
    for (const variant of pair%2 ? ['before','after'] : ['after','before']) {
      const raw=execFileSync(process.execPath,['--expose-gc',script,mode],
        {cwd:directories[variant],encoding:'utf8',timeout:180000});
      const data=JSON.parse(raw);
      console.log(JSON.stringify({pair,mode,variant,...data}));
      const baseline=samples[0]?.data.gallery ?? data.gallery;
      for (const field of ['mix','environment','captures','inputSamples','flushes'])
        assert.deepEqual(data.gallery[field],baseline[field],field);
      // The gallery displays timing, so wire byte counts are budgeted per
      // arm. The independently qualified starter must be byte-identical.
      for (const profile of ['ansi','web']) {
        assert.equal(data.gallery.profiles[profile].flushes,baseline.profiles[profile].flushes);
      }
      if (data.qualification) {
        bundle ??= data.qualification.bundle;
        assert.deepEqual(data.qualification.bundle,bundle,'Qualified package changed');
      }
      samples.push({pair,mode,variant,data});
    }
  }
}

function summary(runs) {
  const median=pick=>runs.map(pick).sort((a,b)=>a-b)[Math.floor(pairs/2)];
  return {
    medians:{
      elapsedMs:median(r=>r.gallery.elapsedMs),
      p95CallerMaxMs:median(r=>r.gallery.p95CallerMaxMs),
      p99CallerMaxMs:median(r=>r.gallery.p99CallerMaxMs),
      maxInputToFlushMs:median(r=>r.gallery.maxInputToFlushMs),
      peakLagMs:median(r=>r.gallery.eventLoop.maxMs),
      qualificationMs:median(r=>r.qualification?.elapsedMs),
      maxLiveMs:median(r=>r.live.maxMs),
    },
    worstInputMs:Math.max(...runs.map(r=>r.gallery.maxInputToFlushMs)),
    worstLagMs:Math.max(...runs.map(r=>r.gallery.eventLoop.maxMs)),
    inputsOver500ms:runs.reduce((n,r)=>n+r.gallery.inputs.over500ms,0),
  };
}
for (const mode of modes) {
  const select=variant=>samples.filter(r=>r.mode===mode && r.variant===variant).map(r=>r.data);
  const before=summary(select('before')),after=summary(select('after'));
  const changePct={};
  for (const [metric,base] of Object.entries(before.medians)) {
    if (base>0) changePct[metric]=100*(after.medians[metric]/base-1);
  }
  console.log(JSON.stringify({mode,pairs,before,after,changePct}));
}
