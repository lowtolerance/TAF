// Build a real offline page and exercise real browser gestures. Only the MIDI
// devices and permission response are fakes. No hardware or live grant needed.
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildPage} from '../src/dev/index.js';
import {root} from '../src/dev/project.js';

const {chromium} = createRequire(resolve(process.argv[2] || '.','package.json'))('playwright-core');
const directory = mkdtempSync(join(tmpdir(),'taf-midi-'));
let browser;
try {
  mkdirSync(join(directory,'src'));
  mkdirSync(join(directory,'node_modules/@lowtolerance'),{recursive:true});
  for (const [from,to] of [['.','@lowtolerance/taf'],['node_modules/typescript','typescript'],['node_modules/esbuild','esbuild']])
    symlinkSync(join(root,from),join(directory,'node_modules',to),'junction');
  writeFileSync(join(directory,'package.json'),'{"type":"module"}');
  writeFileSync(join(directory,'tsconfig.json'),JSON.stringify({compilerOptions:{target:'ES2022',module:'NodeNext',
    allowJs:true,types:[],rootDir:'src',outDir:'dist'},include:['src']}));
  const source = [
    "import {createElement as h,runView} from '@lowtolerance/taf'",
    "export const midi = true",
    "export default async function app(ui) {",
    "  let hits = 0",
    "  const off = ui.services.midi?.subscribe(e => { if (e.type === 'noteon') hits++ })",
    "  try {",
    "    await runView(ui, () => h('text', {}, 'Hits '+hits+' Held '+(ui.services.midi?.notes.length ?? 0)),",
    "      {tickMs:40,onKey({key},{exit}) { if (key.name === 'escape') exit(); if (key.ch === ' ') hits++ }})",
    "  } finally { off?.() }",
    "}",
  ].join('\n');
  writeFileSync(join(directory,'src/app.js'),source);
  const {web} = await buildPage({directory});
  const url = pathToFileURL(join(directory,web.file)).href;
  browser = await chromium.launch(process.env.TAF_CHROMIUM ? {executablePath:process.env.TAF_CHROMIUM} : {channel:'chrome'});
  const page = await browser.newPage(), errors = [];
  page.setDefaultTimeout(5000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{
    const requests = [], input = new EventTarget(), access = new EventTarget();
    let listeners = 0;
    Object.assign(input,{
      state:'connected',connection:'closed',
      async open() { this.connection = 'open'; },
      async close() { this.connection = 'closed'; },
      addEventListener(...args) { listeners++; EventTarget.prototype.addEventListener.apply(this,args); },
      removeEventListener(...args) { listeners--; EventTarget.prototype.removeEventListener.apply(this,args); },
    });
    access.inputs = new Map([['fake',input]]);
    Object.defineProperty(navigator,'requestMIDIAccess',{value:async options=>{
      requests.push({options,active:navigator.userActivation.isActive});
      if (requests.length === 1) throw new Error('declined');
      return access;
    }});
    globalThis.probe = {
      requests,
      count:()=>listeners,
      press:()=>input.dispatchEvent(Object.assign(new Event('midimessage'),{data:Uint8Array.of(144,42,90)})),
      plug(state) { input.state = state; access.dispatchEvent(new Event('statechange')); },
    };
  });
  const hits = (count,held=0) => page.waitForFunction(expected =>
    document.querySelector('[data-taf=reading]').textContent.includes(expected),'Hits '+count+' Held '+held);
  const button = page.locator('[data-taf=midi]');
  const count = () => page.evaluate(()=>[probe.requests.length,probe.count()]);
  const status = text => page.waitForFunction(expected =>
    document.querySelector('[data-taf=midi-status]').textContent === expected,text);
  await page.goto(url);
  await hits(0);
  await page.keyboard.press('Space');
  await hits(1);
  await button.evaluate(el=>el.click());
  await status('MIDI access unavailable');
  assert.deepEqual(await count(),[0,0]);
  await button.click();
  await status('MIDI access unavailable');
  assert.deepEqual(await count(),[1,0]);
  await button.click();
  await status('Connected');
  assert.deepEqual(await count(),[2,1]);
  await page.evaluate(()=>probe.press());
  await hits(2,1);
  await page.evaluate(()=>probe.plug('disconnected'));
  await status('Waiting for a device');
  await hits(2);
  await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
  assert.equal(await button.textContent(),'Enable MIDI');
  await button.click();
  await status('Waiting for a device');
  await page.evaluate(()=>probe.plug('connected'));
  await status('Connected');
  await button.click();
  assert.deepEqual(await count(),[3,0]);
  await button.focus();
  await page.keyboard.press('Enter');
  await status('Connected');
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Start again'}).click();
  await hits(0);
  assert.deepEqual(await count(),[4,0]);
  await page.evaluate(()=>probe.press());
  await button.click();
  await status('Connected');
  await page.evaluate(()=>probe.press());
  await hits(1,1);
  assert.deepEqual(await count(),[5,1]);
  assert.deepEqual(await page.evaluate(()=>probe.requests),Array(5).fill({active:true,options:{sysex:false}}));
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Start again'}).waitFor();
  assert.deepEqual(await count(),[5,0]);

  writeFileSync(join(directory,'src/app.js'),source.replace('export const midi = true',''));
  await buildPage({directory});
  await page.reload();
  await hits(0);
  assert.equal(await button.isVisible(),false);
  assert.deepEqual(await count(),[0,0]);
  assert.deepEqual(errors,[]);
  console.log('Verified the exported MIDI control in Chromium '+browser.version()+' with a simulated input.');
} finally {
  await browser?.close();
  rmSync(directory,{recursive:true,force:true});
}
