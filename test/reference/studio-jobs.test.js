import assert from 'node:assert/strict';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {replayBatch} from '../../examples/studio/scheduling.js';
import {createStudioJobs} from '../../examples/studio/jobs.js';

const root=fileURLToPath(new URL('../../',import.meta.url));

function fixture(t,options) {
  const base=mkdtempSync(join(tmpdir(),'taf jobs ü '));
  const jobs=createStudioJobs(options);
  t.after(async()=>{
    await jobs.close();
    rmSync(base,{recursive:true,force:true,maxRetries:5});
  });
  const directory=join(base,'project');
  mkdirSync(directory);
  mkdirSync(join(directory,'src'));
  mkdirSync(join(directory,'assets'));
  mkdirSync(join(directory,'node_modules','@lowtolerance'),{recursive:true});
  symlinkSync(root,join(directory,'node_modules','@lowtolerance','taf'),'junction');
  symlinkSync(join(root,'node_modules','typescript'),join(directory,'node_modules','typescript'),'junction');
  const write=(name,text)=>writeFileSync(join(directory,name),text);
  write('package.json','{"type":"module"}');
  write('taf.json',JSON.stringify({schema:1,id:'example.cues',version:'0.1.0',entry:'cues',label:'Cues',taf:'^1.4.0'}));
  write('tsconfig.json',JSON.stringify({compilerOptions:{
    target:'ES2022',lib:['ES2022'],module:'NodeNext',jsx:'react-jsx',jsxImportSource:'@lowtolerance/taf',
    types:[],strict:true,skipLibCheck:true,rootDir:'src',outDir:'dist',
  },include:['src/**/*.tsx']}));
  write('src/app.tsx',`
    import {runView,type ViewHost} from '@lowtolerance/taf'
    export default function app(ui:ViewHost) {
      return runView(ui,()=> <button onActivate={()=>{}}>Next cue</button>)
    }
  `);
  write('assets/intro.txt','Hello');
  return {jobs,directory,write,base};
}

test('Studio queue preserves compiler locations, private test environment and both qualification profiles',async t=>{
  const {jobs,directory,write}=fixture(t);
  const owner=Symbol();
  const build=await jobs.run(owner,'build',{directory});
  assert.deepEqual(build.files,['dist/app.js']);
  const previous=process.env.TAF_JOB_TEST_SENTINEL;
  process.env.TAF_JOB_TEST_SENTINEL='synthetic';
  try {
    write('src/check.mjs',`
      import assert from 'node:assert/strict';
      assert.equal(process.env.TAF_JOB_TEST_SENTINEL,undefined);
      assert.equal(process.env.NODE_OPTIONS,'--max-old-space-size=256 --max-semi-space-size=8');
      const {getHeapStatistics}=await import('node:v8');
      assert.ok(getHeapStatistics().heap_size_limit<=384*1024*1024);
      console.log('checked-application');
    `);
    const report=await jobs.run(owner,'test',{directory});
    assert.equal(report.passed,true,report.output);
    assert.match(report.output,/checked-application/);
    const result=await jobs.run(owner,'qualify',{directory,assets:['assets/intro.txt'],cols:40,rows:14});
    assert.equal(result.target,'1.4.0');
    assert.deepEqual(result.captures.map(c=>[c.profile,c.cols,c.rows]),[['ansi',40,14],['web',40,14]]);
    assert.equal(result.bundle.files,4);
    assert.ok(existsSync(join(directory,result.bundle.file)));
  } finally {
    if (previous===undefined) delete process.env.TAF_JOB_TEST_SENTINEL;
    else process.env.TAF_JOB_TEST_SENTINEL=previous;
  }
  write('src/app.tsx','export default function app() { missingName() }');
  await assert.rejects(jobs.run(owner,'build',{directory}),error=>{
    assert.equal(error.code,'TAF_COMPILE');
    assert.equal(error.diagnostics[0].file,'src/app.tsx');
    assert.equal(error.diagnostics[0].line,1);
    return true;
  });
});

test('Studio bounds active and queued work by owner and directory, cancels waiting jobs and rejects replaced roots',async t=>{
  const {jobs,directory,base}=fixture(t,{concurrency:1,maxQueued:1});
  const queued=join(base,'queued');
  mkdirSync(queued);
  const abort=new AbortController();
  const first=jobs.run('a','build',{directory});
  const waiting=jobs.run('b','build',{directory:queued,signal:abort.signal});
  assert.deepEqual(jobs.stats(),{running:1,queued:1,closed:false});
  await assert.rejects(jobs.run('a','build',{directory:base}),{code:'TAF_JOB_BUSY'});
  await assert.rejects(jobs.run('other','build',{directory}),{code:'TAF_JOB_BUSY'});
  await assert.rejects(jobs.run('other','build',{directory:base}),{code:'TAF_JOB_FULL'});
  abort.abort();
  assert.equal(jobs.stats().queued,0);
  const replaced=jobs.run('b','build',{directory:queued});
  await assert.rejects(waiting,{name:'AbortError'});
  await assert.rejects(jobs.run('b','build',{directory:base}),{code:'TAF_JOB_BUSY'});
  renameSync(queued,join(base,'old'));
  mkdirSync(queued);
  await Promise.all([first,assert.rejects(replaced,{code:'TAF_JOB_STALE'})]);
  assert.deepEqual(jobs.stats(),{running:0,queued:0,closed:false});
});

test('Studio caller abort stops a running nested test before the workspace is returned',async t=>{
  const {jobs,directory,write}=fixture(t,{concurrency:1});
  const beat=join(directory,'heartbeat');
  write('src/check.mjs',`
    import {writeFileSync} from 'node:fs';
    setInterval(()=>writeFileSync('heartbeat',String(Date.now())),30);
  `);
  const abort=new AbortController();
  const stopped=assert.rejects(jobs.run('a','test',{directory,signal:abort.signal}),{name:'AbortError'});
  try {
    const deadline=Date.now()+30000;
    while (!existsSync(beat) && Date.now()<deadline) await delay(30);
    assert.ok(existsSync(beat),'nested test started');
  } finally { abort.abort(); }
  await stopped;
  assert.deepEqual(jobs.stats(),{running:0,queued:0,closed:false});
  const last=readFileSync(beat,'utf8');
  await delay(180);
  assert.equal(readFileSync(beat,'utf8'),last);
});

test('Studio queue rejects bad options, enforces deadlines, and closes with pending work',async t=>{
  const {jobs,directory,base}=fixture(t,{concurrency:1,timeoutMs:1});
  assert.throws(()=>createStudioJobs({concurrency:0}),{code:'TAF_JOB_OPTIONS'});
  await assert.rejects(jobs.run('a','install',{directory}),{code:'TAF_JOB_OPTIONS'});
  await assert.rejects(jobs.run('a','qualify',{directory,assets:['assets/../secret']}),{code:'TAF_JOB_OPTIONS'});
  await assert.rejects(jobs.run('a','build',{directory}),{code:'TAF_JOB_TIMEOUT'});
  const running=assert.rejects(jobs.run('a','build',{directory}),{code:'TAF_JOB_CLOSED'});
  const queued=assert.rejects(jobs.run('b','build',{directory:base}),{code:'TAF_JOB_CLOSED'});
  await jobs.close();
  await Promise.all([running,queued]);
  assert.deepEqual(jobs.stats(),{running:0,queued:0,closed:true});
  await assert.rejects(jobs.run('a','build',{directory}),{code:'TAF_JOB_CLOSED'});
});

test('Studio refuses oversized test output and resumes the FIFO after a failed job',async t=>{
  const {jobs,directory,write,base}=fixture(t,{concurrency:1});
  write('src/check.mjs',"console.log('x'.repeat(300*1024))");
  const first=assert.rejects(jobs.run('a','test',{directory}),{code:'TAF_JOB_OUTPUT'});
  const next=assert.rejects(jobs.run('b','build',{directory:base}),{code:'TAF_CONFIG'});
  await Promise.all([first,next]);
  assert.deepEqual(jobs.stats(),{running:0,queued:0,closed:false});
});

test('Studio queue wait expires without starting a worker or cancelling its peer',async t=>{
  const {jobs,directory,base}=fixture(t,{concurrency:1,queueTimeoutMs:20});
  for (const limits of [{queueTimeoutMs:0},{refreshMs:0},{refreshMs:NaN}])
    assert.throws(()=>createStudioJobs(limits),{code:'TAF_JOB_OPTIONS'});
  let dispatched=false;
  const first=jobs.run('a','build',{directory});
  const second=jobs.run('b','build',{directory:base,beforeStart(){dispatched=true;}});
  await assert.rejects(second,{code:'TAF_JOB_WAIT'});
  assert.equal(dispatched,false);
  assert.equal(jobs.stats().queued,0);
  assert.deepEqual((await first).files,['dist/app.js']);
});

test('Studio periodically withdraws active and queued job grants and reuses the released slot',async t=>{
  const {jobs,directory,base}=fixture(t,{concurrency:1,refreshMs:20});
  const started=Promise.withResolvers();
  let allowed=true,dispatched=false;
  const checkGrant=()=>{ if (!allowed) throw Error('revoked'); };
  const active=assert.rejects(jobs.run('a','build',{directory,checkGrant,beforeStart:started.resolve}),/revoked/);
  const waiting=assert.rejects(jobs.run('b','build',{directory:base,checkGrant,beforeStart(){dispatched=true;}}),/revoked/);
  await started.promise;
  allowed=false;
  await Promise.all([active,waiting]);
  assert.equal(dispatched,false);
  assert.deepEqual(jobs.stats(),{running:0,queued:0,closed:false});
  await assert.rejects(jobs.run('a','build',{directory:base}),{code:'TAF_CONFIG'});
});

test('Studio paces gallery redraws until simultaneous compiler processes actually close',async t=>{
  const {jobs,directory}=fixture(t,{concurrency:1});
  const other=fixture(t,{concurrency:1});
  assert.equal(replayBatch(),4);
  const first=new AbortController(), second=new AbortController();
  const a=assert.rejects(jobs.run('a','build',{directory,signal:first.signal}),{name:'AbortError'});
  await Promise.resolve();
  assert.equal(replayBatch(),4);
  const b=assert.rejects(other.jobs.run('b','build',{directory:other.directory,signal:second.signal}),{name:'AbortError'});
  await Promise.resolve();
  assert.equal(replayBatch(),2);
  first.abort();
  assert.equal(replayBatch(),2,'a cancelling child still occupies capacity');
  second.abort();
  await Promise.all([a,b]);
  assert.equal(replayBatch(),4);
});
