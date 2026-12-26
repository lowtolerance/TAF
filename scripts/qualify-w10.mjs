// Compare identical edits, resizes and package changes in fresh processes.
// Keep each result as it finishes, so an interrupted comparison is identifiable.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {availableParallelism,release} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const {values:{quick,seconds='180',out,baseline}}=parseArgs({options:{
  quick:{type:'boolean'},seconds:{type:'string'},out:{type:'string'},baseline:{type:'boolean'},
}});
assert.ok(/^\d+$/.test(seconds) && Number(seconds)>=1 && Number(seconds)<=3600,'Use --seconds=1 through 3600');
const root=fileURLToPath(new URL('../',import.meta.url));
const version=JSON.parse(readFileSync(join(root,'package.json'),'utf8')).version;
const dir=out===undefined ? undefined : resolve(out);
if (dir) mkdirSync(dir); // Refuse to mix runs or replace previous results.
function save(name,report) {
  if (dir) writeFileSync(join(dir,name+'.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
}
const meta={version,node:process.version,os:process.platform,release:release(),arch:process.arch,
  logicalCPUs:availableParallelism(),started:new Date().toISOString(),quick:!!quick,
  baseline:!!baseline,seconds:quick ? 0 : Number(seconds)};
save('environment',meta);
const results={};
function run(name,options) {
  console.log('Running',name,options.join(' '));
  const raw=execFileSync(process.execPath,['--expose-gc','scripts/bench-responsive.mjs',...options],
    {cwd:root,encoding:'utf8',stdio:['ignore','pipe','inherit']});
  const data=JSON.parse(raw);
  save(name,data);
  assert.equal(data.sessions,200);
  assert.equal(data.overflows,0);
  assert.equal(data.resizes,200*data.rounds);
  assert.equal(data.keys,data.burstToEditMs.n);
  assert.ok(data.retainedHeap.length>=2 && data.deferredFlushes>0);
  results[name]={rounds:data.rounds,edits:data.keys,resizes:data.resizes,
    p95:data.inputToFlushMs.p95,p99:data.inputToFlushMs.p99,max:data.inputToFlushMs.max,
    stalledMax:data.slowInputToFlushMs.max,heapMiB:data.retainedHeap.at(-1).heapMiB,
    rssMiB:data.rssMiB.peakSample,overflows:data.overflows};
  return data;
}
const timed=quick ? ['--quick'] : ['--seconds='+seconds];
if (baseline) run('responsive',timed);
const active=run('combined',['--w10',...timed]);
assert.ok(active.w10.rollbacks>0 && active.w10.interrupted>0 && active.pcmBlocks>0);
for (const still of [false,true]) {
  const control=run(still?'static':'silent',['--w10','--rounds='+active.rounds,'--silent',...(still ? ['--still'] : [])]);
  assert.equal(control.pcmBlocks,0);
  assert.equal(control.w10.cuesStarted,0);
  for (const key of ['rounds','resizes','keys','modals','drags','cancelledDrags','clicks','sizes'])
    assert.deepEqual(control[key],active[key],key);
  for (const key of ['parity','rollbacks','rejected']) assert.deepEqual(control.w10[key],active.w10[key],key);
}
console.log('Input to flush in ms. The stalled column includes deliberate output holds.');
console.table(results);
save('complete',{...meta,finished:new Date().toISOString(),results});
if (dir) console.log('Completed reports in',dir);
