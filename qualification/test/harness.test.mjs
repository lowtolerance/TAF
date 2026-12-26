// Offline and quick: no clones, no installs. The apps themselves are tested by running the harness.
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {home,loadRegistry,problems} from '../lib/registry.mjs';
import {STATUSES,tally,verdict} from '../lib/status.mjs';
import {distribution,slopePerHour,compareVersions,readJson} from '../lib/util.mjs';
import {parseWindowsTable,descendants,processSource,run} from '../lib/proc.mjs';
import {extract,failedTests,judgeManual,publicCopy,testCounts} from '../lib/results.mjs';
import {compare} from '../lib/compare.mjs';
import {digestProbe} from '../lib/probe.mjs';
import {adjust,memoryTrend} from '../lib/runner.mjs';
import {isolatedEnv,pickNode,Blocked} from '../lib/workspace.mjs';
import {parsePin} from '../lib/audit.mjs';
import {report} from '../lib/report.mjs';
import {CountingTerminal} from '../drivers/terminal.mjs';

const {registry} = loadRegistry(), profiles = readJson(home+'profiles.json');

test('the registry covers all eight apps with exact pins, adapters and workloads',() => {
  assert.deepEqual(registry.apps.map(a => a.id).sort(),['carrier','dcc','nightline','office','sqlite-browser','taf','taf-doom','taf-sci']);
  for (const a of registry.apps) if (a.adapter) assert.ok(existsSync(join(home,'drivers/apps',a.adapter+'.mjs')),a.id);
  for (const f of readdirSync(join(home,'workloads'))) for (const p of readJson(join(home,'workloads',f)).parts) {
    const app = registry.apps.find(a => a.id === p.app);
    assert.ok(app,f+' '+p.app);
    assert.ok(p.command ? app.scenarios.some(s => s.id === p.like) : profiles.profiles[p.profile],f+' '+p.app);
  }
});
test('a registry with a loose pin, a claimed status or an unknown profile is refused',() => {
  const bad = structuredClone(registry);
  bad.apps[0].lanes.candidate.revision = 'main';
  bad.apps[1].status = 'qualified';
  bad.apps[0].profiles[0].id = 'syncterm';
  const found = problems(bad,profiles).join('\n');
  assert.match(found,/full commit SHA/); assert.match(found,/only accepts candidate/); assert.match(found,/unknown profile syncterm/);
});
test('blocked and untested never add up to a pass',() => {
  const s = (...v) => v.map(status => ({status}));
  assert.equal(verdict(s('passed')),'all scenarios passed');
  assert.equal(verdict(s('passed','untested')),'incomplete');
  assert.equal(verdict(s('passed','blocked','untested')),'blocked');
  assert.equal(verdict(s('passed','blocked','failed')),'failed');
  assert.equal(verdict([]),'incomplete');
  assert.throws(() => tally(s('skipped')));
  assert.equal(STATUSES.length,4);
});
test('manual scenarios need complete evidence for the same revisions',() => {
  const scenario = {id:'physical-terminals',reason:'Needs a person'}, app = {id:'taf'}, info = {revision:'a',taf:{revision:'b'}};
  const full = {schema:1,app:'taf',scenario:'physical-terminals',appRevision:'a',tafRevision:'b',date:'2026-12-26',person:'Someone',client:'X',clientVersion:'1',os:'Y',encoding:'CP437',result:'passed',notes:'n'};
  assert.equal(judgeManual(scenario,app,info,[]).status,'untested');
  assert.equal(judgeManual(scenario,app,info,[{...full,person:''}]).status,'untested');
  assert.equal(judgeManual(scenario,app,info,[{...full,tafRevision:'old'}]).status,'untested');
  assert.equal(judgeManual(scenario,app,info,[full]).status,'passed');
  assert.equal(judgeManual(scenario,app,info,[full,{...full,result:'failed'}]).status,'failed');
});
test('numbers come out of printed and JSON reports',() => {
  assert.deepEqual(extract({extract:{p95:'p95: (\\d+)',gone:'nope (\\d+)'}},'{ p50: 5, p95: 54 }'),{p95:54});
  assert.deepEqual(extract({json:{all:'runs.*.ms.p95',one:'top'}},'log line\n'+JSON.stringify({top:3,runs:[{ms:{p95:1}},{ms:{p95:2}}]},null,2)),{all:[1,2],one:3});
  assert.deepEqual(extract({json:{cpu:'cpu'}},'{"cpu":1}\n{"cpu":2}\ndone'),{cpu:2});
  assert.deepEqual(testCounts('ℹ tests 3\nℹ pass 2\nℹ fail 0\nℹ cancelled 0\nℹ skipped 1\n# tests 1\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n'),{tests:4,passed:3,failed:0,skipped:1});
  assert.equal(testCounts('ok  something'),null);
  assert.deepEqual(failedTests('✖ breaks (3.2ms)\n✖ failing tests:\n✖ breaks (3.2ms)'),['breaks']);
});
test('statistics',() => {
  const d = distribution(Array.from({length:100},(_,i) => i+1));
  assert.deepEqual([d.p50,d.p95,d.p99,d.max],[50,95,99,100]);
  assert.equal(distribution([]),null);
  assert.equal(Math.round(slopePerHour(Array.from({length:10},(_,i) => [i*60,i]))),60);
  assert.equal(memoryTrend([[0,1],[60,2]],10,'x').megabytesPerHour,null);
  assert.equal(memoryTrend(Array.from({length:20},(_,i) => [i*60,i*1048576]),60,'x').megabytesPerHour,60);
  assert.ok(compareVersions('24.9.0','24.22.0') < 0);
});
test('regressions need the same machine, three rounds and a majority',() => {
  const make = (p95,cpu = 'x') => ({host:{platform:'linux',arch:'x64',cpu,cores:2},apps:[{id:'taf',pin:{node:'24'},scenarios:[{id:'p',profile:'q',metrics:{inputLatencyMs:{roundsP95:p95}}}]}]});
  const verdictOf = (a,b) => compare(a,b).rows[0].verdict;
  assert.equal(verdictOf(make([10,10,10]),make([12,12,9])),'slower');
  assert.equal(verdictOf(make([10,10,10]),make([12,9,9])),'within 10%');
  assert.equal(verdictOf(make([0.6,0.6,0.6]),make([0.7,0.7,0.7])),'within noise');
  assert.equal(verdictOf(make([10,10,10]),make([12])),'too few rounds');
  assert.equal(verdictOf(make([10,10,10]),make([99,99,99],'y')),'not comparable');
});
test('a probe with errors, lost keys or no measurements fails',() => {
  const round = {t:'round',errors:[],misses:0,latencyMs:[1],callers:1,startupMs:[1],bytesPerSecond:1,framesPerSecond:1,blockedWrites:0,cpuPercent:1,loopP99Ms:1,left:0,openSessions:0};
  const end = {t:'end',heapBefore:1,heapAfter:2,resourcesBefore:1,resourcesAfter:1}, exit = {code:0,survivors:[]};
  assert.equal(digestProbe([round,end],exit).status,'passed');
  assert.equal(digestProbe([{...round,misses:1},end],exit).status,'failed');
  assert.equal(digestProbe([{...round,errors:['x']},end],exit).status,'failed');
  assert.equal(digestProbe([{...round,left:1},end],exit).status,'failed');
  assert.equal(digestProbe([round,end],{...exit,survivors:[5]}).status,'failed');
  assert.equal(digestProbe([],exit).status,'failed');
});
test('app environments carry no secrets and point home inside the work folder',() => {
  const dir = mkdtempSync(join(tmpdir(),'qualify-env-'));
  process.env.QUALIFY_FAKE_TOKEN = 'secret';
  try {
    const env = isolatedEnv(dir,{node:process.execPath});
    assert.ok(!JSON.stringify(env).includes('secret'));
    for (const name of ['HOME','USERPROFILE','APPDATA','TMPDIR','TEMP']) assert.ok(env[name].startsWith(dir),name);
    assert.equal(env.HTTPS_PROXY,undefined);
  } finally { delete process.env.QUALIFY_FAKE_TOKEN; rmSync(dir,{recursive:true,force:true}); }
});
test('a missing Node blocks',() => {
  assert.equal(pickNode([process.execPath],'22.0.0'),process.execPath);
  assert.throws(() => pickNode([process.execPath],'99.0.0'),Blocked);
});
test('TAF pins are read from manifests',() => {
  assert.deepEqual(parsePin({dependencies:{'@lowtolerance/taf':'github:lowtolerance/TAF#'+'a'.repeat(40)}}),{revision:'a'.repeat(40)});
  assert.deepEqual(parsePin({dependencies:{'@lowtolerance/taf':'github:lowtolerance/TAF#semver:^1.0.0'}}),{range:'semver:^1.0.0'});
  assert.equal(parsePin({}),undefined);
});
test('process trees: Windows rows parse and a reused parent id is not a child',() => {
  const table = parseWindowsTable('10,1,10000,20000,4096,500\r\n11,10,0,0,100,600\r\n12,10,0,0,100,400\r\njunk');
  assert.equal(table.get(10).cpuMs,3);
  const ids = descendants(table,10).map(p => p.pid);
  assert.ok(ids.includes(11));
  if (process.platform === 'win32') assert.ok(!ids.includes(12));
});
test('run measures, times out and stops a process that was left behind',{timeout:60000},async () => {
  const ok = await run(process.execPath,['-e','const e=Date.now()+1500;while(Date.now()<e);console.log("done");setTimeout(()=>{},3000)'],{env:process.env});
  assert.equal(ok.code,0); assert.match(ok.output,/done/);
  assert.ok(!ok.survivors?.length);
  // PowerShell can take longer to start than this program runs. Then there are no figures, never wrong ones.
  if (processSource === '/proc') assert.ok(ok.process);
  if (ok.process) { assert.ok(ok.process.peakRssBytes > 1e7); assert.ok(ok.process.cpuMs > 0); }
  const slow = await run(process.execPath,['-e','setInterval(()=>{},1000)'],{env:process.env,timeoutMs:500});
  assert.equal(slow.timedOut,true); assert.notEqual(slow.code,0);
  if (processSource === '/proc') {
    const left = await run(process.execPath,['-e',"require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{detached:true,stdio:'ignore'}).unref();setTimeout(()=>{},900)"],{env:process.env});
    assert.equal(left.survivors.length,1);
    await new Promise(r => setTimeout(r,100));
    assert.throws(() => { if (readFileSync(`/proc/${left.survivors[0]}/stat`,'utf8').includes(') Z ')) throw Error('gone'); });
  }
});
test('a slow line delays delivery, asks the app to wait and then drains',async () => {
  const t = new CountingTerminal({cols:80,rows:24,caps:{},bytesPerSecond:1000});
  let at; t.onWrite = (_,when) => { at = when; };
  const now = performance.now();
  assert.equal(t.write(Buffer.alloc(200)),false);
  assert.ok(at-now > 190);
  await new Promise(r => t.once('drain',r));
  t.close();
  const fast = new CountingTerminal({cols:80,rows:24,caps:{}});
  assert.equal(fast.write(Buffer.alloc(1e6)),true);
  fast.close();
});
test('reports name every outcome and disclaim real terminals',() => {
  const text = report({kind:'qualification',laneTitle:'Lane',startedAt:'now',finishedAt:'later',tafCandidate:null,harness:{},host:{cpu:'c',cores:1,memoryBytes:1,platform:'p',arch:'a',release:'r'},
    apps:[{id:'x',name:'X',pin:{revision:'a'.repeat(40)},scenarios:[{id:'a',kind:'suite',title:'A',status:'blocked',reason:'no dosbox'},{id:'b',kind:'manual',title:'B',status:'untested',reason:'nobody'}]}]});
  assert.match(text,/0 passed, 0 failed, 1 blocked, 1 untested/); assert.match(text,/no dosbox/); assert.match(text,/nobody/); assert.match(text,/no physical or third-party terminal/);
});
test('a public copy keeps outcomes of private apps and drops what was measured',() => {
  const scenario = {id:'a',title:'A',kind:'load',status:'passed',durationMs:5,tests:{tests:9},metrics:{reported:{p95:123}}};
  const copy = publicCopy({apps:[{id:'x',visibility:'private',scenarios:[scenario]},{id:'y',visibility:'public',scenarios:[scenario]}]});
  assert.deepEqual(copy.apps[0].scenarios,[{id:'a',title:'A',kind:'load',status:'passed'}]);
  assert.deepEqual(copy.apps[1].scenarios,[scenario]);
});
test('committed baselines hold no measurements from private apps',() => {
  for (const f of readdirSync(join(home,'baselines')).filter(f => f.endsWith('.json')))
    for (const a of readJson(join(home,'baselines',f)).apps) if (a.visibility === 'private') for (const s of a.scenarios) assert.ok(!s.metrics && !s.tests && !s.durationMs,f+' '+a.id);
});
test('a setting that has moved is an error',() => {
  const dir = mkdtempSync(join(tmpdir(),'qualify-set-'));
  try {
    writeFileSync(join(dir,'c.js'),'idle: 15, other: 1');
    adjust(dir,[{file:'c.js',find:'idle: 15',replace:'idle: 99'}]);
    assert.equal(readFileSync(join(dir,'c.js'),'utf8'),'idle: 99, other: 1');
    assert.throws(() => adjust(dir,[{file:'c.js',find:'idle: 15',replace:'x'}]),/exactly once/);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
