// Optional local browser check, synthetic video and a left-channel test signal.
// Use playwright-core from a separate directory like scripts/check-browser.mjs.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {deflateSync} from 'node:zlib';
import {resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {serve} from './web.js';
import {createDisplay} from './display.js';

const {chromium} = createRequire(resolve(process.argv[2] || '.', 'package.json'))('playwright-core');
const browser = await chromium.launch(process.env.TAF_CHROMIUM
  ? {executablePath:process.env.TAF_CHROMIUM} : {channel:'chrome'});
let host;
try {
  const opened = Promise.withResolvers();
  host = await serve({
    async run(session, options) {
      const display = createDisplay(session, options);
      opened.resolve({session, display, pixelSink:options.pixelSink,refresh:options.refresh});
      await new Promise(done => session.signal.addEventListener('abort', done, {once:true}));
    },
    async close() {},
  });
  const page = await browser.newPage({hasTouch:true});
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  // Measure Web Audio immediately before the destination. Preserve the
  // original connection and attach one stereo analyser pair per context.
  await page.addInitScript(() => {
    const connect = AudioNode.prototype.connect;
    const taps = new WeakMap();
    window.peaks = [0,0];
    AudioNode.prototype.connect = function (destination, ...args) {
      if (destination instanceof AudioDestinationNode) {
        if (!taps.has(this.context)) {
          const splitter = this.context.createChannelSplitter(2);
          taps.set(this.context, splitter);
          for (const channel of [0,1]) {
            const meter = this.context.createAnalyser();
            const samples = new Float32Array(meter.fftSize);
            splitter.connect(meter, channel);
            setInterval(() => {
              meter.getFloatTimeDomainData(samples);
              peaks[channel] = Math.max(peaks[channel], ...samples);
            }, 12);
          }
        }
        connect.call(this, taps.get(this.context));
      }
      return connect.call(this, destination, ...args);
    };
  });

  await page.goto(host.url);
  await page.getByText('Connected', {exact:true}).waitFor();
  const {session, display, pixelSink,refresh} = await opened.promise;
  const width = 320, height = 200, rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = i & 255;
    rgba[i + 1] = i >> 10;
    rgba[i + 2] = rgba[i + 3] = 255;
  }
  const indexed = Buffer.alloc(width * height + 768);
  indexed.set([123, 56, 7]);
  const header = Buffer.of(1, 0, 0, 0, 0);
  header.writeUInt16LE(width, 1);
  header.writeUInt16LE(height, 3);
  assert(pixelSink(Buffer.concat([header, deflateSync(indexed)])));
  await page.locator('#image').waitFor();
  const native = await page.locator('#image').evaluate(c =>
    [...c.getContext('2d').getImageData(0, 0, 1, 1).data]);
  assert.deepEqual(native, [123,56,7,255]);
  // Skip a dependency. The client must preserve its last complete picture,
  // request a keyframe and recover even if further deltas arrive first.
  assert(pixelSink(Buffer.of(2,2,0)));
  for(let i=0;i<100 && !refresh();i++) await sleep(10);
  assert.equal(refresh(),1);
  assert(pixelSink(Buffer.of(2,3,0)));
  indexed[0]=99;
  assert(pixelSink(Buffer.concat([header,deflateSync(indexed)])));
  await page.waitForFunction(()=>document.querySelector('#image').getContext('2d')
    .getImageData(0,0,1,1).data[0]===99);
  // A burst of dependent palette changes must span separate browser
  // refreshes. Sampling the canvas also catches a shared stale palette.
  await page.evaluate(()=>{
    const ctx=document.querySelector('#image').getContext('2d');
    const samples=window.burst=[];
    function sample() {
      const red=ctx.getImageData(0,0,1,1).data[0];
      if(red!==99 && samples.at(-1)!==red) samples.push(red);
      if(red!==105) requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  });
  for(let i=1;i<=6;i++) {
    indexed[0]=99+i;
    assert(pixelSink(Buffer.concat([Buffer.of(2,i,3),indexed.subarray(0,768)])));
  }
  await page.waitForFunction(()=>window.burst.at(-1)===105);
  assert.deepEqual(await page.evaluate(()=>window.burst),[100,101,102,103,104,105]);
  assert.equal(refresh(),1);
  assert(pixelSink(Buffer.of(1)));
  await page.locator('#image').waitFor({state:'hidden'});
  const frame = {width, height, rgba};
  assert.equal(display.present(frame), 'kitty');
  await page.locator('#image').waitFor();
  const pixel = await page.locator('#image').evaluate(c => {
    return [...c.getContext('2d').getImageData(0, 0, 1, 1).data];
  });
  assert.deepEqual(pixel, [0,0,255,255]);
  await page.keyboard.press('w');
  for (const phase of ['press','release']) {
    const key = await session.key(1500);
    assert.equal(key?.ch, 'w');
    assert.equal(key?.phase, phase);
  }
  await page.getByRole('button', {name:'Watch',exact:true}).tap();
  assert.equal((await session.key(1500))?.ch, 'w');

  session.screen.put(1, 0, 'Lobby');
  assert.equal(display.presentRegion(frame, {x:10,y:5,w:18,h:6}), 'kitty');
  await page.waitForFunction(() => {
    const c = document.querySelector('#image');
    return !c.hidden && c.width === 144 && c.style.left === '12.5%' && c.style.top === '20%';
  });

  const pcm = Buffer.alloc(4 * 735);
  for (let i = 0; i < 735; i++) pcm.writeInt16LE(Math.round(12000 * Math.sin(2 * Math.PI * i / 21)), i * 4);
  assert.equal(display.audio(pcm), false);
  await page.locator('#sound').click();
  await page.getByRole('button', {name:'Mute',exact:true}).waitFor();
  for (let i = 0; i < 15; i++) {
    display.audio(pcm);
    await sleep(33);
  }
  await page.waitForFunction(() => peaks[0] > 0.1);
  const levels = await page.evaluate(() => peaks);
  assert(levels[1] < 0.01, 'Right channel must stay silent');
  await page.locator('#sound').click();
  await page.getByText('Enable sound', {exact:true}).waitFor();
  for (let i = 0; i < 20 && display.audio(pcm); i++) await sleep(15);
  assert.equal(display.audio(pcm), false);
  display.release();
  await page.locator('#image').waitFor({state:'hidden'});
  assert.deepEqual(errors, []);
  console.log('Chromium', browser.version(), 'indexed and Kitty pixels, PiP, keyboard, touch, mute and cleanup passed. Stereo peaks', levels);
} finally {
  await browser.close();
  await host?.close();
}
