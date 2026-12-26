// One process, one app, any number of callers. Started by lib/probe.mjs with a job file.
// Reports JSON lines. TAF and the app both come from the workspace, never from this checkout.
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {monitorEventLoopDelay} from 'node:perf_hooks';
import {setTimeout as sleep} from 'node:timers/promises';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {CountingTerminal} from './terminal.mjs';

const job = JSON.parse(readFileSync(process.argv[2],'utf8'));
const say = message => process.stdout.write(JSON.stringify(message)+'\n');
const resolver = createRequire(join(job.cwd,'package.json'));
const load = name => import(pathToFileURL(name.startsWith('@') ? resolver.resolve(name) : join(job.cwd,name)));
const [{TerminalSession},{runApp},{makeCaps}] = await Promise.all(['session','runtime','term/caps'].map(n => load('@lowtolerance/taf/'+n)));
const {default:adapter} = await import(`./apps/${job.adapter}.mjs`);

const READY_MS = 30000, ACTION_MS = 10000, LEAVE_MS = 5000, GIVE_UP = 3;
// A repeatable stream per caller, so two revisions get the same keys at the same moments.
function random(seed) {
  let s = Math.imul(seed+1,2654435761)>>>0;
  return () => (s = (Math.imul(1664525,s)+1013904223)>>>0)/4294967296;
}
// Wait for a promise, but not for ever, and leave no timer behind to be mistaken for the app's.
async function within(promise,ms) {
  let timer;
  await Promise.race([promise,new Promise(r => { timer = setTimeout(r,ms); })]);
  clearTimeout(timer);
}
const mean = v => v.length ? v.reduce((a,b) => a+b,0)/v.length : 0;
const dir = mkdtempSync(join(tmpdir(),'probe-'));
const shared = await adapter.setup?.({load,dir}) ?? {};

async function call(id,{until,actions}) {
  const p = job.profile, caps = makeCaps(p.caps,p.overrides), terminal = new CountingTerminal({...p,caps});
  const out = {id,latency:[],misses:0,startupMs:null,frames:0,bytes:0,seconds:0,error:null,cleanup:null};
  const start = performance.now();
  let waiting, session, app, deliveredAt = start;
  const text = () => {
    const {ch,cols,rows} = session.screen;
    return Array.from({length:rows},(_,y) => ch.slice(y*cols,y*cols+cols).join('')).join('\n');
  };
  // Time stops when the bytes holding the expected result have crossed the line, not when they were queued.
  const look = () => { if (waiting && (session || app?.run) && waiting.check(text)) waiting.done(deliveredAt); };
  terminal.onWrite = (_,at) => { deliveredAt = at; look(); };
  const expect = (check,ms) => new Promise((resolve,reject) => {
    const timer = setTimeout(() => { waiting = undefined; reject(Error('nothing matched within '+ms+' ms')); },ms);
    waiting = {check,done(at) { clearTimeout(timer); waiting = undefined; resolve(at); }};
    look();
  });
  app = await adapter.open({load,dir,id,shared,profile:p,caps,changed:look});
  const next = random(job.seed*1000+id);
  let ended = false, failure;
  if (!app.run) session = new TerminalSession(terminal,{maxKeys:4096});
  const done = (app.run ? app.run(terminal) : runApp(session,app.app,app.services ?? {}))
    .then(v => { ended = true; return v; },e => { ended = true; failure = e; });
  try {
    await expect(app.ready,READY_MS);
    out.startupMs = performance.now()-start;
    for (const {send,see,waitMs,everyMs,steadyMs} of app.enter ?? []) {
      const until = performance.now()+READY_MS;
      do {
        terminal.send(send);
        if (waitMs) await sleep(waitMs);
        const again = everyMs && setInterval(() => terminal.send(send),everyMs);
        try { if (see) await expect(see,READY_MS); } finally { clearInterval(again); }
        // A repeated key can land just after the screen it was meant to reach. See that it stays.
        if (steadyMs) await sleep(steadyMs);
      } while (steadyMs && !see(text) && performance.now() < until);
    }
    app.settled?.();
    const count = app.frames ?? (() => terminal.writes), bytes = terminal.bytes, frames = count(), blocked = terminal.blocked, began = performance.now();
    let lost = 0;
    const steps = app.steps({random:next,terminal});
    for (let n = 0; until ? performance.now() < until : n < actions; n++) {
      if (ended) throw failure ?? Error('the app ended by itself');
      const {send,see} = steps.next().value, seen = expect(see,ACTION_MS), sent = performance.now();
      terminal.send(send);
      try { out.latency.push(await seen-sent); lost = 0; }
      catch { out.misses++; if (++lost === GIVE_UP) throw Error(`${GIVE_UP} keys in a row had no visible effect`); }
      await sleep(job.paceMs*(0.5+next()));
    }
    out.seconds = (performance.now()-began)/1000;
    Object.assign(out,{bytes:terminal.bytes-bytes,frames:count()-frames,blocked:terminal.blocked-blocked,extra:app.stats?.()});
  } catch (error) {
    out.error = String((failure ?? error)?.message ?? error).slice(0,300);
  }
  // Half the callers say goodbye and half hang up. Both must free everything.
  const polite = id%2 === 0 && !ended;
  if (polite) for (const key of app.leave) { terminal.send(key); await sleep(120); }
  if (polite) await within(done,LEAVE_MS);
  const left = ended;
  terminal.close();
  await within(done,LEAVE_MS);
  await app.close?.();
  out.cleanup = {leave:polite ? 'quit' : 'hang up',quit:!polite || left,ended,sessionClosed:session ? session.closed : ended};
  if (!ended && !out.error) out.error = 'the app was still running '+LEAVE_MS+' ms after the connection closed';
  if (polite && !left && !out.error) out.error = 'the app ignored its own quit key';
  return out;
}

const heap = () => { globalThis.gc?.(); globalThis.gc?.(); return process.memoryUsage().heapUsed; };
const resources = () => process.getActiveResourcesInfo().filter(r => !/^(PipeWrap|TTYWrap|FSReqPromise)$/.test(r));

async function round(n,plan) {
  const loop = monitorEventLoopDelay({resolution:5}), cpu = process.cpuUsage(), start = performance.now();
  loop.enable();
  const calls = [];
  for (let i = 0; i < job.callers; i++) {
    calls.push(call(n*job.callers+i,plan));
    if (job.rampMs) await sleep(job.rampMs/job.callers);
  }
  const results = await Promise.all(calls), used = process.cpuUsage(cpu), wall = performance.now()-start;
  loop.disable();
  const ok = results.filter(r => !r.error), live = ok.filter(r => r.seconds > 0);
  return {
    round:n,wallMs:wall,cpuPercent:(used.user+used.system)/wall/10,loopP99Ms:loop.percentile(99)/1e6,
    startupMs:ok.map(r => r.startupMs),latencyMs:ok.flatMap(r => r.latency),misses:results.reduce((s,r) => s+r.misses,0),
    errors:results.filter(r => r.error).map(r => r.error),callers:results.length,
    bytesPerSecond:mean(live.map(r => r.bytes/r.seconds)),framesPerSecond:mean(live.map(r => r.frames/r.seconds)),
    blockedWrites:results.reduce((s,r) => s+(r.blocked ?? 0),0),extra:live.find(r => r.extra)?.extra,
    left:results.filter(r => !r.cleanup.ended).length,openSessions:results.filter(r => !r.cleanup.sessionClosed).length,
  };
}

try {
  say({t:'start',adapter:job.adapter,node:process.version,animated:!!adapter.animated,measures:adapter.measures});
  // The first call fills caches and compiles code. Its times are left out of every figure.
  if (job.warmup !== false) { const w = await round(-1,{actions:Math.min(10,job.actions ?? 10)}); say({t:'warmup',errors:w.errors}); }
  const before = {heap:heap(),resources:resources().length};
  if (job.durationMs) {
    // Process size grows in steps and rarely shrinks. What is still in use after a collection shows a leak.
    const began = performance.now(), timer = setInterval(() => say({t:'heap',seconds:(performance.now()-began)/1000,live:heap()}),job.heapMs ?? 30000);
    say({t:'round',...await round(0,{until:performance.now()+job.durationMs})});
    clearInterval(timer);
  } else for (let n = 0; n < job.rounds; n++) say({t:'round',...await round(n,{actions:job.actions}),heapAfter:heap()});
  await sleep(300);
  say({t:'end',heapBefore:before.heap,heapAfter:heap(),resourcesBefore:before.resources,resourcesAfter:resources().length,resources:resources()});
} finally {
  await shared.close?.();
  rmSync(dir,{recursive:true,force:true,maxRetries:3});
}
// Do not call process.exit: an app that keeps the process alive has not cleaned up.
