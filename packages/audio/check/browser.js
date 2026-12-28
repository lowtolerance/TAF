// Drive the demo in real Chrome, through the real preview host.
// Run: node check/browser.js <folder with playwright-core> [picture.png]
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { startServer } from '../../../src/dev/server.js';
import { routes } from '../src/preview.js';
import { defineBank } from '../src/bank.js';

const {chromium} = createRequire(resolve(process.argv[2] ?? '.','package.json'))('playwright-core');
const entry = fileURLToPath(new URL('../examples/soundcheck/app.jsx',import.meta.url));
const server = await startServer({apps:[{name:'Soundcheck',path:'soundcheck/app.jsx',icon:'code',entry,exportName:'default'}],port:0,watch:false,reader:true,
  audio:{module:new URL('../src/preview.js',import.meta.url).href,routes}});
const browser = await chromium.launch({...(process.env.TAF_CHROMIUM ? {executablePath:process.env.TAF_CHROMIUM} : {channel:'chrome'}),headless:true,args:['--autoplay-policy=user-gesture-required']});
try {
  const page = await browser.newPage({viewport:{width:1200,height:860}}), errors = [], requests = [];
  page.on('request', request => { if (new URL(request.url()).pathname==='/sound') requests.push(request); });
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
  page.setDefaultTimeout(12000);
  const showing = label => page.waitForFunction(text => document.getElementById('screen').textContent.includes(text),label);
  await showing('stopped / Silent');
  await page.locator('#screen').focus();
  await page.keyboard.press('Enter');
  await showing('playing / Silent');
  await page.waitForTimeout(1500);
  assert.equal(await page.evaluate(() => window.wire.length),0,'nothing is sent before consent');
  assert.equal(await page.evaluate(() => Boolean(window.context)),false,'no audio device before consent');
  assert.equal(requests.length,0,'no files fetched before consent');
  await page.click('#sound');
  await until(() => page.evaluate(() => window.meter),'opened');
  await until(async () => await loud() > .01,'music plays');
  const start = await page.evaluate(() => window.wire.find(m => m.op === 'start'));
  assert.equal(start.asset,'probe');
  assert.ok(start.at > 1.4,'music joined in progress at '+start.at);
  await showing('playing / Sound on');
  assert.match(await page.locator('#reading').textContent(),/Order 00  Pattern 00  Row/);
  assert.equal(requests.length,1);
  assert.equal(new URL(requests[0].url()).search,'?name=probe');
  const headers = requests[0].headers();
  assert.ok(headers['x-taf-id'] && headers['x-taf-generation'] && headers['x-taf-nonce']);
  const permission = Object.fromEntries(Object.entries(headers).filter(([name])=>name.startsWith('x-taf-')));
  const status = async extra => (await page.request.get(server.url+'/sound?name=probe',{headers:{...permission,...extra}})).status();
  assert.equal(await status({'x-taf-generation':'0'}),404);
  assert.equal(await status({'x-taf-nonce':'0'}),404);
  // Pause leaves silence. An effect sounds on its own.
  await page.click('#screen',{position:{x:5,y:5}});
  await page.keyboard.press('p');
  await until(async () => await loud() < .0005,'pause is silent');
  await page.keyboard.press('t');
  await showing('Test 1');
  await until(async () => await loud() > .009,'effect plays');
  await page.keyboard.press('p');
  await until(async () => await loud() > .01,'resumed');
  await page.keyboard.press('m');
  await showing('playing / Muted');
  await until(async () => await loud() < .0005,'app mute');
  await page.keyboard.press('m');
  await until(async () => await loud() > .01,'unmute');
  await page.keyboard.press('-');
  await showing('90%');
  const latency = await page.evaluate(() => window.context.baseLatency);
  if (process.argv[3]) await page.screenshot({path:process.argv[3]});
  await page.click('#sound');
  await until(() => page.evaluate(() => window.context.state === 'closed'),'revoked closes the device');
  await showing('playing / Silent');
  assert.equal(await status({}),404);
  await page.click('#sound');
  await until(async () => await loud() > .01,'comes back');
  assert.equal(await status({}),404);
  await page.keyboard.press('s');
  await showing('stopped / Sound on');
  await until(async () => await loud() < .0005,'stopped');
  await page.reload();
  await showing('stopped / Silent');
  assert.equal(await page.evaluate(()=>Boolean(window.context)),false);
  assert.equal(await status({}),404);
  const bad = await page.evaluate(async () => [(await fetch('/sound?name=probe')).status,(await fetch('/audio/../dev/server.js')).status]);
  assert.deepEqual(bad,[404,404]);
  // The offline graph measures the actual worklet independently of speaker
  // latency. An empty stream push acknowledges the previous port messages.
  const bank = defineBank({impulse:{sample:Uint8Array.of(255,128,128,128),raw:{bits:8,rate:48000}}});
  const frames = await page.evaluate(async sounds=>{
    const {createPlayer} = await import('/audio/web/player.js');
    const starts = [];
    for (const delayMs of [0,7,7.5,100]) {
      const graph = new OfflineAudioContext(2,6400,48000);
      function Context() {
        return {state:'running',async resume(){},async close(){},destination:graph.destination,
          audioWorklet:graph.audioWorklet,sampleRate:graph.sampleRate,get currentTime(){return graph.currentTime;}};
      }
      function Node(_,name,options) { return new AudioWorkletNode(graph,name,options); }
      const player = await createPlayer({Context,Node,load:async()=>Uint8Array.of(255,128,128,128)});
      if (!player.worklet) throw Error('Expected an AudioWorklet');
      player.receive({op:'ready',sounds});
      await Promise.resolve();
      player.receive({op:'start',asset:'impulse',voice:1,channel:'effects',level:1,delayMs});
      if (delayMs===100) player.receive({op:'stop',voice:1});
      const paused = graph.suspend(0), render = graph.startRendering();
      await paused;
      await new Promise((done,fail)=>{
        const timer = setTimeout(()=>fail(Error('Worklet did not drain')),3000);
        player.node.port.addEventListener('message',({data})=>{
          if (data.op==='drain') { clearTimeout(timer); done(); }
        });
        player.node.port.postMessage({op:'push',voice:2,samples:new Int16Array(2),rate:48000});
      });
      await graph.resume();
      starts.push((await render).getChannelData(0).findIndex(x=>Math.abs(x)>.01));
      player.close();
    }
    return starts;
  },bank.describe());
  assert.deepEqual(frames,[72,408,432,-1],'limiter lead plus 0, 336 or 360 samples, then cancellation');
  assert.deepEqual(errors.filter(e => !/404/.test(e)),[]);
  console.log('Chrome: consent, playback, pause, effects, revoke and return all pass. Base latency '+(latency*1000).toFixed(1)+' ms');
} finally { await browser.close(); await server.close(); }
