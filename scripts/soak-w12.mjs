// Run in a clean checkout. One worker keeps the same 200 sessions for the full interval.
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdirSync,openSync,closeSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {cpus,release,totalmem} from 'node:os';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const cwd=fileURLToPath(new URL('../',import.meta.url));
const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8'}).trim();
const [out,mode,...rest]=process.argv.slice(2);
assert.ok(out && (!mode || mode==='--rehearse') && !rest.length,
  'Usage: node scripts/soak-w12.mjs NEW_DIRECTORY [--rehearse]');
const seconds=mode ? 90 : 43200;
assert.equal(git('status','--porcelain'),'','Use a clean checkout');
const sha=git('rev-parse','HEAD');
const dir=resolve(out);
mkdirSync(dir);
const save=(name,data)=>writeFileSync(join(dir,name+'.json'),JSON.stringify(data,null,2)+'\n',{flag:'wx'});
save('environment',{sha,seconds,started:new Date().toISOString(),platform:process.platform,
  os:release(),cpu:cpus()[0]?.model,memory:totalmem(),node:process.version,
  lock:createHash('sha256').update(readFileSync(join(cwd,'package-lock.json'))).digest('hex')});
const stdout=openSync(join(dir,'workload.json'),'wx');
const stderr=openSync(join(dir,'progress.log'),'wx');
try {
  const child=spawnSync(process.execPath,['--expose-gc','scripts/bench-responsive.mjs','--w10','--soak','--seconds='+seconds],
    {cwd,stdio:['ignore',stdout,stderr],timeout:(seconds+600)*1000});
  if (child.error) throw child.error;
  assert.equal(child.status,0,'Workload failed. Inspect progress.log');
} finally {
  closeSync(stdout);
  closeSync(stderr);
}
const data=JSON.parse(readFileSync(join(dir,'workload.json'),'utf8'));
assert.equal(git('rev-parse','HEAD'),sha);
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
assert.equal(data.soakSeconds,seconds);
assert.ok(data.activeMs>=seconds*1000);
assert.equal(data.sessions,200);
assert.equal(data.keys,data.burstToEditMs.n);
assert.equal(data.resizes,200*data.rounds);
assert.equal(data.overflows,0);
assert.ok(data.retainedHeap.length>=2 && data.w10.rollbacks && data.deferredFlushes);
save('complete',{sha,seconds,finished:new Date().toISOString(),reviewRequired:true});
console.log('Workload completed. Review memory and latency before sign-off.',dir);
