// Drive the demo in real Chrome, through the real preview host.
// Run: node check/browser.js <folder with playwright-core> [picture.png]
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { startServer } from '../../../src/dev/server.js';
import { routes } from '../src/preview.js';

const {chromium} = createRequire(resolve(process.argv[2] ?? '.','package.json'))('playwright-core');
const entry = fileURLToPath(new URL('../examples/soundcheck/app.js',import.meta.url));
const server = await startServer({apps:[{name:'Soundcheck',path:'soundcheck/app.js',icon:'code',entry,exportName:'default'}],port:0,watch:false,
  audio:{module:new URL('../src/preview.js',import.meta.url).href,routes}});
const browser = await chromium.launch({channel:'chrome',headless:true,args:['--autoplay-policy=user-gesture-required']});
try {
  const page = await browser.newPage({viewport:{width:1200,height:860}}), errors = [], wire = [];
  page.on('pageerror',e => errors.push(e.message));
  page.on('console',m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => {
    // Listen to what reaches the speakers.
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (to,...rest) {
      if (to === this.context.destination) { const m = window.meter = new AnalyserNode(this.context,{fftSize:32768}); connect.call(this,m); window.context = this.context; }
      return connect.call(this,to,...rest);
    };
    window.EventSource = class extends EventSource { constructor(...a) { super(...a); window.wire = []; this.addEventListener('message',e => { const m = JSON.parse(e.data); if (m.type === 'audio') window.wire.push(m); }); } };
  });
  const loud = () => page.evaluate(() => { const x = new Float32Array(window.meter.fftSize); window.meter.getFloatTimeDomainData(x); return Math.sqrt(x.reduce((s,v) => s+v*v,0)/x.length); });
  const until = async (test,what) => { for (let i = 0; i < 60; i++) { if (await test()) return; await page.waitForTimeout(100); } assert.fail(what); };
  await page.goto(server.url);
  await page.waitForFunction(() => document.getElementById('screen').textContent.includes('Press Sound to listen'));
  await page.waitForTimeout(1500);
  assert.equal(await page.evaluate(() => window.wire.length),0,'nothing is sent before consent');
  assert.equal(await page.evaluate(() => Boolean(window.context)),false,'no audio device before consent');
  await page.click('#sound');
  await until(() => page.evaluate(() => window.meter),'opened');
  await until(async () => await loud() > .01,'music plays');
  const start = await page.evaluate(() => window.wire.find(m => m.op === 'start'));
  assert.equal(start.asset,'road');
  assert.ok(start.at > 1.4,'music joined in progress at '+start.at);
  await page.waitForFunction(() => document.getElementById('screen').textContent.includes('Playing'));
  // Pause leaves silence. An effect sounds on its own.
  await page.click('#screen',{position:{x:5,y:5}});
  await page.keyboard.press('p');
  await until(async () => await loud() < .0005,'pause is silent');
  await page.keyboard.press('3');
  await until(async () => await loud() > .02,'boom');
  await page.keyboard.press('p');
  await until(async () => await loud() > .03,'resumed');
  const delay = await page.evaluate(async () => {
    const x = new Float32Array(2048); document.getElementById('screen').focus();
    return [window.context.baseLatency,window.context.outputLatency ?? 0,x.length];
  });
  if (process.argv[3]) await page.screenshot({path:process.argv[3]});
  await page.click('#sound');
  await until(() => page.evaluate(() => window.context.state === 'closed'),'revoked closes the device');
  await page.click('#sound');
  await until(async () => await loud() > .01,'comes back');
  await page.reload();
  const bad = await page.evaluate(async () => [(await fetch('/sound?id=x&generation=1&name=road')).status,(await fetch('/audio/../dev/server.js')).status]);
  assert.deepEqual(bad,[404,404]);
  assert.deepEqual(errors.filter(e => !/404/.test(e)),[]);
  console.log('Chrome: consent, playback, pause, effects, revoke and return all pass. Base latency '+(delay[0]*1000).toFixed(1)+' ms');
} finally { await browser.close(); await server.close(); }
