import {existsSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {delimiter,join} from 'node:path';
import {home} from './registry.mjs';
import {Blocked,command,git,isolatedEnv,prepare} from './workspace.mjs';
import {run} from './proc.mjs';
import {probe} from './probe.mjs';
import {extract,failedTests,harnessInfo,hostInfo,judgeManual,loadEvidence,testCounts} from './results.mjs';
import {slopePerHour,round,writeJson} from './util.mjs';

const onPath = name => (process.env.PATH ?? process.env.Path ?? '').split(delimiter)
  .some(dir => ['','.exe','.cmd','.bat'].some(ext => existsSync(join(dir,name+ext))));

async function missing(need,space) {
  const [kind,what] = need.split(/:(.*)/);
  if (kind === 'command' && !onPath(what)) return what+' is not installed';
  if (kind === 'platform' && process.platform !== what) return 'needs '+what;
  if (kind === 'fixture' && space.fixtures[what] !== 'ready') return space.fixtures[what] ?? 'fixture '+what+' is missing';
  if (what === 'sqlite-authorizer') {
    const r = await run(space.node,['--input-type=module','-e',"import {DatabaseSync as D} from 'node:sqlite';process.exit(D.prototype.setAuthorizer&&D.prototype.deserialize?0:3)"],{cwd:space.ws,env:isolatedEnv(join(space.base,'env'),{node:space.node})});
    if (r.code !== 0) return `Node ${space.info.node} has no SQLite authorizer`;
  }
}

/** Run one command the way its own repository would, and judge it by exit code, survivors and tests that ran. */
export async function runCommand(space,scenario,name,{argv = scenario.command,signal,onSample,timeoutMs,sampleMs,heapFile,heapIn} = {}) {
  const [cmd,args] = command(argv,space.node), cwd = scenario.cwd ? join(space.ws,scenario.cwd) : space.cwd;
  const sampler = pathToFileURL(join(home,'drivers','heap.mjs')).href;
  // A tool that starts a server of its own passes these on, through a change to the disposable checkout.
  if (heapFile && heapIn !== 'server') args.unshift('--expose-gc','--import',sampler);
  const r = await run(cmd,args,{cwd,env:{...isolatedEnv(join(space.base,'jobs'),{node:space.node}),...(heapFile && {QUALIFY_HEAP:heapFile,QUALIFY_HEAP_MODULE:sampler})},log:space.log(name),timeoutMs:timeoutMs ?? (scenario.timeoutSec ?? 300)*1000,signal,onSample,sampleMs});
  const tests = testCounts(r.output), why = [], failed = failedTests(r.output);
  if (r.timedOut) why.push('timed out');
  else if (r.code !== 0) why.push(r.error ?? 'ended with '+(r.signal ?? 'code '+r.code));
  if (failed.length && r.code !== 0) why.push('failing: '+failed.slice(0,5).join('; ')+(failed.length > 5 ? ` and ${failed.length-5} more` : ''));
  if (r.survivors?.length) why.push(`${r.survivors.length} processes outlived it`);
  let status = why.length ? 'failed' : 'passed';
  if (status === 'passed' && tests && !tests.passed) { status = 'blocked'; why.push('every test was skipped'); }
  const own = extract(scenario,r.output);
  return {status,reason:why.join('. ') || undefined,durationMs:r.durationMs,...(tests && {tests}),
    metrics:{...(Object.keys(own).length && {reported:own}),process:r.process,cleanup:{processesLeft:r.survivors?.length ?? null}},exit:r};
}

const matches = (want,...names) => !want?.length || want.some(w => names.includes(w));
const records = () => loadEvidence(existsSync(join(home,'evidence')) ? readdirSync(join(home,'evidence')) : []);
const publicApp = app => ({id:app.id,name:app.name,repository:app.repository,visibility:app.visibility,status:app.status});
// Test names and messages from a private repository stay in the local log.
const discreet = (app,s) => app.visibility === 'private' && s.status === 'failed' && s.reason ? {...s,reason:s.reason.replace(/\.? ?failing: .*/s,'')+'. Details are in the local log only, because the repository is private'} : s;

export function newResult(lane,registry,extra = {}) {
  const taf = registry.lanes[lane].taf;
  return {schema:1,kind:'qualification',lane,laneTitle:registry.lanes[lane].title,tafCandidate:taf === 'declared' ? null : {id:taf,...registry.taf.candidates[taf]},
    startedAt:new Date().toISOString(),finishedAt:null,harness:harnessInfo(),host:hostInfo(),...extra,apps:[]};
}

export async function qualify({root,runDir,registry,profiles,lane,nodes,sources,apps,scenarios,profileIds,rounds,keep,say,signal}) {
  const result = newResult(lane,registry), evidence = records();
  for (const app of registry.apps.filter(a => matches(apps,a.id))) {
    if (signal?.aborted) break;
    const entry = {...publicApp(app),scenarios:[]};
    result.apps.push(entry);
    let space, trouble;
    say(`${app.name}: preparing ${app.lanes[lane].revision.slice(0,10)}`);
    try { space = await prepare({root,runDir,registry,app,lane,nodes,sources}); entry.pin = space.info; entry.fixtures = space.fixtures; }
    catch (error) {
      trouble = {status:error instanceof Blocked ? 'blocked' : 'failed',reason:'Setup: '+error.message};
      entry.pin = {revision:app.lanes[lane].revision,ref:app.lanes[lane].ref,taf:null};
      say('  '+trouble.status+': '+trouble.reason);
    }
    for (const scenario of app.scenarios) {
      if (scenario.lanes && !scenario.lanes.includes(lane)) continue;
      const base = {id:scenario.id,title:scenario.title,kind:scenario.kind}, wanted = matches(scenarios,scenario.id);
      const jobs = scenario.kind === 'probe' ? app.profiles.map(p => ({...base,profile:p.id,support:p.support,...(p.note && {profileNote:p.note})})) : [base];
      const lack = [];
      if (space && wanted) for (const need of scenario.needs ?? []) { const m = await missing(need,space); if (m) lack.push(m); }
      for (const job of jobs) {
        const started = Date.now();
        let r;
        if (scenario.kind === 'manual') r = space ? judgeManual(scenario,app,space.info,evidence) : {status:'untested',reason:scenario.reason};
        else if (scenario.kind === 'planned') r = {status:'untested',reason:scenario.reason};
        else if (!wanted || job.profile && !matches(profileIds,job.profile)) r = {status:'untested',reason:'Not selected for this run'};
        else if (signal?.aborted) r = {status:'untested',reason:'The run was stopped first'};
        else if (trouble) r = trouble;
        else if (lack.length) r = {status:'blocked',reason:lack.join('. ')};
        else if (scenario.kind === 'probe') r = await probe({space,adapter:app.adapter,profile:profiles[job.profile],name:job.profile,rounds,signal,actions:scenario.actions,paceMs:scenario.paceMs});
        else r = await runCommand(space,scenario,scenario.id,{signal});
        const {exit,lines,...kept} = discreet(app,r);
        if (kept.status === 'failed' && scenario.known) kept.reason += '. Known: '+scenario.known;
        entry.scenarios.push({...job,...kept});
        if (wanted && !['manual','planned'].includes(scenario.kind) && kept.reason !== 'Not selected for this run')
          say(`  ${kept.status.padEnd(8)} ${job.id}${job.profile ? ' / '+job.profile : ''}  ${((Date.now()-started)/1000).toFixed(1)}s${kept.reason ? '  '+kept.reason : ''}`);
      }
    }
    if (space) {
      // What a run leaves in its checkout. Installed packages, fixtures and ignored files do not count.
      entry.filesLeft = git(['-C',space.ws,'status','--porcelain']).split('\n').filter(Boolean).filter(l => !/node_modules|package(-lock)?\.json/.test(l) && !(app.fixtures ?? []).some(f => l.includes(f.path.split('/')[0])));
      if (app.vendoredTaf) entry.filesLeft = entry.filesLeft.filter(l => !l.includes(app.vendoredTaf) && !(app.tafPins ?? []).some(p => l.includes(p.file)));
      entry.filesLeft = entry.filesLeft.length;
      if (!keep) rmSync(space.base,{recursive:true,force:true,maxRetries:5,retryDelay:200});
    }
    writeJson(join(runDir,'results.json'),result);
  }
  result.finishedAt = new Date().toISOString();
  writeJson(join(runDir,'results.json'),result);
  return result;
}

// Growth over a minute is noise. Fit a line only to runs long enough to show a trend.
export function memoryTrend(points,warmupSec,what) {
  const kept = points.filter(p => p[0] >= warmupSec), span = kept.length ? kept.at(-1)[0]-kept[0][0] : 0;
  if (span < 300) return {of:what,megabytesPerHour:null,note:'Needs at least five minutes after warm-up'};
  return {of:what,megabytesPerHour:round(slopePerHour(kept)/1048576,1),fittedSeconds:Math.round(span),points:kept.length,firstMB:round(kept[0][1]/1048576,1),lastMB:round(kept.at(-1)[1]/1048576,1)};
}

/** Change a setting in the disposable checkout. A pattern that is not there exactly once is an error, not a no-op. */
export function adjust(ws,changes = []) {
  for (const {file,find,replace} of changes) {
    const path = join(ws,file), text = readFileSync(path,'utf8');
    if (text.split(find).length !== 2) throw Error(`${file} does not contain "${find}" exactly once`);
    writeFileSync(path,text.replace(find,() => replace));
  }
}

/** Several apps at once on one machine, for a set time. */
export async function mixed({root,runDir,registry,profiles,lane,nodes,sources,workload,seconds = workload.seconds,keep,say,signal}) {
  const plan = {...workload,seconds}, result = newResult(lane,registry,{kind:'mixed',workload:plan});
  const spaces = new Map();
  for (const part of plan.parts) {
    if (spaces.has(part.app)) continue;
    const app = registry.apps.find(a => a.id === part.app);
    if (!app) throw Error('Unknown app '+part.app);
    say(app.name+': preparing');
    try { spaces.set(app.id,{app,space:await prepare({root,runDir,registry,app,lane,nodes,sources})}); }
    catch (error) { spaces.set(app.id,{app,trouble:{status:error instanceof Blocked ? 'blocked' : 'failed',reason:'Setup: '+error.message}}); }
  }
  for (const {app,space} of spaces.values()) result.apps.push({...publicApp(app),pin:space?.info ?? {revision:app.lanes[lane].revision,taf:null},scenarios:[]});
  say(`Running ${plan.parts.reduce((s,p) => s+p.callers,0)} callers for ${seconds} s`);
  const began = performance.now(), warmup = Math.min(plan.warmupSeconds ?? 60,seconds/3), totals = new Map();
  const save = () => writeJson(join(runDir,'results.json'),result);
  const interval = setInterval(() => {
    const at = Math.round((performance.now()-began)/1000);
    result.progress = {seconds:at}; save();
    if (at%60 < 10) say(`  ${at} s, ${round([...totals.values()].reduce((s,v) => s+v,0)/1048576,0)} MB in use`);
  },10000);
  const sampleMs = seconds > 1800 ? 10000 : seconds > 300 ? 5000 : 1000;
  await Promise.all(plan.parts.map(async (part,i) => {
    const {app,space,trouble} = spaces.get(part.app), entry = result.apps.find(a => a.id === app.id);
    const base = {id:'mixed-'+(i+1),title:part.title ?? `${part.callers} callers`,kind:part.command ? 'load' : 'probe',callers:part.callers,...(part.profile && {profile:part.profile}),...(part.adjust && {adjusted:part.adjust.map(a => a.why)})};
    const lack = [];
    if (space) for (const f of app.fixtures ?? []) if (space.fixtures[f.id] !== 'ready') lack.push(space.fixtures[f.id]);
    const points = [], live = [], onSample = s => { points.push([s.seconds,s.rss]); totals.set(i,s.rss); };
    let r;
    if (trouble) r = trouble;
    else if (lack.length) r = {status:'blocked',reason:lack.join('. ')};
    else if (part.command) {
      const like = app.scenarios.find(s => s.id === part.like), heapFile = part.heap && join(space.base,`heap-${i}.jsonl`);
      adjust(space.ws,part.adjust);
      r = await runCommand(space,{...part,extract:part.extract ?? like?.extract,json:like?.json},'mixed-'+i,
        {argv:part.command.map(a => a.replace('{seconds}',seconds).replace('{callers}',part.callers)),signal,onSample,sampleMs,timeoutMs:(seconds+600)*1000,heapFile,heapIn:part.heap});
      if (heapFile && existsSync(heapFile)) for (const l of readFileSync(heapFile,'utf8').trim().split('\n')) { const m = JSON.parse(l); live.push([m.seconds,m.live]); }
    }
    else r = await probe({space,adapter:app.adapter,profile:profiles[part.profile],name:`mixed-${i}`,callers:part.callers,rounds:1,paceMs:part.paceMs ?? 1000,rampMs:(plan.rampSeconds ?? 5)*1000,
      durationMs:seconds*1000,seed:plan.seed+i,sampleMs,timeoutMs:(seconds+300)*1000,onSample,signal,onLine:m => { if (m.t === 'heap') live.push([m.seconds,m.live]); }});
    totals.set(i,0);
    const {exit,lines,...kept} = discreet(app,r);
    if (kept.metrics) kept.metrics.memoryTrend = live.length || !part.command ? memoryTrend(live,warmup,'live heap') : memoryTrend(points,warmup,'process size');
    if (exit?.stopped) Object.assign(kept,{status:'untested',reason:`Stopped after ${Math.round(exit.durationMs/1000)} of ${seconds} seconds`});
    entry.scenarios.push({...base,...kept});
    say(`  ${kept.status.padEnd(8)} ${app.name}, ${base.title}${kept.reason ? '  '+kept.reason : ''}`);
  }));
  clearInterval(interval);
  result.completedSeconds = Math.round((performance.now()-began)/1000);
  delete result.progress;
  for (const {space} of spaces.values()) if (space && !keep) rmSync(space.base,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  result.finishedAt = new Date().toISOString();
  save();
  return result;
}
