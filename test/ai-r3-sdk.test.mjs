import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {buildRuntimePackage} from '@lowtolerance/taf/dev';
import {createInvocation} from '@lowtolerance/taf/host';
import {analyzeProject,createCopilot,previewFix,resolveCopilotSDK,resolveProjectSDK} from '@lowtolerance/taf/ai/copilot';

const root=fileURLToPath(new URL('../',import.meta.resolve('@lowtolerance/taf')));
const line=name=>"import { "+name+" } from '@lowtolerance/taf';";
const findings=(sdk,name)=>analyzeProject({sdk,source:line(name)});
const source=line('Buton');

function fixture(t,profile='ui',features=[]) {
  const project=mkdtempSync(join(tmpdir(),'taf-sdk-'));
  t.after(()=>rmSync(project,{force:true,recursive:true}));
  const scope=join(project,'node_modules','@lowtolerance');
  mkdirSync(scope,{recursive:true});
  const directory=join(scope,'taf');
  const report=buildRuntimePackage({directory,profile,features});
  const sdk=resolveProjectSDK(project);
  assert.equal(sdk.status,'verified');
  assert.equal(sdk.profile,profile);
  assert.equal(sdk.runtimeSha256,report.sha256);
  return {project,directory,sdk};
}

test('R3 SDK preserves presentationTiers and offers an actual typo repair only on an available entry',t=>{
  const sdk=resolveCopilotSDK(root);
  assert.equal(sdk.status,'verified');
  assert.equal(sdk.profile,'sdk');
  const ui=fixture(t).sdk;
  const interactive=fixture(t,'ui',['ui/interactive']).sdk;
  const core=fixture(t,'core').sdk;
  for (const target of [sdk,ui,interactive,core]) {
    assert.equal(target.catalogSha256,sdk.catalogSha256);
    assert.equal(findings(target,'presentationTiers').some(f=>f.fix),false);
  }
  for (const target of [sdk,interactive]) {
    const [item]=findings(target,'createSurfac');
    assert.equal(previewFix(line('createSurfac'),item,target),line('createSurface'));
  }
  assert.deepEqual(findings(ui,'createSurfac'),[]);
  assert.equal(findings(ui,'Buton')[0].fix.after,line('Button'));
  assert.deepEqual(findings(core,'Buton'),[]);
  assert.deepEqual(analyzeProject({question:'recordApp',sdk:ui}),[]);
  assert.deepEqual(analyzeProject({question:'createAI',sdk:ui}),[]);
  assert.match(analyzeProject({question:'createAI',sdk:fixture(t,'ui',['ai']).sdk})[0].detail,/taf\/ai/);
});

test('R3 SDK prefers the exact spelling, shows case alternatives and never guesses on case ambiguity',()=>{
  for (const [name,other] of [['indexedDisplay','IndexedDisplay'],['IndexedDisplay','indexedDisplay']]) {
    const [first,second]=analyzeProject({question:name});
    assert.equal(first.title,name+' API');
    assert.ok(second.detail.includes(other));
  }
  const [uncertain]=analyzeProject({question:'INDEXEDDISPLAY'});
  assert.match(uncertain.detail,/indexedDisplay/);
  assert.match(uncertain.detail,/IndexedDisplay/);
  assert.equal(uncertain.fix,undefined);
});

test('R3 SDK will not use forged metadata or preview a repair for a changed installation',t=>{
  const {sdk,directory}=fixture(t);
  const [item]=analyzeProject({source,sdk});
  assert.equal(previewFix(source,item),line('Button'));
  assert.throws(()=>previewFix(source,item,fixture(t,'web').sdk),/Refresh/);
  const file=join(directory,'package.json');
  const manifest=JSON.parse(readFileSync(file));
  manifest.exports['.']='./src/ui/interactive.js';
  writeFileSync(file,JSON.stringify(manifest));
  assert.throws(()=>previewFix(source,item),/Refresh/);
  for (const target of [sdk,resolveCopilotSDK(directory),resolveProjectSDK(directory),{...sdk},null]) {
    const result=analyzeProject({source,sdk:target,diagnostic:'TAF_COMPILE'});
    assert.match(result[0].title,/Unverified/);
    assert.equal(result.some(f=>f.fix),false);
    assert.ok(result.some(f=>f.title==='TAF_COMPILE'));
  }
});

test('R3 SDK blocks an explanation if the reviewed package changes during generation',async t=>{
  const {sdk,directory}=fixture(t);
  const host=createInvocation({tenant:'town',user:'visitor',app:'studio',generation:1});
  t.after(host.dispose);
  let calls=0;
  const session=createCopilot({identity:host.identity,enabled:true,async *provider(){
    calls++;
    writeFileSync(join(directory,'src/ui/index.d.ts'),'export const Buton: unknown;');
    yield '{"answer":"Everything is fine.","refs":["L1"]}';
  }});
  const {review}=session.inspect({source,sdk});
  await assert.rejects(session.explain(review,{confirm:true}),{code:'VISION_STALE'});
  assert.equal(calls,1);
  assert.equal(resolveCopilotSDK(directory).status,'unknown');
});

test('R3 CLI checks an installed package or explicit runtime without running project files',t=>{
  const {project,directory}=fixture(t);
  writeFileSync(join(project,'app.js'),source+'\nthrow Error("EXECUTED");');
  const run=(...args)=>{
    const result=spawnSync(process.execPath,[join(root,'src/dev/cli.js'),'copilot','app.js','--json',...args],
      {cwd:project,encoding:'utf8',timeout:15000});
    assert.equal(result.status,0,result.stderr);
    assert.doesNotMatch(result.stdout,/EXECUTED|taf-sdk-/);
    return JSON.parse(result.stdout);
  };
  assert.equal(run().findings[0].fix.after,line('Button'));
  const core=fixture(t,'core');
  assert.deepEqual(run('--runtime',core.directory).findings,[]);
  const nested=join(core.project,'src','nested');
  mkdirSync(nested,{recursive:true});
  const other=join(nested,'app.js');
  writeFileSync(other,source);
  const external=spawnSync(process.execPath,[join(root,'src/dev/cli.js'),'copilot',other,'--json'],
    {cwd:project,encoding:'utf8',timeout:15000});
  assert.equal(external.status,0,external.stderr);
  assert.equal(JSON.parse(external.stdout).sdk.profile,'core');
  assert.deepEqual(JSON.parse(external.stdout).findings,[]);
  writeFileSync(join(directory,'src/ui/index.js'),'throw Error("EXECUTED");');
  const unverified=run();
  assert.equal(unverified.sdk.status,'unknown');
  assert.equal(unverified.findings.some(f=>f.fix),false);
});
