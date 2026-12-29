import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import {apiIndex,apiSpec} from '@lowtolerance/taf/dev';
import {assertAccessible,assertCleanCapture,captureApp,recordApp} from '@lowtolerance/taf/testing';
import {decodeCP437} from '@lowtolerance/taf/term/cp437';
import studio,{projectStudio} from '../../examples/studio/app.js';
import {previewFrame} from '../../examples/studio/preview.js';

const steps=keys=>keys.map(key=>typeof key==='string'?{key}:key);
async function see(app,keys=[],options={}) {
  const r=await captureApp(app,{steps:steps(keys),timeoutMs:20000,inspect:true,...options});
  assertCleanCapture(r);
  assertAccessible(r);
  return r;
}

test('the gallery ships Studio using public SDK and app modules only',()=>{
  const [item]=apiSpec({example:'TAF Studio'}).examples;
  assert.equal(item.path,'examples/studio/app.jsx');
  const modules=apiIndex().modules.map(m=>m.specifier);
  const helpers=['devices.js','samples.js','preview.js','project.js','inspect.js','scheduling.js'];
  for (const name of ['app.jsx','app.js',...helpers]) {
    const code=readFileSync(new URL('../../examples/studio/'+name,import.meta.url),'utf8');
    for (const [,specifier] of code.matchAll(/from ['"]([^'"]+)['"]/g))
      assert.ok(modules.includes(specifier) || specifier.startsWith('node:') ||
        helpers.some(file=>specifier==='./'+file),specifier);
    assert.doesNotMatch(code,/\.\.\/src\/|@lowtolerance\/taf\/src\//);
  }
  for (const symbol of ['openPreviewSession','captureProject','openProjectSources'])
    assert.equal(apiSpec({module:'@lowtolerance/taf/dev',symbol}).modules[0].symbols[0].name,symbol);
  assert.ok(apiSpec({component:'Editor'}).components[0].properties.initialCursor);
});

for (const profile of ['web','ansi']) {
  test('Studio '+profile+' keeps input, motion, inspector and frame aligned after resize',async()=>{
    const options={profile,reducedMotion:true};
    const start=await see(studio,[],options);
    assert.match(start.text,/Dawn +\/ +Summit/);
    assert.doesNotMatch(start.text,/M Still|Full motion/);
    const i=start.frame.ch.join('').indexOf('N Night');
    assert.ok(i>=0);
    const click={click:[i%80,Math.floor(i/80)]};
    const r=await see(studio,[click,'c','3'],options);
    assert.match(r.text,/ANSI16 \/ CP437/);
    assert.match(r.text,/Panorama/);
    assert.match(r.text,/layer +38x10/);
    assert.match(r.text,/button N Dawn/);
    assertAccessible(r,{focus:'Components',motion:'reduced'});
    if (profile==='ansi') assert.match(decodeCP437(Buffer.from(r.wireBase64,'base64')),/┌/);
    const tiny=await see(studio,['enter','c',{resize:[40,14]},'f'],options);
    assert.match(tiny.text,/Night +\/ +Summit/);
    const side=await see(studio,['enter','c','4'],options);
    assert.match(side.text,/input enter/);
    assert.match(side.text,/route activate/);
    const stats=await see(studio,['enter','c','5'],options);
    assert.match(stats.text,/Budget .*ms/);
    assert.match(stats.text,/bytes +\//);
    assert.match(stats.text,/Teardown settled/);
  });
}

test('the ANSI projection respects the last cell, wide continuations, palette and attribute limits',()=>{
  const frame={cols:4,rows:1,ch:['界','','╭','x'],fg:[1,1,196,7],bg:[-1,-1,15,0],at:[0,0,1,0]};
  const copy=previewFrame({frame,profile:'ansi'});
  assert.deepEqual(copy.ch,['?',' ','┌',' ']);
  assert.deepEqual(copy.bg,[-1,-1,7,-1]);
  assert.equal(copy.fg[2],1);
  assert.equal(copy.at[2],0);
  assert.equal(frame.ch[2],'╭');
});

test('sample navigation, API lookup, timeline stepping, undo and tests stay caller-local',async()=>{
  const [a,b]=await Promise.all([see(studio,['g','1','enter']),see(studio,['.','enter','u','z'])]);
  assert.match(a.text,/workbench\/app.jsx/);
  assert.match(a.text,/Read only/);
  // Focus should retain the source pane's dark background. Only the
  // selected toolbar control gets the full highlight when tabbing out.
  assert.equal(a.frame.bg[a.cols],0x10c1424);
  assert.match(b.text,/80x25 +\/ +Step 1/);
  assert.match(b.text,/Light Table/);
  const lookup=await see(studio,['a','enter'],{cols:40,rows:12});
  assert.match(lookup.text,/Props/);
  assert.match((await see(studio,['g','g','6','enter'])).text,/web +Tab, resize and cleanup passed/);
  assert.match((await see(studio,['l','f8','q'])).text,/Components \/ live/);
  assert.match((await see(studio,['l'])).text,/F8 Tools/);
});

function workspace(t) {
  const directory=mkdtempSync(join(tmpdir(),'studio local '));
  t.after(()=>rmSync(directory,{recursive:true,force:true,maxRetries:5}));
  const file=join(directory,'src/app.js');
  mkdirSync(join(directory,'src'));
  const text="import {writeFileSync} from 'node:fs'\nwriteFileSync(new URL('../ran',import.meta.url),'1')\nexport default ui=>ui.key()\n";
  writeFileSync(file,text);
  const manifest=join(directory,'taf.json');
  writeFileSync(manifest,'{\r\n\t"schema":1, "id":"demo.view","label":"Viewer","version":"1.0.0","entry":"view","taf":"^1.4.0"\r\n}');
  return {directory,file,text,manifest};
}

test('opening a folder never grants execution, even with source save permission',async t=>{
  const {directory,file,text,manifest}=workspace(t);
  const read=projectStudio({directory});
  const r=await see(read,['enter','x','f2','escape','2','l','k','b','t']);
  assert.match(r.text,/--trust-project/);
  assert.equal(readFileSync(file,'utf8'),text);
  assert.match((await see(read,['v'])).text,/Manifest valid/);
  writeFileSync(manifest,'\r\n'.repeat(4200)+readFileSync(manifest,'utf8'));
  assert.match((await see(read,['v'])).text,/TAF_MANIFEST/);
  const edit=projectStudio({directory,writable:true});
  const draft=await see(edit,['enter','x','escape','enter']);
  assert.match(draft.text,/ximport/);
  assert.equal(readFileSync(file,'utf8'),text);
  await see(edit,['e','/','/','f2','escape','r','l']);
  assert.equal(readFileSync(file,'utf8'),'//'+text);
  assert.equal(existsSync(join(directory,'ran')),false);
  assert.equal(existsSync(join(directory,'dist')),false);
});

test('a stale editor never overwrites another caller and retains the unsaved draft',async t=>{
  const {directory,file}=workspace(t);
  const keys=steps(['e','x','f2']);
  const {capture}=await recordApp(projectStudio({directory,writable:true}),{
    next(_,i) {
      if (i===2) writeFileSync(file,'// saved in another session\n');
      return keys[i];
    },
  });
  assertCleanCapture(capture);
  assert.match(capture.text,/Source changed/);
  assert.match(capture.text,/ximport/);
  assert.equal(readFileSync(file,'utf8'),'// saved in another session\n');
});

test('CLI keeps browser samples separate from project and write flags',t=>{
  const {directory}=workspace(t);
  const bin=fileURLToPath(new URL('../../src/dev/cli.js',import.meta.url));
  const invoke=(args,input='q')=>spawnSync(process.execPath,[bin,'studio',...args],{input,encoding:'utf8',timeout:10000});
  for (const args of [['--web',directory],['--web','--write'],['--trust-project'],['--write'],['--web','--host','0.0.0.0']]) {
    const result=invoke(args);
    assert.equal(result.status,1);
    assert.match(result.stderr,/taf studio/);
  }
  const result=invoke([directory,'--profile','modern','--plain']);
  assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/TAF STUDIO/);
  assert.doesNotMatch(result.stdout,/\x1b/);
  assert.equal(existsSync(join(directory,'ran')),false);
});

test('a paste that would exceed the editor limit is rejected in full',async t=>{
  const {directory,file}=workspace(t);
  const original='a'.repeat(65535);
  writeFileSync(file,original);
  const {MemoryTransport}=await import('@lowtolerance/taf/transport/memory');
  const {TerminalSession}=await import('@lowtolerance/taf/session');
  const {runApp}=await import('@lowtolerance/taf/runtime');
  const wire=new MemoryTransport({cells:true});
  const session=new TerminalSession(wire);
  const app=runApp(session,projectStudio({directory,writable:true}));
  try {
    for (const key of [{name:'enter'},{name:'paste',text:'hello'},{name:'f2'},{name:'escape'},{name:'char',ch:'q'}])
      if (key.name==='paste') session.post(key);
      else wire.send(key);
    await app;
    assert.ok(wire.take().some(frame=>frame.ch.join('').includes('Edit rejected')));
    assert.equal(readFileSync(file,'utf8'),original);
  } finally {session.close();}
});

test('Studio gallery opens Bitmap fullscreen, shows help and returns to the simulator',async()=>{
  for (const profile of ['ansi','web']) {
    const options={profile,reducedMotion:true};
    assert.match((await see(studio,['p','h'],options)).text,/close help/);
    assert.match((await see(studio,['p','q'],options)).text,/Dawn +\/ +Summit/);
    assert.match((await see(studio,['g','g','g'],options)).text,/Bitmap Plasma/);
  }
});

test('linked Studio samples and views stay in the installed gallery',async()=>{
  for(const profile of ['ansi','web']) {
    const first=await see(studio,[],{profile,services:{destination:'/studio/project/bitmap/files'}});
    assert.match(first.text,/Bitmap Plasma/);
    assert.match(first.text,/bitmap\/app.js/);
    const second=await see(studio,[],{profile,services:{destination:'/studio/project/light-table/tree'}});
    assert.match(second.text,/Components/);
    assert.doesNotMatch(second.text,/Bitmap Plasma/);
  }
  await assert.rejects(captureApp(studio,{services:{destination:'/studio/project/unknown'}}),/Studio project unavailable/);
});
