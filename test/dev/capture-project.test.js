import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {existsSync,mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {captureProject,ProjectError} from '@lowtolerance/taf/dev';
import {assertCleanCapture} from '@lowtolerance/taf/testing';

function fixture(t,source) {
  const directory = mkdtempSync(join(tmpdir(),'taf capture ü '));
  t.after(()=>rmSync(directory,{recursive:true,force:true,maxRetries:5}));
  mkdirSync(join(directory,'src'));
  writeFileSync(join(directory,'package.json'),'{"type":"module"}');
  writeFileSync(join(directory,'src/app.js'),source);
  return directory;
}

test('project capture reloads transitive modules, isolates sessions and omits private results',async t=>{
  const directory = fixture(t,`
    import {label} from './label.js';
    let n=0;
    export default async function app(ui) {
      const value = ui.services.random();
      await ui.key(10);
      const key = await ui.key();
      ui.screen.put(0,0,[label,++n,key.name,value].join(' '));
      ui.flush();
      return {private:'secret-result',callback:()=>{}};
    }
  `);
  const label = join(directory,'src/label.js');
  writeFileSync(label,'export const label="first"');
  const options = {directory,seed:42,steps:[{advance:10},{key:'enter'}]};
  const [a,b] = await Promise.all([captureProject(options),captureProject(options)]);
  assertCleanCapture(a);
  assertCleanCapture(b);
  assert.equal(a.profile,'web');
  assert.equal(a.wireBase64,'');
  assert.equal(a.exited,true);
  assert.equal('result' in a,false);
  assert.equal('debug' in a,false);
  assert.equal(a.text,b.text);
  assert.match(a.text,/^first 1 enter 0\./);
  writeFileSync(label,'export const label="second"');
  const next = await captureProject({...options,profile:'ansi'});
  assert.equal(next.profile,'ansi');
  assert.match(next.text,/second 1 enter/);
  assert.doesNotMatch(JSON.stringify(next),/secret-result/);
});

test('project-relative named export runs after resizing with per-caller diagnostics',async t=>{
  const directory = fixture(t,'export function paint(ui) { ui.screen.put(0,0,"ready"); ui.flush(); }');
  const idle = await captureProject({directory,entry:'src/app.js',exportName:'paint'});
  assert.match(idle.text,/^ready/);
  const demo = fileURLToPath(new URL('../../examples/light-table/',import.meta.url));
  const options = {directory:demo,entry:'app.js',cols:80,rows:25,reducedMotion:true,debug:true,
    steps:[{resize:[40,14]},{key:'enter'}]};
  const web = await captureProject(options);
  const ansi = await captureProject({...options,profile:'ansi'});
  for (const result of [web,ansi]) {
    assertCleanCapture(result);
    assert.equal(result.cols,40);
    assert.equal(result.rows,14);
    assert.match(result.text,/Night/);
    assert.equal(result.exited,false);
    assert.equal(result.inspector.motion.mode,'reduced');
    assert.ok(result.inspector.tree.some(c=>c.label==='Panorama'));
    assert.equal(result.debug.step,2);
    assert.equal(result.debug.closed,true);
  }
  // A bright lower half is foreground ink on a classic terminal. Require
  // every other character and the position of each half block to match.
  assert.equal(web.text.replaceAll('▄','▀'),ansi.text.replaceAll('▄','▀'));
  assert.ok(ansi.text.includes('▄'));
  assert.ok(ansi.frame.fg.every(c=>c<=15) && ansi.frame.bg.every(c=>c<=7));
  assert.ok(Buffer.from(ansi.wireBase64,'base64').includes(0xdb));
});

test('project capture rejects malformed scripts and cancellation before loading the app',async t=>{
  const directory = fixture(t,`
    import {writeFileSync} from 'node:fs';
    writeFileSync(new URL('../ran',import.meta.url),'1');
    export default function app() {}
  `);
  for (const options of [
    {entry:''},{exportName:null},{signal:{}},{debug:1},{services:{}},{record:'out.json'},
    {seed:-1},{steps:[{key:'bad-key'}]},{steps:[{text:'a',advance:0}]},{steps:Array(1025)},
    {profile:'unknown'},{profile:'web',plain:true},{cols:301},{rows:0},
    {steps:[{resize:[20,10]},{click:[25,9]}]},{profile:'ansi',steps:[{tap:[0,0]}]},
    {mouse:false,steps:[{click:[0,0]}]},
  ]) await assert.rejects(captureProject({directory,...options}),
    e=>e instanceof ProjectError && e.code==='TAF_OPTIONS');
  await assert.rejects(captureProject({directory,signal:AbortSignal.abort()}),{name:'AbortError'});
  await assert.rejects(captureProject({directory,entry:'missing.js'}),{code:'TAF_ENTRY'});
  assert.ok(!existsSync(join(directory,'ran')));
});

test('a cancelled capture removes its abort listener and terminates the worker',async t=>{
  const directory = fixture(t,'export default async function app() { await new Promise(()=>{}); }');
  const controller = new AbortController();
  const pending = captureProject({directory,signal:controller.signal});
  assert.equal(getEventListeners(controller.signal,'abort').length,1);
  controller.abort();
  await assert.rejects(pending,{name:'AbortError'});
  assert.equal(getEventListeners(controller.signal,'abort').length,0);
});

test('capture faults have a stable code and only include evidence when requested',async t=>{
  const directory = fixture(t,'export default async function app(ui) { await ui.key(); throw Error("missing cue"); }');
  const controller = new AbortController();
  for (const debug of [false,true]) {
    await assert.rejects(captureProject({directory,steps:[{key:'enter'}],debug,signal:controller.signal}),e=>{
      assert.ok(e instanceof ProjectError);
      assert.equal(e.code,'TAF_CAPTURE');
      assert.match(e.message,/missing cue/);
      assert.equal(!!e.evidence?.debug,debug);
      if (debug) assert.equal(e.evidence.debug.step,1);
      return true;
    });
  }
  assert.equal(getEventListeners(controller.signal,'abort').length,0);
});
