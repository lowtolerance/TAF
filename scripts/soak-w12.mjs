// Run one continuous interval on one candidate. Never append or resume.
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,openSync,closeSync,readFileSync,writeFileSync} from 'node:fs';
import {cpus,release,totalmem} from 'node:os';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
import {digest,inventory} from './soak-files.mjs';

const cwd=resolve(import.meta.dirname,'..');
const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8'}).trim();
const args=process.argv.slice(2);
const portable=args[0]==='--kit';
const rehearsal=args.at(-1)==='--rehearse';
if (rehearsal) args.pop();
assert.ok(portable ? args.length===2 && /^[0-9a-f]{40}$/.test(args[1]) :
  args.length===1 && args[0] && !args[0].startsWith('-'),
  'Usage: node scripts/soak-w12.mjs NEW_DIRECTORY [--rehearse] or --kit COMMIT [--rehearse]');
assert.ok(['24','26'].includes(process.versions.node.split('.')[0]),'Use Node 24 or 26');
const seconds=rehearsal ? 90 : 43200;
const sha=portable ? args[1] : git('rev-parse','HEAD');
const json=path=>JSON.parse(readFileSync(path,'utf8'));
const manifest=portable && json(join(cwd,'../kit.json'));
function verify() {
  if (portable) {
    assert.equal(manifest.sha,sha,'Wrong kit commit');
    assert.deepEqual(inventory(cwd),manifest.files,'Extract a fresh copy of the kit');
  } else {
    assert.equal(git('rev-parse','HEAD'),sha);
    assert.equal(git('status','--porcelain'),'','Use a clean checkout and external results directory');
  }
}
verify();
const dir=portable ? mkdtempSync(join(cwd,'..',rehearsal?'Rehearsal-':'Soak-12h-')) : resolve(args[0]);
if (!portable) mkdirSync(dir);
console.log('Results:',dir);
const save=(name,data)=>writeFileSync(join(dir,name+'.json'),JSON.stringify(data,null,2)+'\n',{flag:'wx'});
const version=json(join(cwd,'package.json')).version;
const started=new Date().toISOString();
save('environment',{sha,version,seconds,rehearsal,started,platform:process.platform,arch:process.arch,
  os:release(),cpu:cpus()[0]?.model,memory:totalmem(),node:process.version,
  lock:digest(join(cwd,'package-lock.json')),source:portable?'offline kit':'git'});
function run(name,script,flags=[],timeout=300) {
  console.log(new Date().toISOString(),name);
  const output=join(dir,name+'.json');
  const log=join(dir,name==='workload'?'progress.log':name+'.log');
  const stdout=openSync(output,'wx'), stderr=openSync(log,'wx');
  try {
    const child=spawnSync(process.execPath,['--expose-gc','scripts/'+script,...flags],
      {cwd,stdio:['ignore',stdout,stderr],timeout:timeout*1000});
    if (child.error) throw child.error;
    assert.equal(child.status,0,'Inspect '+log);
  } finally {
    closeSync(stdout);
    closeSync(stderr);
  }
  return json(output);
}
try {
  // Separate timings: no load generator competes with the long interval.
  const security=run('security','bench-security.mjs');
  const intents=run('intents','bench-intents.mjs');
  run('graphics','bench-graphics.mjs',rehearsal?['--quick']:[]);
  const studio=run('studio','bench-studio.mjs');
  const mixed=run('mixed','bench-mixed.js',['--seed=42','--cycles='+(rehearsal?1:10)]);
  assert.deepEqual([security.retainedHandlesDenied,intents.staleReadsDenied,studio.peak,mixed.callers],
    [200,200,200,200]);
  verify();
  console.log('Starting',seconds,'active seconds. Follow progress.log in the results folder.');
  const data=run('workload','bench-responsive.mjs',['--w10','--soak','--seconds='+seconds],seconds+600);
  verify();
  assert.equal(data.soakSeconds,seconds);
  assert.ok(data.activeMs>=seconds*1000);
  assert.equal(data.sessions,200);
  assert.equal(data.keys,data.burstToEditMs.n);
  assert.equal(data.resizes,200*data.rounds);
  assert.equal(data.routes.visits,200*data.rounds);
  assert.equal(data.routes.denied,data.routes.visits);
  assert.equal(data.overflows,0);
  assert.ok(data.retainedHeap.length>=2 && data.w10.rollbacks && data.deferredFlushes);
  const heap=data.retainedHeap;
  const warm=heap[Math.floor(heap.length/4)], last=heap.at(-1);
  const report={sha,version,rehearsal,seconds,activeMs:data.activeMs,started,finished:new Date().toISOString(),
    reviewRequired:true,sessions:data.sessions,rounds:data.rounds,keys:data.keys,resizes:data.resizes,
    routes:data.routes,overflows:data.overflows,rollbacks:data.w10.rollbacks,
    editsPerSecond:Math.round(data.keys*1000/data.activeMs),inputMs:data.inputToFlushMs,heldMs:data.slowInputToFlushMs,
    eventLoopP99Ms:data.eventLoopP99Ms,queueHighWater:data.queueHighWater,rssMiB:data.rssMiB,
    heapMiB:{first:heap[0].heapMiB,quarter:warm.heapMiB,last:last.heapMiB,changeSinceQuarter:last.heapMiB-warm.heapMiB},
    controls:{revoked:intents.revoked,restored:intents.parentsRestored,studio:studio.peak,mixedInputs:mixed.inputs}};
  save('complete',report);
  console.log(rehearsal?'REHEARSAL ONLY':'12-HOUR WORKLOAD COMPLETE','- review required.',dir);
} catch(error) {
  save('incomplete',{sha,seconds,at:new Date().toISOString(),error:error.message.slice(0,500)});
  throw error;
}
