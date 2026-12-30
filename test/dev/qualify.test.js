import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {ProjectError,qualifyProject} from '@lowtolerance/taf/dev';
import {recordApp} from '@lowtolerance/taf/testing';
import {root} from '../../src/dev/project.js';
import {readArchive} from '../../src/packages/archive.js';

const manifest={schema:1,id:'demo.clock',version:'0.1.0',entry:'clock',label:'Clock',taf:'^1.3.0'};
function fixture(t) {
  const directory=mkdtempSync(join(tmpdir(),'taf qualify ü '));
  t.after(()=>rmSync(directory,{recursive:true,force:true,maxRetries:5}));
  const write=(path,text)=>writeFileSync(join(directory,path),text);
  mkdirSync(join(directory,'node_modules','@lowtolerance'),{recursive:true});
  symlinkSync(root,join(directory,'node_modules','@lowtolerance','taf'),'junction');
  symlinkSync(join(root,'node_modules','typescript'),join(directory,'node_modules','typescript'),'junction');
  mkdirSync(join(directory,'src'));
  write('package.json','{"type":"module"}');
  write('taf.json',JSON.stringify(manifest));
  write('tsconfig.json',JSON.stringify({compilerOptions:{
    target:'ES2022',module:'NodeNext',jsx:'react-jsx',jsxImportSource:'@lowtolerance/taf',
    rootDir:'src',outDir:'dist',types:[],lib:['ES2022'],strict:true,skipLibCheck:true,
  },include:['src/**/*.tsx']}));
  write('src/app.tsx',`
    import {runView,type ViewHost} from '@lowtolerance/taf'
    export default function app(ui:ViewHost) {
      let n=0
      return runView(ui,()=> <button id="tick" onActivate={()=>{n++}}>{'private-frame-'+n}</button>)
    }
  `);
  const run=(options={})=>qualifyProject({directory,...options});
  async function blocked(code,stage,options) {
    let evidence;
    await assert.rejects(run(options),error=>{
      assert.ok(error instanceof ProjectError);
      assert.equal(error.code,code);
      assert.equal(error.evidence.stage,stage);
      evidence=error.evidence;
      assert.doesNotMatch(error.message+JSON.stringify(evidence),/private-(test-output|frame-)|wireBase64/);
      return true;
    });
    assert.deepEqual(readdirSync(directory).filter(name=>name.endsWith('.tgz')),[]);
    return evidence;
  }
  return {directory,write,run,blocked};
}

test('qualification checks both profiles and packages only the tested build and requested assets',async t=>{
  const {directory,write,run}=fixture(t);
  mkdirSync(join(directory,'assets'));
  write('assets/readme.txt','included');
  mkdirSync(join(directory,'dist'));
  write('dist/stale.js','throw Error("obsolete")');
  write('src/check.mjs',`
    import app from '../dist/app.js';
    import {captureApp} from '@lowtolerance/taf/testing';
    import assert from 'node:assert/strict';
    console.log('private-test-output');
    assert.match((await captureApp(app,{steps:[{key:'enter'}]})).text,/private-frame-1/);
  `);
  const report=await run({size:'40x14',keys:['enter'],assets:['assets/readme.txt']});
  assert.equal(report.schema,1);
  assert.equal(report.target,'1.3.0');
  assert.deepEqual(report.checks,['options','manifest','build','tests','ansi','web','package']);
  assert.equal(report.manifest.id,manifest.id);
  assert.deepEqual(report.build.files,['dist/app.js']);
  assert.deepEqual(report.captures.map(c=>c.profile),['ansi','web']);
  for (const c of report.captures) {
    assert.deepEqual([c.cols,c.rows],[40,14]);
    assert.match(c.frameSha256,/^[0-9a-f]{64}$/);
    assert.equal(c.wireBytes>0,c.profile==='ansi');
  }
  assert.doesNotMatch(JSON.stringify(report),/private-frame-|private-test-output|wireBase64/);
  const {file,sha256,size,files}=report.bundle;
  assert.equal(files,4);
  const bytes=readFileSync(join(directory,file));
  assert.equal(bytes.length,size);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),sha256);
  const entries=readArchive(bytes);
  assert.deepEqual([...entries.keys()],['assets/readme.txt','dist/app.js','package.json','taf.json']);
  assert.equal(entries.get('assets/readme.txt').toString(),'included');
  assert.deepEqual(entries.get('dist/app.js'),readFileSync(join(directory,'dist/app.js')));
});

test('invalid options and manifests stop before compilation or project tests',async t=>{
  const {directory,write,blocked}=fixture(t);
  write('src/check.mjs',"import {writeFileSync} from 'node:fs';writeFileSync('ran','1')");
  await blocked('TAF_OPTIONS','options',{size:'0x14'});
  await blocked('TAF_OPTIONS','options',{keys:['not-a-key']});
  await blocked('TAF_OPTIONS','options',{replayFile:'typo.json'});
  await blocked('TAF_TRACE','options',{replay:'missing.json'});
  write('taf.json','{');
  await blocked('TAF_MANIFEST','manifest');
  for (const file of ['dist','ran']) assert.equal(existsSync(join(directory,file)),false);
});

test('missing or failing tests never yield a local bundle or expose test output',async t=>{
  const {write,blocked}=fixture(t);
  await blocked('TAF_TESTS','tests');
  write('src/check.mjs',"throw Error('private-test-output')");
  await blocked('TAF_TESTS','tests');
});

test('test-time changes to emitted bytes or manifest invalidate qualification',async t=>{
  for (const [path,content] of [['dist/app.js','export default function changed() {}'],
    ['taf.json',JSON.stringify({...manifest,label:'Changed'})]]) {
    const {write,blocked}=fixture(t);
    write('src/check.mjs',`import {writeFileSync} from 'node:fs';
      writeFileSync('${path}',${JSON.stringify(content)});`);
    await blocked('TAF_DRIFT','tests');
  }
});

test('a different final compile cannot replace the build that passed tests',async t=>{
  const {write,blocked}=fixture(t);
  write('src/check.mjs',`import {writeFileSync} from 'node:fs';
    writeFileSync('src/app.tsx','export default function untested() {}');`);
  await blocked('TAF_DRIFT','package');
});

test('a missing selected asset stops before tests and identifies the package problem',async t=>{
  const {directory,write,blocked}=fixture(t);
  write('src/check.mjs',"import {writeFileSync} from 'node:fs';writeFileSync('ran','1')");
  await blocked('TAF_PACKAGE','build',{assets:['assets/missing']});
  assert.equal(existsSync(join(directory,'ran')),false);
});

test('an asset changed after compilation cannot enter the bundle',async t=>{
  const {directory,write,blocked}=fixture(t);
  mkdirSync(join(directory,'assets'));
  write('assets/readme.txt','original');
  write('src/check.mjs',`import {writeFileSync} from 'node:fs';
    writeFileSync('assets/readme.txt','modified');`);
  await blocked('TAF_DRIFT','package',{assets:['assets/readme.txt']});
});

test('missing semantics and app exceptions fail before packaging without leaking content',async t=>{
  const {write,blocked}=fixture(t);
  write('src/check.mjs','export {}');
  write('src/app.tsx',`import type {ViewHost} from '@lowtolerance/taf'
    export default function app(ui:ViewHost) { ui.screen.put(0,0,'private-frame-1'); ui.flush() }`);
  await blocked('TAF_ACCESSIBILITY','ansi');
  write('src/app.tsx',"export default function app() { throw Error('private-frame-2') }");
  await blocked('TAF_CAPTURE','ansi');
});

test('tests cannot replace a divergent baseline with a new recording to pass replay',async t=>{
  const {directory,write,blocked}=fixture(t);
  const {trace}=await recordApp(ui=>{ui.screen.put(0,0,'Previous build');ui.flush();});
  write('baseline.trace.json',JSON.stringify(trace));
  write('src/check.mjs',`
    import app from '../dist/app.js';
    import {recordApp} from '@lowtolerance/taf/testing';
    import {writeFileSync} from 'node:fs';
    writeFileSync('baseline.trace.json',JSON.stringify((await recordApp(app)).trace));
  `);
  const {step,diff}=await blocked('TAF_REPLAY','replay',{replay:'baseline.trace.json'});
  assert.notEqual(readFileSync(join(directory,'baseline.trace.json'),'utf8'),JSON.stringify(trace));
  assert.equal(step,0);
  assert.ok(diff.changedCells>0 && diff.cells.length>0);
  for (const cell of diff.cells) assert.deepEqual(Object.keys(cell).sort(),['col','row']);
});

test('progressive qualification checks every size before packaging and redacts app output',async t=>{
  const {write,run,blocked}=fixture(t);
  write('src/check.mjs','export {}');
  await blocked('TAF_OPTIONS','options',{progressive:'yes'});
  write('src/app.tsx',`
    import {runView,type ViewHost} from '@lowtolerance/taf'
    export default function app(ui:ViewHost) {
      return runView(ui,()=> <button bg={ui.cols===20 ? 8 : 0}>private-frame-1</button>)
    }
  `);
  const evidence=await blocked('TAF_PROGRESSIVE','progressive',{progressive:true});
  assert.deepEqual(evidence.completed,['options','manifest','build','tests','ansi','web']);
  write('src/app.tsx',`
    import {runView,type ViewHost} from '@lowtolerance/taf'
    export default function app(ui:ViewHost) {
      return runView(ui,()=> <button bg={7}>private-frame-1</button>)
    }
  `);
  const report=await run({progressive:true,keys:['tab']});
  assert.deepEqual(report.checks.slice(-2),['progressive','package']);
  assert.equal(report.progressive.runs.length,21);
  assert.doesNotMatch(JSON.stringify(report),/private-frame-|wireBase64/);
});
