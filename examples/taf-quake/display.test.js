import assert from 'node:assert/strict';
import {test} from 'node:test';
import {inflateSync} from 'node:zlib';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {TerminalSession} from '@lowtolerance/taf/session';
import {createDisplay} from './display.js';
import {listenAudio, socketAudioSink} from './web-audio.js';
import {createWebDisplay} from './web-display.js';

const frame = {width:1, height:2, rgba:Buffer.from([255,0,0,255, 0,0,255,255])};
const kitty = makeCaps('web', {kittyGraphics:true});
const sixel = makeCaps('modern', {sixel:true, cellWidth:8, cellHeight:16});
function viewer(t, {options, caps = kitty, plain, capacity, web, reducedMotion} = {}) {
  const wire = new MemoryTransport({caps:{...caps}, capacity});
  if (web) wire.kind = 'web';
  wire.reducedMotion = reducedMotion;
  const session = new TerminalSession(wire, {plain});
  const display = createDisplay(session, options);
  t.after(() => {display.release(); session.close();});
  return {display, wire, session, take:() => Buffer.concat(wire.take())};
}

test('RGBA reaches Kitty and Sixel, then follows live grants and resize', t => {
  const {display, wire, take} = viewer(t);
  assert.equal(display.present(frame), 'kitty');
  const payload = take().toString('ascii').match(/m=0;([^\x1b]+)/)[1];
  assert.deepEqual([...inflateSync(Buffer.from(payload, 'base64'))], [255,0,0, 0,0,255]);
  wire.resize(8, 4);
  assert.match(take().toString(), /a=d,d=I,q=2,i=1791/);
  wire.caps = {...sixel};
  assert.equal(display.present(frame), 'sixel');
  assert.match(take().toString(), /q"1;1;24;48.*;2;100;0;0.*;2;0;0;100/);
  wire.caps.sixel = false;
  assert.equal(display.present(frame), 'blocks');
  assert.match(take().toString(), /48;2;255;0;0/);
  display.release();
  assert.equal(display.present(frame), 'skipped');
});

test('native indexed images avoid RGBA expansion and honor palette changes', t => {
  const {display, take, session} = viewer(t);
  const indexed = Buffer.alloc(768 + 2);
  indexed.set([255,0,0, 0,0,255]);
  indexed[769] = 1;
  const native = {width:1, height:2, indexed, get rgba() { throw Error('unnecessary RGBA expansion'); }};
  assert.equal(display.present(native), 'kitty');
  const payload = take().toString('ascii').match(/m=0;([^\x1b]+)/)[1];
  assert.deepEqual([...inflateSync(Buffer.from(payload, 'base64'))], [255,0,0, 0,0,255]);
  indexed.set([0,255,0]);
  assert.equal(display.presentRegion(native, {x:1, y:2, w:1, h:1}), 'kitty');
  assert.equal(session.screen.get(1, 2).fg, 0x100ff00);
  native.indexed = indexed.subarray(1);
  assert.equal(display.present(native), 'skipped');
});

test('classic, bounded, ungranted web and plain sessions keep their own fallback', t => {
  for (const args of [
    {caps:makeCaps('ansi', {kittyGraphics:true})},
    {options:{maxBitmapBytes:12}},
    {web:true, caps:makeCaps('web')},
  ]) {
    const {display, take} = viewer(t, args);
    assert.equal(display.present(frame), 'blocks');
    const bytes = take();
    assert(bytes.length);
    assert(!bytes.includes('\x1b_G'));
  }
  const {display, take} = viewer(t, {plain:true});
  assert.equal(display.present(frame, 'Camera 2'), 'plain');
  assert.match(take().toString(), /Camera 2/);
});

test('refuse truncated and oversized frames, skip blocked output and clean up on drain', t => {
  const {display, take, session} = viewer(t, {capacity:1});
  for (const bad of [null, {...frame,width:0}, {...frame,width:0.5}, {...frame,height:3},
    {...frame,rgba:new Uint32Array(8)}, {width:1024,height:513,rgba:Buffer.alloc(1024*513*4)}]) {
    assert.equal(display.present(bad), 'skipped');
  }
  assert.equal(take().length, 0);
  assert.equal(display.present(frame), 'kitty');
  assert.equal(display.present(frame), 'skipped');
  display.release();
  display.release();
  session.screen.put(0, 0, 'Returned');
  session.flush();
  assert.match(take().toString(), /a=T/);
  assert.match(take().toString(), /a=d/);
  assert.match(take().toString(), /Returned/);
});

test('PiP preserves adjacent labels and wide glyphs, and paints usable cells first', t => {
  const {display, session, take} = viewer(t, {web:true, options:{webRegion:true}});
  const area = {x:10,y:3,w:4,h:4};
  session.screen.put(0, 3, 'Lobby');
  session.screen.put(9, 3, '界');
  assert.equal(display.presentRegion(frame, area), 'skipped');
  assert.equal(display.presentRegion(frame, {...area,x:-1}), 'skipped');
  assert.equal(display.presentRegion(frame, {...area,w:71}), 'skipped');
  session.screen.put(9, 3, '  ');
  assert.equal(display.presentRegion(frame, area), 'kitty');
  const output = take().toString();
  assert.match(output, /Lobby[\s\S]*48;2;255;0;0[\s\S]*,x=10,y=3,q=2/);
  assert.equal(session.screen.get(0, 3).ch, 'L');
  display.release();
  assert.match(take().toString(), /a=d/);
  const classic = viewer(t, {caps:makeCaps('ansi')});
  assert.equal(classic.display.presentRegion(frame, area), 'blocks');
  assert.equal(classic.session.screen.get(10, 3).ch, '▀');
});

test('reduced motion limits redraws and resize gets an immediate update', t => {
  let clock = 0;
  const {display, wire} = viewer(t, {reducedMotion:true, options:{now:() => clock}});
  assert.equal(display.present(frame), 'kitty');
  clock = 300;
  assert.equal(display.present(frame), 'skipped');
  clock = 340;
  assert.equal(display.present(frame), 'kitty');
  wire.resize(70, 20);
  assert.equal(display.present(frame), 'kitty');
});

test('stereo effects through the TAF service honor consent and disconnect', t => {
  const pushes = [];
  const voice = {
    active:false,
    push:(samples, rate) => pushes.push({samples:[...samples], rate}),
    stop() { this.active = false; },
  };
  const audioService = {stream({channel}) { assert.equal(channel, 'effects'); return voice; }};
  const {display, session} = viewer(t, {options:{audioService}});
  const pcm = Buffer.from([0, 255,127,0,128]).subarray(1);
  assert(!display.audio(pcm));
  voice.active = true;
  for (const bad of [null, Buffer.alloc(0), Buffer.alloc(3), Buffer.alloc(44104)]) assert(!display.audio(bad));
  assert(display.audio(pcm));
  assert.deepEqual(pushes, [{samples:[32767,-32768], rate:22050}]);
  session.close();
  assert(!voice.active);
  assert(!display.audio(pcm));
});

test('dedicated browser audio channel checks per-packet authorization and congestion', t => {
  let allowed = false;
  const socket = Object.assign(new EventTarget(), {
    readyState:1, bufferedAmount:0,
    send(data) { this.dispatchEvent(new MessageEvent('message', {data:Uint8Array.from(data).buffer})); },
  });
  const log = [];
  const stream = {active:true, push:samples => log.push([...samples]), stop() { this.active = false; }};
  listenAudio(socket, {stream:() => stream});
  const audioSink = socketAudioSink(socket, () => allowed);
  const {display, take} = viewer(t, {options:{audioSink}});
  const pcm = Buffer.from([1,0,2,0]);
  assert(!display.audio(pcm));
  allowed = true;
  socket.bufferedAmount = 12000;
  assert(!display.audio(pcm));
  socket.bufferedAmount = 0;
  assert(display.audio(pcm));
  assert.equal(take().length, 0);
  socket.dispatchEvent(new Event('close'));
  socket.send(pcm);
  assert(!stream.active);
  assert.deepEqual(log, [[1,2]]);
});

test('web overlay decodes chunked Kitty and PiP, then discards stale in-flight work', async t => {
  const {display, wire} = viewer(t, {web:true, options:{webRegion:true}});
  const text = [], errors = [];
  let painted = Promise.withResolvers();
  const canvas = {style:{}, getContext:() => ({
    createImageData:(w, h) => ({data:new Uint8ClampedArray(w * h * 4)}),
    putImageData:image => painted.resolve(image.data),
  })};
  const overlay = createWebDisplay(canvas, {
    grid:() => ({cols:80, rows:25}), write:bytes => text.push(bytes),
    onError:error => {errors.push(error); painted.reject(error);},
  });
  const receive = () => wire.take().forEach(overlay.packet);
  const rgba = Buffer.alloc(80 * 60 * 4);
  let number = 123;
  for (let i = 0; i < rgba.length; i++) rgba[i] = (number = Math.imul(number,1664525) + 1013904223) >>> 24;
  rgba.set(frame.rgba);
  assert.equal(display.present({width:80, height:60, rgba}), 'kitty');
  const [packet] = wire.take();
  assert(packet.length > 4096);
  overlay.packet(packet);
  assert.deepEqual([...(await painted.promise).slice(0, 8)], [...frame.rgba]);
  assert.equal(canvas.hidden, false);
  assert.equal(canvas.width, 80);
  assert.equal(canvas.style.width, '80%');
  assert(!Buffer.concat(text).includes('\x1b_G'));
  painted = Promise.withResolvers();
  assert.equal(display.presentRegion(frame, {x:10,y:5,w:4,h:4}), 'kitty');
  receive();
  await painted.promise;
  assert.equal(canvas.style.left, '12.5%');
  assert.equal(canvas.style.top, '20%');
  assert.deepEqual(errors, []);
  display.release();
  receive();
  assert(canvas.hidden);
  overlay.packet(packet);
  overlay.clear();
  await new Promise(resolve => setTimeout(resolve, 20));
  assert(canvas.hidden);
});
