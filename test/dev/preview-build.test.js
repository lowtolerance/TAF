import assert from 'node:assert/strict';
import {once} from 'node:events';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {pathToFileURL} from 'node:url';
import {Worker} from 'node:worker_threads';
import {createPreviewBuilder} from '../../src/dev/build-preview.js';
import {root,writeStarter} from '../../src/dev/project.js';

function project(t,template) {
  const dir = mkdtempSync(join(tmpdir(),'taf live #'));
  writeStarter(dir,'preview',template,'unused.tgz');
  mkdirSync(join(dir,'node_modules','@lowtolerance'),{recursive:true});
  symlinkSync(root,join(dir,'node_modules','@lowtolerance','taf'),'junction');
  symlinkSync(join(root,'node_modules','typescript'),join(dir,'node_modules','typescript'),'junction');
  const builder = createPreviewBuilder(dir);
  t.after(async()=>{
    await builder.close();
    rmSync(dir,{recursive:true,force:true,maxRetries:5});
  });
  return {builder,dir,entry:join(dir,'src','app.'+template)};
}

// Install the same loader in a disposable worker so private module caches
// and loading hooks never affect another test or an earlier generation.
async function run(entry,files) {
  const worker = new Worker(new URL('data:text/javascript,'+encodeURIComponent(`
    import {parentPort,workerData} from 'node:worker_threads';
    import {loadApp} from '${new URL('../../src/dev/load.js',import.meta.url)}';
    import {captureApp} from '${new URL('../../src/testing/index.js',import.meta.url)}';
    const app = await loadApp({entry:workerData.entry,exportName:'default'},workerData.files);
    const {text,inspector,result} = await captureApp(app,{inspect:true});
    parentPort.postMessage({text,inspector,result});
  `)),{workerData:{entry,files},execArgv:[]});
  // A result can arrive while V8 is still completing the top-level await.
  // Let a successful fixture finish naturally before releasing its loader.
  let message;
  worker.once('message',value=>{ message = value; });
  try {
    const [code] = await once(worker,'exit',{signal:AbortSignal.timeout(30000)});
    assert.equal(code,0);
    assert.ok(message,'Preview fixture exited before sending the capture');
    return message;
  } finally {
    if (worker.threadId!==-1) await worker.terminate();
  }
}

test('typed builds use incremental emit, isolate failed saves and keep JSX source locations',async t=>{
  const {builder,dir,entry} = project(t,'tsx');
  const cues = join(dir,'src','cues.ts'), config = join(dir,'tsconfig.json');
  const original = readFileSync(config,'utf8');
  rmSync(config);
  await assert.rejects(builder.build(),{code:'TAF_CONFIG'});
  writeFileSync(config,'{ malformed');
  await assert.rejects(builder.build(),error=>{
    assert.equal(error.code,'TAF_COMPILE');
    const [diagnostic] = error.diagnostics;
    assert.equal(diagnostic.file,'tsconfig.json');
    assert.equal(diagnostic.line,1);
    assert.ok(diagnostic.column>0);
    return true;
  });
  writeFileSync(config,original);
  const first = await builder.build();
  assert.equal(first.total,2);
  assert.equal(first.rebuilt,2);
  assert.ok(first.files.has(pathToFileURL(entry).href));
  const warm = await builder.build();
  assert.equal(warm.rebuilt,0);
  assert.deepEqual(warm.files,first.files);
  warm.files.clear(); // The returned map has no authority over the worker cache.
  writeFileSync(cues,"export const cues: readonly string[] = ['Soundcheck']");
  const updated = await builder.build();
  assert.equal(updated.total,2);
  // TypeScript may conservatively re-emit the dependent app on a data edit.
  assert.ok(updated.rebuilt >= 1 && updated.rebuilt <= 2);
  writeFileSync(entry,readFileSync(entry,'utf8').replace('Set List','New Set'));
  const layout = await builder.build();
  assert.equal(layout.rebuilt,1);
  assert.ok(layout.files.get(pathToFileURL(entry).href).includes('New Set'));
  writeFileSync(cues,'export const cues: readonly string[] = [5]');
  await assert.rejects(builder.build(),error=>{
    assert.equal(error.code,'TAF_COMPILE');
    assert.ok(error.diagnostics.some(d=>d.code==='TS2322' && d.file==='src/cues.ts' && d.line===1 && d.column>0));
    return true;
  });
  const old = await run(entry,first.files);
  assert.match(old.text,/Intro/);
  assert.match(old.inspector.tree[0].location,/^app\.tsx:\d+:\d+$/);
  assert.match((await run(entry,updated.files)).text,/Soundcheck/);
  writeFileSync(cues,"export const cues: readonly string[] = ['Repaired']");
  const fixed = await builder.build();
  assert.match((await run(entry,fixed.files)).text,/Repaired/);
  assert.equal(existsSync(join(dir,'dist')),false);
  assert.equal(existsSync(join(dir,'tsconfig.tsbuildinfo')),false);
});

test('preview resolves JSX imports and isolates lazy modules across renames and deletions',async t=>{
  const {builder,dir,entry} = project(t,'jsx');
  const first = await builder.build();
  assert.match((await run(entry,first.files)).text,/Count  0/);
  const lazy = join(dir,'src','lazy.js');
  writeFileSync(lazy,'export const n = 5');
  writeFileSync(entry,"export default async function app(){return (await import('./lazy.js')).n}");
  const delayed = await builder.build();
  assert.equal(delayed.total,3);
  rmSync(lazy);
  await assert.rejects(builder.build(),{code:'TAF_COMPILE'});
  writeFileSync(entry,"export default async function app(){const file='./lazy.js';return (await import(file.slice(0))).n}");
  const without = await builder.build();
  assert.equal(without.total,2);
  assert.equal(without.files.has(pathToFileURL(lazy).href),false);
  writeFileSync(lazy,'export const n = 9');
  rmSync(entry);
  assert.equal((await run(entry,delayed.files)).result,5);
  await assert.rejects(run(entry,without.files),/Missing preview module/);
  await assert.rejects(builder.build(),{code:'TAF_ENTRY'});
  const js = join(dir,'src','app.js');
  writeFileSync(js,"export default async function app(){return (await import('./lazy.js')).n}");
  const renamed = await builder.build();
  assert.equal((await run(js,renamed.files)).result,9);
  await assert.rejects(run(entry,renamed.files),/Include the preview entry/);
  writeFileSync(entry,'export default function app(){}');
  await assert.rejects(builder.build(),{code:'TAF_SOURCE'});
});

test('closing a compiler settles pending and future builds',async t=>{
  const {builder} = project(t,'tsx');
  const builds = [builder.build(),builder.build()];
  const stopped = builder.close();
  await Promise.all(builds.map(job=>assert.rejects(job,/closed/)));
  await stopped;
  await assert.rejects(builder.build(),/closed/);
});
