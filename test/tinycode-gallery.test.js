import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { Screen } from '@lowtolerance/taf/term/screen';
import { makeCaps } from '@lowtolerance/taf/term/caps';
import { runApp } from '@lowtolerance/taf/runtime';
import { TerminalSession } from '@lowtolerance/taf/session';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { gallery, paintPlayer } from '../examples/tinycode/gallery.js';
import { demos } from '../examples/tinycode/demos.js';
import { renderFrame } from '../examples/tinycode/engine.js';

function start(t) {
  const transport = new MemoryTransport({ cells:true, cols:80, rows:24 });
  const session = new TerminalSession(transport);
  const done = runApp(session, gallery);
  t.after(() => session.close());
  async function send(...keys) {
    for (const key of keys) {
      if (Array.isArray(key)) transport.resize(...key);
      else transport.send(key.length === 1 ? { name:'char', ch:key } : { name:key });
    }
    await setImmediate();
    return transport.take().at(-1);
  }
  return { send, done, initial:transport.take()[0] };
}

function contents(frame) {
  return frame.ch.join('');
}

function checkStage(frame, expected) {
  const left = Math.floor((frame.cols-64)/2), top = Math.floor((frame.rows-18)/2);
  for (let y = 0; y < 18; y++) {
    const start = (y+top) * frame.cols + left;
    for (const key of ['ch','fg','bg','at']) {
      assert.deepEqual(frame[key].slice(start,start+64),expected[key].slice(y*64,y*64+64));
    }
  }
}

test('source child survives resize and returns to the paused frame and gallery selection', async t => {
  const a = start(t);
  assert.match(contents(a.initial), /TEXTMODE GALLERY/);
  const selected = await a.send('down');
  assert.match(contents(selected), /02 \/ 02/);
  const held = await a.send('enter',' ','right');
  assert.match(contents(held), /HOLD 001/);
  checkStage(held, renderFrame(demos[1], 1));
  const source = await a.send('s');
  assert.match(contents(source), /SOURCE   \/   Orbit Bloom/);
  assert.ok(contents(source).includes(demos[1].source.slice(0,60)));
  assert.match(contents(await a.send([35,9])), /Resize to 66x22/);
  const resized = await a.send([99,31]);
  assert.match(contents(resized), /Frame 001/);
  const back = await a.send('escape');
  assert.match(contents(back), /HOLD 001/);
  checkStage(back, renderFrame(demos[1], 1));
  await a.send('escape');
  assert.deepEqual(await a.send([80,24]), selected);
  await a.send('q');
  assert.equal(await a.done, 1);
});

test('two galleries maintain independent selections and nested app state', async t => {
  const a = start(t), b = start(t);
  await a.send('enter','n','right');
  assert.match(contents(await b.send('s')), /SOURCE   \/   Phase Shift/);
  assert.match(contents(await a.send('escape')), /02 \/ 02/);
  assert.deepEqual(await b.send('escape'), b.initial);
  await a.send('q');
  assert.equal(await a.done, 1);
  assert.equal(await b.send('q'), undefined);
  assert.equal(await b.done, 0);
});

// Independent imperative composition on the smallest supported screen. Keep
// the same front buffer for successive frames so this also checks byte diffs.
function paintDirect(screen, {demo,frame,f}) {
  screen.clear();
  screen.put(1,0,'TINYCODE',{fg:14});
  screen.put(12,0,demo.name,{fg:15});
  const status = demo.bytes+' B   20 fps   PLAY '+String(f).padStart(3,'0');
  screen.put(65-status.length,0,status,{fg:14});
  screen.box(0,1,66,20,{fg:8},{kind:'single',fillInside:false});
  for (let y=0; y<18; y++) for (let x=0; x<64; x++) {
    const { ch,fg,bg,at } = frame.get(x,y);
    screen.set(x+1,y+2,ch,fg,bg,at);
  }
  screen.put(1,21,'Space pause  ←→ step  S code  N next  R reset  L rate  Esc back',{fg:7});
}

for (const profile of ['modern','ansi']) {
  test('JSX player matches imperative screen and bytes on '+profile, () => {
    const caps = makeCaps(profile);
    const screen = new Screen(66,22), direct = new Screen(66,22);
    for (const demo of demos) for (const f of [0,1,2,71,159,0]) {
      const state = { demo, f, frame:renderFrame(demo,f), fps:20, paused:false };
      paintPlayer({ screen,cols:66,rows:22 },state);
      paintDirect(direct,state);
      assert.deepEqual(screen.snapshot(), direct.snapshot());
      assert.deepEqual(screen.cursor, direct.cursor);
      assert.deepEqual(caps.encode(screen.render(caps)), caps.encode(direct.render(caps)));
      paintPlayer({ screen,cols:66,rows:22 },state);
      assert.equal(screen.render(caps),'');
    }
  });
}
