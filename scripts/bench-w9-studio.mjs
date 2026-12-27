// The parent launches this same file with each checkout as cwd. The gallery
// shares its event loop with the real host, including preview frame delivery.
// Keep the worker open even in idle/compile controls to vary only active work.
import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {setImmediate as turn,setTimeout as wait} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {distribution,studioBatch} from './studio-batch.mjs';

const {values,positionals}=parseArgs({allowPositionals:true,options:{soak:{type:'boolean'},rehearse:{type:'boolean'},rounds:{type:'string',default:'1'}}});
assert.equal(positionals.length,1);
const [mode]=positionals;
assert.ok(/^[1-9]\d?$/.test(values.rounds));
const timed=values.soak || values.rehearse;
if (timed) assert.ok(mode==='queue' && values.rounds==='1' && !(values.soak && values.rehearse));
const duration=values.soak?43200000:1000;
const rounds=timed?Infinity:Number(values.rounds);
if (rounds>1) assert.ok(global.gc,'Use --expose-gc to compare retained heap across rounds');
assert.ok(['idle','live','compile','both','queue'].includes(mode));
const queue=mode==='queue';
const compile=queue || mode==='both' || mode==='compile';
const interact=queue || mode==='both' || mode==='live';
const root=new URL('./',pathToFileURL(resolve('package.json')));
const {createStudioHost}=await import(new URL('examples/studio/host.js',root));
const users=queue ? ['compiler','preview','second','third'] : ['compiler','preview'];
const projects=users.map(user=>({tenant:'test',user,app:'lab.'+user,
  trusted:true,reviewer:'operator',signal:new AbortController().signal}));
let observeGrant;
const host=createStudioHost({projects,limits:queue ? {concurrency:2,maxQueued:1} : undefined,
  authorize({action,app}) {
    if (action==='qualify') observeGrant?.(app);
    return ['provision','open','live','qualify'].includes(action);
  }});

async function qualify(project) {
  const startMs=performance.now();
  const [checks,ansi,web,file,size,sha256]=await project.qualify({cols:40,rows:14});
  const endMs=performance.now();
  assert.equal(checks,'options > manifest > build > tests > ansi > web > package');
  assert.deepEqual([ansi,web],['ansi  40x14','web  40x14']);
  assert.ok(file.startsWith('taf-'+project.name+'-') && file.endsWith('.tgz'));
  assert.match(size,/^[1-9]\d* bytes$/);
  assert.match(sha256,/^[0-9a-f]{64}$/);
  return {startMs,endMs,elapsedMs:endMs-startMs,bundle:{file,size,sha256}};
}

// Submit all three requests in one turn. The pool rechecks a grant just
// before starting each operation. The waiter also gets periodic grant checks
// while queued, so count its dispatch only after the waiting list drains.
async function queuedQualifications(compilers) {
  const submitted=[],admitted=new Map();
  const requests=compilers.map(project=>{
    const request=qualify(project);
    const {running,queued}=host.stats();
    submitted.push({app:project.name,running,queued});
    return request;
  });
  observeGrant=app=>{
    if (admitted.has(app)) return;
    const {running,queued}=host.stats();
    if (admitted.size===2 && queued) return;
    admitted.set(app,{atMs:performance.now(),running,queued});
  };
  let jobs;
  try { jobs=await Promise.all(requests); }
  finally { observeGrant=undefined; }
  assert.deepEqual(submitted.map(s=>[s.running,s.queued]),[[1,0],[2,0],[2,1]]);
  assert.deepEqual([...admitted.keys()],submitted.map(s=>s.app),'Qualification admission order');
  assert.deepEqual([...admitted.values()].map(s=>[s.running,s.queued]),[[2,1],[2,1],[2,0]]);
  assert.equal(new Set(jobs.map(j=>j.bundle.sha256)).size,3);
  for (const [i,job] of jobs.entries()) {
    job.app=submitted[i].app;
    job.admittedMs=admitted.get(job.app).atMs;
    job.waitMs=job.admittedMs-job.startMs;
  }
  return {submitted,jobs};
}

async function measure(compiler,preview,...extra) {
  let frame,waiting,frames=0,sent=0,running=interact;
  const live=await preview.live({cols:80,rows:25,debug:true,onFrame(report) {
    frame=report;
    frames++;
    waiting?.resolve();
  }});
  const cues=['Intro','Verse','Chorus','Outro'];
  function checkCue(n) {
    assert.ok(frame.frame.ch.join('').includes((n%4+1)+' / 4  '+cues[n%4]),'Live cue out of order');
    assert.equal(frame.debug.transport.overflows,0);
  }
  checkCue(0);

  // One outstanding Enter, then 50 ms of think time after its matching frame.
  // A delayed dispatch and a delayed frame are separate measurements.
  const replies=[];
  async function keys() {
    let dueMs=performance.now();
    while (running) {
      waiting=Promise.withResolvers();
      const sentMs=performance.now();
      assert.equal(live.key({name:'enter'}),true);
      sent++;
      const timeout=setTimeout(()=>waiting.reject(Error('No live frame')),15000);
      try { await waiting.promise; }
      finally { clearTimeout(timeout); }
      const ackMs=performance.now();
      checkCue(sent);
      const {running:jobs,queued}=host.stats();
      replies.push({dueMs,sentMs,ackMs,jobs,queued});
      dueMs=ackMs+50;
      await wait(50);
    }
  }

  const job=queue ? queuedQualifications([compiler,...extra]) : compile ? qualify(compiler) : null;
  const batch=studioBatch({root,diagnose:true,detailed:true});
  // Keep the live worker active while the third qualification drains too.
  const load=queue ? Promise.all([batch,job]) : batch;
  const [gallery,qualification]=await Promise.all([batch,job,keys(),load.finally(()=>{running=false;})]);
  await live.close();
  assert.deepEqual(await live.finished,{});
  assert.equal(host.stats().running,0);
  assert.equal(host.stats().queued,0);
  assert.equal(frames,sent+1);
  assert.equal(replies.length,sent);
  assert.equal(gallery.peak,200);
  assert.equal(gallery.active,0);
  assert.equal(gallery.timedCaptures,200);
  assert.equal(gallery.inputSamples,1700);
  assert.equal(gallery.flushes,1900);
  assert.ok(gallery.eventLoop.samples>0);
  if (queue) {
    const [first,second,third]=qualification.jobs;
    // The first slot is released before its owner's promise resolves. Use
    // the waiter's admission, not a completion callback, as the boundary.
    qualification.twoRunningOneQueuedMs=Math.min(gallery.endMs,third.admittedMs)-
      Math.max(gallery.startMs,first.admittedMs,second.admittedMs);
    assert.ok(qualification.twoRunningOneQueuedMs>0);
  } else if (compile) {
    qualification.overlapMs=Math.min(qualification.endMs,gallery.endMs)-Math.max(qualification.startMs,gallery.startMs);
    assert.ok(qualification.overlapMs>0,'Job did not overlap gallery');
  }
  const during=replies.filter(r=>r.sentMs>=gallery.startMs && r.ackMs<=gallery.endMs);
  const withJob=during.filter(r=>r.jobs>0).length;
  if (queue) {
    qualification.liveWhileQueued=during.filter(r=>r.jobs===2 && r.queued===1).length;
    assert.ok(qualification.liveWhileQueued>0,'No live round trip with two jobs and a waiter');
  }
  if (interact) assert.ok(compile ? withJob>0 : during.length>0,'No live round trip during load');
  return {gallery,qualification,live:{sent,frames,overflows:frame.debug.transport.overflows,
    duringGallery:during.length,duringGalleryAndJob:withJob,...distribution(replies.map(r=>r.ackMs-r.sentMs)),
    scheduled:distribution(replies.map(r=>r.ackMs-r.dueMs))}};
}

function sample(closed) {
  const expected={running:0,queued:0,closed};
  assert.deepEqual(host.stats(),expected);
  if (host.previewStats) assert.deepEqual(host.previewStats(),expected);
  for (const project of projects) assert.equal(getEventListeners(project.signal,'abort').length,0);
  const workerPorts=process.getActiveResourcesInfo().filter(kind=>kind==='MessagePort').length;
  assert.equal(workerPorts,0);
  global.gc?.();
  const {rss,heapUsed}=process.memoryUsage();
  return {workerPorts,rss,heapUsed};
}

// Reopen the projects on one host to exercise queue and lease reuse. Only
// keep counters, so the probe itself cannot pin a previous round's reports.
let result,bundle;
const started=performance.now();
try {
  for (let round=1;round<=rounds;round++) {
    const leases=projects.map(owner=>host.open(owner));
    try { result=await measure(...leases.map(lease=>lease.project)); }
    finally { await Promise.all(leases.map(lease=>lease.close())); }
    if (compile) {
      const current=queue ? result.qualification.jobs.map(j=>j.bundle) : result.qualification.bundle;
      bundle ??= current;
      assert.deepEqual(current,bundle);
    }
    if (rounds>1) {
      await turn();
      const {gallery,live}=result;
      const elapsedMs=performance.now()-started;
      console.log(JSON.stringify({round,elapsedMs,...sample(false),inputs:gallery.inputSamples,
        flushes:gallery.flushes,p95CallerMaxMs:gallery.p95CallerMaxMs,
        maxInputMs:gallery.maxInputToFlushMs,over500ms:gallery.inputs.over500ms,liveKeys:live.sent,
        ...(queue && {qualification:result.qualification})}));
      if (timed && round>=2 && elapsedMs>=duration) break;
    }
  }
} finally { await host.close(); }
await turn();
console.log(JSON.stringify({...result,closed:sample(true)}));
