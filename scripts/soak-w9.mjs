import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync,openSync,closeSync,readFileSync,writeFileSync} from 'node:fs';
import {cpus,release,totalmem} from 'node:os';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const cwd=fileURLToPath(new URL('../',import.meta.url));
const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8'}).trim();
const [sha,out,mode,...rest]=process.argv.slice(2);
assert.ok(/^[a-f0-9]{40}$/.test(sha) && out && ['--rehearse','--12h'].includes(mode) && !rest.length,
  'Usage: node scripts/soak-w9.mjs REVIEWED_SHA NEW_DIRECTORY --rehearse|--12h');
const full=mode==='--12h';
const durationMs=full?43200000:1000;
assert.match(process.version,/^v(24|26)\./);
assert.ok(process.env.TAF_STUDIO_CACHE,'Prewarm TAF_STUDIO_CACHE first');
function pin() {
  assert.equal(git('rev-parse','HEAD'),sha,'Unexpected revision');
  assert.equal(git('status','--porcelain'),'','Use a clean checkout with output outside it');
}
pin();
const dir=resolve(out);
mkdirSync(dir,{mode:0o700});
const file=name=>join(dir,name);
const save=(name,value)=>writeFileSync(file(name+'.json'),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const hash=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
save('environment',{sha,mode,durationMs,started:new Date(),platform:process.platform,arch:process.arch,
  os:release(),cpu:cpus()[0]?.model,memory:totalmem(),node:process.version,lock:hash(join(cwd,'package-lock.json'))});
function run(name,...args) {
  console.log(new Date().toISOString(),name,dir);
  const log=openSync(file(name+'.log'),'wx');
  const err=openSync(file(name+'.err'),'wx');
  try {
    const child=spawnSync(process.execPath,args,{cwd,stdio:['ignore',log,err]});
    if (child.error) throw child.error;
    assert.equal(child.status,0,name+' failed. Inspect '+dir);
  } finally { closeSync(log); closeSync(err); }
}
function review(stage) {
  run(stage+'-cell','scripts/isolation/check-cell.mjs');
  run(stage+'-hosted','scripts/isolation/check-cell.mjs','--hosted');
  run(stage+'-operator','scripts/isolation/check-operator.mjs');
  run(stage+'-handoff','scripts/isolation/check-handoff.mjs');
}
if (full) review('before');
pin();
const start=performance.now(),wall=Date.now();
run('workload','scripts/studio-isolated.mjs',full?'soak':'rehearse');
assert.ok(performance.now()-start>=durationMs);
const lines=readFileSync(file('workload.log'),'utf8').trim().split(/\r?\n/);
assert.equal(lines.at(-1),'Verified descendant teardown.');
let rounds=0,elapsedMs=0,over500ms=0,maxInputMs=0,peakRss=0,peakHeap=0,closed=false;
for (const line of lines) {
  if (!line.startsWith('{"round":') && !line.startsWith('{"gallery":')) continue;
  const row=JSON.parse(line);
  if (!full) console.log(line);

  assert.ok(!closed);
  if (row.closed) {
    assert.equal(row.closed.workerPorts,0);
    closed=true;
    continue;
  }
  assert.equal(row.round,++rounds);
  assert.equal(row.inputs,1700);
  assert.equal(row.flushes,1900);
  assert.equal(row.workerPorts,0);
  assert.ok(row.qualification.liveWhileQueued>0 && row.qualification.twoRunningOneQueuedMs>0);
  assert.ok(row.elapsedMs>elapsedMs && row.elapsedMs-elapsedMs<180000,'Workload stalled');
  elapsedMs=row.elapsedMs;
  over500ms+=row.over500ms;
  maxInputMs=Math.max(maxInputMs,row.maxInputMs);
  peakRss=Math.max(peakRss,row.rss);
  peakHeap=Math.max(peakHeap,row.heapUsed);
}
assert.ok(closed && rounds>=2 && elapsedMs>=durationMs);
assert.ok(Math.abs(Date.now()-wall-elapsedMs)<300000,'Check sleep or clock changes');
if (full) review('after');
pin();
const result={sha,mode,finished:new Date(),rounds,elapsedMs,inputs:1700*rounds,flushes:1900*rounds,
  over500ms,maxInputMs,peakRss,peakHeap,logHash:hash(file('workload.log')),reviewRequired:true};
save(full?'complete':'rehearsal',result);
console.log(result);
