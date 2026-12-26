import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { TerminalSession } from '@lowtolerance/taf/session';
import { runApp } from '@lowtolerance/taf/runtime';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { makeCaps } from '@lowtolerance/taf/term/caps';
import { localAudio } from '../../examples/taillight/audio-node.js';
import { silentAudio, taillight } from '../../examples/taillight/taillight.js';

const opened = [];
afterEach(() => { for (const s of opened.splice(0)) s.close(); });
function open(services = {}, options = {}) {
  const t = new MemoryTransport({cells:true,cols:96,rows:34,capacity:4000,...options});
  const session = new TerminalSession(t,{diagnostics:true}), done = runApp(session,taillight,services);
  done.catch(() => {});
  let last;
  opened.push(session);
  const text = async (ms = 60) => {
    await wait(ms);
    last = t.take().at(-1) ?? last;
    return Array.from({length:last.rows},(_,y) => last.ch.slice(y*last.cols,(y+1)*last.cols).join('')).join('\n');
  };
  const send = (...keys) => { for (const k of keys) t.send(k.startsWith('^') ? {name:k[1],ctrl:true} : [...k].length === 1 ? {name:'char',ch:k} : {name:k}); };
  return {t,session,done,text,send};
}
const memory = data => ({data, async load() { return this.data ?? null; }, async save(d) { this.data = JSON.parse(JSON.stringify(d)); return 'memory'; }});

test('typing writes notes, undo and redo restore them, and saving persists', async () => {
  const store = memory(), app = open({store});
  await app.text();
  app.send('tab',' ','end','up','z','right','right','A','right','V','5','^z','^y','^s');
  const screen = await app.text(120);
  assert.match(screen,/Saved to memory/);
  assert.match(screen,/● Overpass Lights /);
  app.send('escape','escape');
  await app.done;
  const cells = store.data.patterns[0].tracks[5];
  assert.deepEqual(cells,[[0,0,0,null,'V',5],[62,60,4,12,'',0],[63,0,0,10,'',0]]);
  const again = open({store});
  again.send('tab','end','up');
  assert.match(await again.text(100),/62.*C-44C/);
  again.session.close();
  await assert.rejects(again.done);
});
test('leaving with changes asks first', async () => {
  const app = open();
  app.send(' ','z','escape','escape');
  assert.match(await app.text(),/without saving/);
  app.send('escape');
  assert.match(await app.text(),/BASS/);
  app.send('escape','tab','enter');
  await app.done;
});
test('panels change the song and playback follows the clock', async () => {
  let time = 0;
  const store = memory(), app = open({audio:silentAudio(() => time),store});
  app.send('f2','right','right','escape','f3','c','escape','^s','enter');
  await app.text(100);
  time = 1000;
  const screen = await app.text(200);
  assert.match(screen,/► 1\/11 On-ramp/);
  assert.equal(store.data.insts[3].decay,.84);
  assert.equal(store.data.patterns.length,9);
  app.send('enter','escape');
  await app.done;
});
test('every size and view draws, including resizes mid-panel', async () => {
  const app = open();
  await app.text();
  for (const [c,r] of [[40,12],[20,8],[132,50],[80,25],[300,120],[1,1],[46,30]]) {
    app.t.resize(c,r);
    app.send('f7'); await app.text(30);
    if (c < 24 || r < 8) { assert.match(await app.text(),/^E/); continue; }
    app.send('f2'); await app.text(15); app.t.resize(c+1 > 300 ? 299 : c+1,r); await app.text(15); app.send('escape');
    app.send('f3'); await app.text(15); app.send('escape','f1'); await app.text(15); app.send('escape','enter'); await app.text(20); app.send('enter');
  }
  app.session.close();
  await assert.rejects(app.done,{message:'disconnected'});
});
test('a held key never floods the queue or freezes the scene', async () => {
  const app = open();
  await app.text();
  app.send('enter');
  for (let i = 0; i < 900; i++) app.send(i%2 ? 'left' : 'right');
  await app.text(400);
  const d = app.session.diagnostics;
  assert.equal(d.overflows,0); assert.equal(d.queueDepth,0);
  app.session.close();
  await assert.rejects(app.done);
});
test('16-color CP437 callers get printable frames', async () => {
  const caps = makeCaps('ansi'), app = open({},{cells:false,caps,cols:80,rows:25});
  await wait(100);
  for (const key of ['\x1b[18~','\x1bOP','\x1b']) { app.t.send(key); await wait(90); }
  const out = Buffer.concat(app.t.take().map(b => Buffer.from(b))), text = caps.decode(out).replace(/\x1b\[[0-9;?]*[A-Za-z]/g,'');
  const raw = caps.decode(out);
  assert.match(text,/BASS/);
  assert.match(text,/Backspace/);
  assert.ok(!/38;2;/.test(raw));
  assert.ok(!text.includes('?'));
  app.session.close();
  await assert.rejects(app.done);
});
test('local audio renders, loops, reports position and cleans up', async () => {
  const started = [];
  let ended = 0;
  const audio = localAudio({player:{label:'fake',lag:0,start(file) { started.push(file); return () => { ended++; }; }}});
  const app = open({audio});
  app.send('f6');
  for (let i = 0; i < 100 && !started.length; i++) await wait(100);
  assert.equal(started.length,1);
  assert.ok(audio.position());
  app.send('f6'); await wait(120);
  assert.equal(started.length,2,'an unchanged pattern replays from cache');
  app.send('enter','escape');
  await app.done;
  assert.equal(ended,2);
});
