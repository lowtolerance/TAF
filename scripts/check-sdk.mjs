import {exerciseHot} from './check-hot.mjs';
// Outside the repository, using the exact TAF archive created by the CLI.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync, symlinkSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {scaffold,previewProject as outerPreview} from '@lowtolerance/taf/dev';

const tmp = mkdtempSync(join(tmpdir(),'taf sdk '));

async function exercisePreview(previewProject,directory) {
  const server = await previewProject({directory,watch:false,inspect:true,reader:true,size:'40x14'});
  const signal = AbortSignal.timeout(30000);
  try {
    assert.match(server.url,/^http:\/\/127\.0\.0\.1:/);
    const stream = await fetch(server.url+'/events?app=0&cols=40&rows=14',{signal});
    assert.equal(stream.status,200);
    const reader = stream.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    async function receive() {
      for (;;) {
        while (!buffer.includes('\n\n')) {
          const {value,done} = await reader.read();
          assert.equal(done,false);
          buffer += value;
        }
        const i = buffer.indexOf('\n\n'), part = buffer.slice(0,i);
        buffer = buffer.slice(i+2);
        if (part.startsWith('data: ')) return JSON.parse(part.slice(6));
      }
    }
    const {id,generation} = await receive();
    const first = await receive();
    assert.equal(first.type,'frame',first.message);
    assert.match(first.ch.join(''),/1 \/ 4  Intro/);
    assert.ok(first.inspector.tree.some(c=>c.label==='SetList'));
    assert.ok(first.inspector.layout.some(r=>r.type==='stack' && r.w>0 && r.h>0));
    const res = await fetch(server.url+'/input',{method:'POST',signal,
      headers:{'content-type':'application/json'},
      body:JSON.stringify({id,generation,type:'keys',keys:[{name:'enter'}]})});
    assert.equal(res.status,204);
    assert.match((await receive()).ch.join(''),/2 \/ 4  Verse/);
    await reader.cancel();
  } finally { await server.close(); }
}

try {
  const directory = scaffold(join(tmp,'stage cues'),'tsx');
  const local = join(directory,'node_modules/@lowtolerance/taf');
  const pkg = JSON.parse(readFileSync(join(local,'package.json'),'utf8'));
  function cli(ok,...args) {
    const run = spawnSync(process.execPath,[join(local,pkg.bin.taf),...args,'--json'],{
      cwd:directory,encoding:'utf8',timeout:90000,maxBuffer:4*1024*1024,
    });
    assert.equal(run.status,ok ? 0 : 1,run.stderr+' '+run.stdout.slice(0,2000));
    const report = JSON.parse(run.stdout);
    assert.equal(report.schema,1);
    assert.equal(report.ok,ok);
    return report;
  }
  const {api} = cli(true,'api');
  for (const item of api.modules) assert.ok(existsSync(join(local,item.declaration)));
  const packages = api.modules.find(m=>m.specifier.endsWith('/packages'));
  for (const type of ['PackageRequest','PackagePlan','PackagePolicy','PackageInventory'])
    assert.ok(packages.types.includes(type),type);
  assert.equal(JSON.parse(readFileSync(join(directory,'package.json'))).scripts.packages,'taf packages');
  const registry = api.modules.find(m=>m.specifier.endsWith('/registry'));
  assert.deepEqual(registry.values,['createRegistry','readSnapshot','writeSnapshot']);
  assert.ok(registry.types.includes('RegistryPlan'));
  assert.equal(JSON.parse(readFileSync(join(directory,'package.json'))).scripts.registry,'taf registry');
  const security = api.modules.find(m=>m.specifier.endsWith('/security'));
  assert.deepEqual(security.values,['createSecurityHost','openPermissionAudit','signSnapshot','verifySnapshot']);
  const intents = api.modules.find(m=>m.specifier.endsWith('/intents'));
  assert.deepEqual(intents.values,['defineIntent','intentsFor','openItem','pasteClipboard','viewDocument']);
  assert.ok(intents.types.includes('IntentPort') && intents.types.includes('DocumentTicket'));
  assert.deepEqual(api.modules.find(m=>m.specifier.endsWith('/ui/routes')).values,['canonicalPath','createNavigation']);
  assert.deepEqual(api.modules.find(m=>m.specifier.endsWith('/ui/link')).values,['Link']);
  const testing = api.modules.find(m=>m.specifier.endsWith('/testing'));
  for (const name of ['captureApp','recordApp','replayApp','assertSnapshot','assertAccessible',
    'assertCleanCapture','assertCaptureBudget','assertProgressiveApp']) assert.ok(testing.values.includes(name),name);
  assert.equal(readFileSync(join(directory,'AGENTS.md'),'utf8'),readFileSync(join(local,'src/dev/templates/AGENTS.md'),'utf8'));
  assert.equal(JSON.parse(readFileSync(join(directory,'package.json'))).scripts.qualify,'taf qualify --target 1.4.0 --progressive');
  const lookup = (...args)=>cli(true,'api',...args).spec;
  const [module] = lookup('--module',testing.specifier,'--symbol','recordApp').modules;
  assert.equal(module.specifier,testing.specifier);
  assert.deepEqual(module.symbols.map(s=>s.name),['recordApp']);
  assert.match(module.symbols[0].declarations[0].signature,/recordApp.*RecordOptions/);
  const [button] = lookup('--component','Button').components;
  assert.match(button.properties.onActivate.signatures[0],/WidgetEvent/);
  assert.equal(lookup('--schema','manifest').schemas.manifest.properties.schema.const,1);
  const hint = lookup('--diagnostic','TAF_COMPILE').diagnostics.TAF_COMPILE;
  assert.match(hint,/taf build/);
  writeFileSync(join(directory,'installed.mjs'),`
    export {previewProject} from '@lowtolerance/taf/dev';
    export {captureApp,assertCleanCapture,assertAccessible} from '@lowtolerance/taf/testing';
    export {createPackageStore} from '@lowtolerance/taf/packages';
  `);
  const {previewProject,createPackageStore} = await import(pathToFileURL(join(directory,'installed.mjs')));
  // Preserve 1.4 preview resolution. Refuse to build an ambiguous project.
  const stale = join(directory,'src/cues.js');
  writeFileSync(stale,'export const cues = ["Old"]');
  assert.equal(cli(false,'build').error.code,'TAF_SOURCE');
  rmSync(stale);
  const outside = join(tmp,'outside');
  mkdirSync(outside);
  writeFileSync(join(outside,'unrelated.ts'),'export const outside = true');
  const link = join(directory,'src/linked');
  symlinkSync(outside,link,'junction');
  assert.equal(cli(false,'build').error.code,'TAF_SOURCE');
  rmSync(link,{recursive:true});
  await exercisePreview(previewProject,directory);
  await exercisePreview(outerPreview,directory);
  const outer = spawnSync(process.execPath,[join(import.meta.dirname,'../src/dev/cli.js'),
    'capture','--plain','--key','enter','--json'],{cwd:directory,encoding:'utf8',timeout:30000});
  assert.equal(outer.status,0,outer.stderr+outer.stdout.slice(0,300));
  assert.match(JSON.parse(outer.stdout).capture.text,/Verse/);

  const terminal = spawnSync(process.execPath,[join(import.meta.dirname,'../src/dev/cli.js'),
    'run','--profile','ansi','--plain','--inspect','--debug'],{cwd:directory,input:'\r\t\r',encoding:'utf8',timeout:30000});
  assert.equal(terminal.status,0,terminal.stderr);
  assert.match(terminal.stdout,/Verse/);
  assert.doesNotMatch(terminal.stdout,/\x1b/);
  assert.match(terminal.stderr,/SetList/);
  assert.match(terminal.stderr,/TAF debug.*generation 1/);
  assert.doesNotMatch(terminal.stdout,/TAF debug/);
  const target = ['--target','1.4.0'];
  const candidate = ['--target','1.5.0'];
  const original = readFileSync(join(directory,'src/cues.ts'),'utf8');
  const input = join(directory,'src/cues.ts');
  assert.equal(cli(false,'validate').error.code,'TAF_MANIFEST');
  assert.equal(cli(true,'validate',...target).manifest.id,'example.set-list');
  assert.equal(cli(true,'validate',...candidate).manifest.id,'example.set-list');
  assert.equal(cli(true,'test').tests.passed,true);
  const {capture:ansi} = cli(true,'capture','dist/app.js','--profile','ansi','--key','enter','--resize','40x14');
  assert.match(ansi.text,/2 \/ 4  Verse/);
  assert.ok(Buffer.from(ansi.wireBase64,'base64').includes(0xdb));
  const {capture:web} = cli(true,'capture','--profile','web','--size','40x14','--click','18,8','--inspect');
  assert.equal(web.text,ansi.text);
  assert.equal(web.wireBase64,'');
  assert.equal(ansi.inspector,undefined);
  assert.deepEqual(web.inspector.tree[0].calls,['useState']);
  assert.ok(web.inspector.layout.some(r=>r.type==='stack' && r.active.includes('compact')));
  assert.doesNotMatch(JSON.stringify(web.inspector),/Verse|Next cue/);
  assert.equal(web.diagnostics.overflows,0);
  assert.ok(!('debug' in web)); // Existing --inspect stays metadata-only.
  assert.ok(!('result' in web));
  assert.equal(cli(false,'capture','--profile','bad').error.code,'TAF_CAPTURE');
  // Record the installed compiled entry. Replay against the source. A fault
  // at Verse must fail at step one even though the last cue still matches.
  const fileName = 'cues.trace.json';
  const saved = cli(true,'capture','dist/app.js','--size','40x14','--tap','18,8','--key','enter',
    '--record',fileName,'--seed','42','--reduced-motion','--debug').capture;
  assert.match(saved.text,/Chorus/);
  assert.equal(saved.lifecycle.newTimers,0);
  assert.equal(saved.inspector.motion.mode,'reduced');
  assert.equal(saved.debug.step,2);
  assert.equal(saved.debug.closed,true);
  const selected = report=>report.components.find(c=>c.name==='SetList');
  assert.deepEqual(selected(saved.debug).props,{roomy:true});
  assert.deepEqual(selected(saved.debug).state,{0:2});
  const baseline = readFileSync(join(directory,fileName),'utf8');
  assert.doesNotMatch(baseline,/"debug"|"diagnostics"/);
  assert.equal(cli(false,'capture','dist/app.js','--record',fileName).error.code,'TAF_TRACE');
  assert.equal(cli(false,'capture','--replay',fileName,'--key','enter').error.code,'TAF_OPTIONS');
  function replay(...args) {
    const report = cli(true,'capture','--replay',fileName,...args);
    assert.deepEqual(report.trace,{mode:'replay',steps:2,checkpoints:3});
    return report.capture;
  }
  assert.equal(replay().text,saved.text);
  writeFileSync(input,original.replace('Verse','Wrong'));
  const mismatch = cli(false,'capture','--replay',fileName,'--debug').error;
  assert.equal(mismatch.code,'TAF_REPLAY');
  assert.equal(mismatch.step,1);
  assert.ok(mismatch.diff.changedCells>0);
  assert.ok(mismatch.diff.changedSemantics>0);
  assert.equal(mismatch.debug.step,mismatch.step);
  assert.deepEqual(selected(mismatch.debug).state,{0:1});
  assert.ok(mismatch.debug.events.some(e=>e.step===1 && e.kind==='route' && e.phase==='activate'));
  assert.doesNotMatch(JSON.stringify(mismatch.debug),/Verse|Wrong|Next cue/);
  writeFileSync(input,original);
  const repaired = replay('--debug');
  assert.equal(repaired.text,saved.text);
  assert.equal(repaired.debug.step,2);
  assert.deepEqual(selected(repaired.debug),selected(saved.debug));
  assert.ok(repaired.debug.events.some(e=>e.step===2 && e.kind==='input' && e.input==='enter'));
  console.log('Installed W3 linked debug evidence to replay step 1 and verified the repaired trace.');
  const bytes = cli(true,'capture','dist/app.js','--profile','ansi','--key','enter','--record','ansi.trace.json').capture;
  assert.equal(cli(true,'capture','dist/app.js','--replay','ansi.trace.json').capture.wireBase64,bytes.wireBase64);
  console.log('Installed W4 passed compact layout, tap, CP437 transcript, step 1 divergence and repair.');
  const project = join(directory,'package.json');
  const settings = readFileSync(project,'utf8');
  writeFileSync(project,JSON.stringify({...JSON.parse(settings),type:'commonjs'}));
  assert.equal(cli(false,'package',...target).error.code,'TAF_CONFIG');
  writeFileSync(project,settings);
  const output = join(directory,'dist/cues.js');
  const good = readFileSync(output,'utf8');
  writeFileSync(input,'export const cues: string[] = [5]\n');
  const failure = cli(false,'build').error;
  assert.equal(failure.code,'TAF_COMPILE');
  assert.ok(failure.diagnostics.some(d=>d.file==='src/cues.ts' && d.line===1 && d.code==='TS2322'));
  const broken = cli(false,'qualify',...target).error;
  assert.equal(broken.stage,'build');
  assert.equal(broken.code,failure.code);
  assert.equal(broken.hint,hint);
  assert.deepEqual(broken.diagnostics,failure.diagnostics);
  assert.equal(readFileSync(output,'utf8'),good);
  assert.equal(cli(false,'package',...target).error.code,'TAF_COMPILE');
  writeFileSync(input,original);
  assert.deepEqual(cli(true,'build').build.files,['dist/app.js','dist/cues.js']);
  writeFileSync(join(directory,'dist/stale.js'),'throw Error("stale")');
  writeFileSync(join(directory,'.env'),'PRIVATE=omitted');
  const {qualification} = cli(true,'qualify',...target,'--progressive','--size','40x14','--key','enter','--replay',fileName);
  assert.equal(qualification.progressive.runs.length,21);
  assert.deepEqual(qualification.captures.map(c=>[c.profile,c.cols,c.rows]),[['ansi',40,14],['web',40,14]]);
  for (const capture of qualification.captures) {
    assert.match(capture.frameSha256,/^[0-9a-f]{64}$/);
    assert.equal(capture.wireBytes>0,capture.profile==='ansi');
    assert.equal(capture.motion,'reduced');
  }
  assert.deepEqual(qualification.trace,{mode:'replay',steps:2,checkpoints:3});
  assert.equal(readFileSync(join(directory,fileName),'utf8'),baseline);
  const {bundle} = cli(true,'package',...target);
  assert.deepEqual(qualification.bundle,bundle);
  // The same compatible app must qualify on both host profiles with unchanged bytes.
  const rc = cli(true,'qualify',...candidate,'--size','40x14','--key','enter','--replay',fileName);
  assert.deepEqual(rc.qualification.bundle,bundle);
  assert.deepEqual(rc.qualification.captures,qualification.captures);
  console.log('Installed W9 verified API discovery, TS2322 repair, ANSI and web captures, 3 replay checkpoints and identical bundle SHA-256',bundle.sha256);
  assert.deepEqual(cli(true,'package',...target).bundle,bundle);
  assert.equal(bundle.files,4);
  // Drive the packed reference app via the installed testing SDK. Change
  // the TSX starter in this disposable project only, then repair it entirely
  // through the same editor and shortcuts used by a local developer.
  assert.equal(JSON.parse(settings).scripts.studio,'taf studio .');
  const {projectStudio} = await import(pathToFileURL(join(local,'examples/studio/app.js')));
  const {captureApp,assertCleanCapture,assertAccessible} = await import(pathToFileURL(join(directory,'installed.mjs')));
  const studio = projectStudio({directory,trust:true,writable:true});
  async function visit(...keys) {
    const steps = keys.map(key=>({key}));
    const result = await captureApp(studio,{steps,timeoutMs:90000,cols:100,rows:27,inspect:true});
    assertCleanCapture(result);
    assertAccessible(result);
    return result.text;
  }
  assert.match(await visit('v'),/Manifest valid/);
  const badCue = original.replace("'Verse'",'5');
  assert.notEqual(badCue,original);
  writeFileSync(input,badCue);
  const repairedInStudio = await visit('b','tab','enter','enter','delete',..."'Verse'",'f2','escape','2','enter','3');
  assert.equal(readFileSync(input,'utf8'),original);
  assert.match(repairedInStudio,/2 \/ 4  Verse/);
  assert.match(repairedInStudio,/state\[0\] = 1/);
  assert.match(await visit('t','tab','enter'),/Tests passed/);
  const packaged = await visit('k','tab','enter');
  assert.match(packaged,/Package verified/);
  assert.ok(packaged.includes(bundle.sha256));
  console.log('Installed W11 verified source jump, repair, saved preview, inspection, tests and matching package SHA-256.');

  const store = createPackageStore(join(tmp,'store'),{target:'1.4.0'});
  const file = join(directory,bundle.file);
  assert.equal(store.install(file,{sha256:bundle.sha256,dryRun:true}).manifest.entry,'set-list');
  assert.equal(existsSync(join(tmp,'store')),false);
  // A fresh installed CLI and SDK must agree on a plan across processes.
  const id = 'example.set-list', flags = ['--store',join(tmp,'store'),...target];
  const install = ['install',bundle.file,'--sha256',bundle.sha256,...flags];
  const policy = join(tmp,'policy.json');
  writeFileSync(policy,JSON.stringify({allowServices:[],maxFiles:4}));
  const {plan} = cli(true,'packages','plan',...install,'--policy',policy);
  assert.equal(plan.reviewId,store.plan({action:'install',file,sha256:bundle.sha256,
    policy:{maxFiles:4,allowServices:[]}}).reviewId);
  assert.deepEqual(plan.inventory.entries.map(e=>e.path),['dist/app.js','dist/cues.js','package.json','taf.json']);
  assert.equal(existsSync(join(tmp,'store')),false);
  assert.equal(cli(true,'packages','apply',...install,'--policy',policy,'--approve',plan.reviewId).applied,true);
  const descriptor = join(directory,'taf.json'), originalManifest = readFileSync(descriptor,'utf8');
  writeFileSync(descriptor,JSON.stringify({...JSON.parse(originalManifest),version:'0.2.0',requires:['audio']}));
  const second = cli(true,'package',...target).bundle;
  const upgrade = ['install',second.file,'--sha256',second.sha256,'--grant','audio','--policy',policy,...flags];
  assert.deepEqual(cli(false,'packages','plan',...upgrade).plan.blockers,['SERVICE_DENIED']);
  assert.equal(store.list()[0].sha256,bundle.sha256);
  writeFileSync(policy,JSON.stringify({allowServices:['audio'],maxFiles:4}));
  const next = cli(true,'packages','plan',...upgrade).plan;
  assert.equal(next.direction,'upgrade');
  assert.ok(next.warnings.includes('GRANT_INCREASE'));
  assert.equal(cli(false,'packages','apply',...upgrade,'--approve',plan.reviewId).error.code,'TAF_PACKAGE');
  assert.equal(cli(true,'packages','apply',...upgrade,'--approve',next.reviewId).applied,true);
  assert.deepEqual(store.list()[0].grants,['audio']);
  const restore = {action:'rollback',id,sha256:bundle.sha256};
  const back = store.plan(restore);
  assert.equal(back.direction,'downgrade');
  assert.ok(back.permissions[0].wasGranted && !back.permissions[0].granted);
  store.apply(restore,back.reviewId);
  assert.deepEqual(store.list()[0].grants,[]);
  assert.equal(Buffer.from(store.readFile(id,bundle.sha256,'dist/cues.js')).toString(),good);
  writeFileSync(descriptor,originalManifest);
  console.log('Installed W5/W7 verified four files, policy denial, stale approval, upgrade and rollback with revoked audio.');
  // Each snapshot comes from the synthetic archives built in this process.
  // Use a different origin for the upgrade. No remote source or real store.
  const origin = 'example.rehearsal', pub = 'example.studio';
  const first = cli(true,'registry','build','public.json',bundle.file,'--id','example.public',
    '--visibility','public','--publisher',pub);
  const revised = cli(true,'registry','build','private.json',second.file,'--id',origin,
    '--visibility','private','--publisher',pub);
  const sources = ['--source','public.json','--source','private.json',...flags];
  assert.ok(cli(true,'registry','list',...sources).releases.every(r=>!r.eligible));
  const trusted = [...sources,'--pin','example.public='+first.sha256,'--pin',origin+'='+revised.sha256];
  const updates = cli(true,'registry','list',...trusted,'--updates').releases;
  assert.deepEqual(updates.map(r=>r.sha256),[second.sha256]);
  assert.equal(updates[0].installed.sha256,bundle.sha256);
  const selection = [id+'@0.2.0','--from',origin,...trusted];
  assert.equal(cli(true,'registry','resolve',...selection).steps[0].source,origin);
  assert.deepEqual(cli(false,'registry','plan',...selection).plan.blockers,['MISSING_GRANT']);
  const change = [...selection,'--grant','audio','--policy',policy];
  const decision = cli(true,'registry','plan',...change).plan;
  assert.equal(decision.origin.sha256,revised.sha256);
  assert.equal(cli(false,'registry','apply',...change,'--approve',next.reviewId).error.code,'TAF_REGISTRY');
  assert.equal(cli(false,'registry','apply',...change,'--approve',decision.reviewId,
    '--revoke',second.sha256).error.code,'TAF_REGISTRY');
  assert.equal(store.list()[0].sha256,bundle.sha256);
  assert.equal(cli(true,'registry','apply',...change,'--approve',decision.reviewId).applied,true);
  assert.deepEqual(cli(true,'registry','list',...trusted,'--updates').releases,[]);
  assert.equal(store.list()[0].sha256,second.sha256);
  const revert = store.plan(restore);
  store.apply(restore,revert.reviewId);
  assert.deepEqual(store.list()[0].grants,[]);
  console.log('Installed W6 verified two sources, one upgrade, independent approval, revocation and rollback.');
  await exerciseHot(previewProject,directory);
  assert.equal(readFileSync(output,'utf8'),good);
  // A separate app revision requires a 1.5-only public import. Test the
  // installed CLI, Studio and package store, with no changes to the 1.4 store.
  writeFileSync(descriptor,JSON.stringify({...JSON.parse(originalManifest),taf:'^1.5.0',version:'0.3.0'}));
  const appFile = join(directory,'src/app.tsx');
  writeFileSync(appFile, "import {canonicalPath} from '@lowtolerance/taf/ui/routes'\n"+
    "if (canonicalPath('/Set/List')!=='/set/list') throw Error('route')\n"+readFileSync(appFile,'utf8'));
  assert.equal(cli(false,'validate',...target).error.code,'TAF_MANIFEST');
  assert.equal(cli(false,'validate','--target','1.5.0-rc.1').error.code,'TAF_TARGET');
  const revision = cli(true,'qualify',...candidate,'--size','40x14','--key','enter').qualification;
  assert.equal(revision.target,'1.5.0');
  assert.match(await visit('v'),/Target TAF 1\.5\.0/);
  assert.ok((await visit('k','tab','enter')).includes(revision.bundle.sha256));
  const archive = revision.bundle;
  const store15 = join(tmp,'store15');
  const review = cli(true,'packages','plan','install',archive.file,'--sha256',archive.sha256,
    '--store',store15,...candidate);
  assert.equal(review.plan.ready,true);
  assert.equal(existsSync(store15),false);
  assert.equal(store.list()[0].sha256,bundle.sha256);
  console.log('Installed 1.5 route app verified through Studio and CLI',archive.sha256);
  console.log('Installed SDK passed preview, ANSI and cell replay, compile failure, repair, test and verified local packaging.',bundle);
} finally {
  rmSync(tmp,{force:true,recursive:true,maxRetries:5});
}
