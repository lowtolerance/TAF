import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { runApp } from '@lowtolerance/taf/runtime';
import { TerminalSession } from '@lowtolerance/taf/session';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { makeCaps } from '@lowtolerance/taf/term/caps';
import { decodeCP437, encodeCP437 } from '@lowtolerance/taf/term/cp437';
import harbor from '../../examples/harbor/app.js';

function crossing(t, {audio,mode} = {}) {
  let now = 0, semantics;
  t.mock.timers.enable({apis:['setTimeout']});
  const transport = new MemoryTransport({cells:true});
  const session = new TerminalSession(transport,{mouse:true,onSemantics:items=>{ semantics=items; }});
  const done = runApp(session,ui=>harbor(ui,{now:()=>now,mode}),{audio});
  t.after(()=>session.close());
  const frame = () => transport.take().at(-1);
  async function tick(ms) {
    now += ms;
    t.mock.timers.tick(ms);
    await turn();
    return frame();
  }
  async function key(name) {
    transport.send(name.length===1 ? {name:'char',ch:name} : {name});
    await turn();
    return frame();
  }
  async function gesture(scene,from,to=from) {
    const send = (action,index) => transport.send({
      kind:'pointer',action,revision:scene.pointerRevision,button:0,deltaRows:0,
      row:Math.floor(index/scene.cols),col:index%scene.cols,shift:false,alt:false,ctrl:false,
    });
    send('press',from);
    send('release',to);
    await turn();
    return frame();
  }
  return {session,transport,done,key,tick,gesture,frame,read:()=>semantics};
}

const text = frame => frame.ch.join('');
const art = frame => frame.fg.slice(frame.cols,(frame.rows-5)*frame.cols);

test('Night Harbor synchronizes the beacon, ship, optional effect and semantic reading order',async t=>{
  const cues = [];
  const audio = {play(id,{channel}) {
    cues.push([id,channel]);
    return {active:true,stop(){ cues.push('stop'); }};
  }};
  const app = crossing(t,{audio});
  const initial = app.frame(), description = app.read();
  assert.match(text(initial),/NIGHT HARBOR.+P Pause/);
  assert.ok(description.some(item=>item.label.includes('striped lighthouse')));
  assert.equal(description.filter(item=>item.role==='surface').length,2);
  assert.equal(decodeCP437(encodeCP437(text(initial))),text(initial));
  assert.notDeepEqual(art(await app.tick(3000)),art(initial));
  const pass = await app.tick(3000);
  assert.ok(text(pass).indexOf('▄█▀█▄') > text(initial).indexOf('▄█▀█▄'));
  assert.deepEqual(app.read(),description);
  assert.deepEqual(cues,[['kick','effects']]);
  assert.match(text(await app.key('p')),/P Play.+Paused/);
  assert.deepEqual(cues,[['kick','effects'],'stop']);
  assert.equal(await app.tick(6000),undefined);
  assert.notDeepEqual(art(await app.key('left')),art(pass));
  assert.deepEqual(art(await app.key('right')),art(pass));
  assert.equal(cues.length,2);
  const replay = await app.key('r');
  assert.deepEqual(art(replay),art(initial));
  assert.match(text(replay),/P Pause/);
  await app.tick(6000);
  await app.key('q');
  await app.done;
  assert.deepEqual(cues,[['kick','effects'],'stop',['kick','effects'],'stop']);
  assert.equal(app.session.reading,false);
  assert.equal(await app.tick(6000),undefined);
});

test('Night Harbor scrubs by click and drag, interrupts a dissolve and restores compact controls',async t=>{
  const app = crossing(t);
  const first = app.frame(), quarter = text(first).indexOf('┼');
  assert.ok(quarter>0);
  const paused = await app.gesture(first,quarter);
  assert.match(text(paused),/P Play/);
  assert.equal(text(paused)[quarter],'■');
  const scrub = await app.gesture(paused,quarter,quarter+38);
  assert.equal(text(scrub)[quarter+38],'■');
  assert.notDeepEqual(art(scrub),art(paused));
  const dawn = await app.gesture(scrub,text(scrub).indexOf('D Dawn'));
  assert.match(text(dawn),/D Night/);
  assert.deepEqual(art(dawn),art(scrub));
  const halfway = await app.tick(400);
  assert.notDeepEqual(art(halfway),art(dawn));
  assert.deepEqual(art(await app.key('d')),art(halfway));
  assert.deepEqual(art(await app.tick(800)),art(scrub));
  app.transport.resize(32,12);
  await turn();
  assert.match(text(app.frame()),/Resize to 40x14/);
  app.transport.resize(40,14);
  await turn();
  assert.match(text(app.frame()),/NIGHT HARBOR.+P Pause.+R Replay.+D Dawn.+M full.+Q Quit/);
  assert.match(text(await app.key('m')),/M reduced.+Still view/);
  assert.equal(await app.tick(10000),undefined);
  assert.match(text(await app.key('d')),/D Night/);
  assert.equal(await app.tick(10000),undefined);
  assert.match(text(await app.key('m')),/M off/);
  assert.match(text(await app.key('m')),/M full.+Sailing/);
  await app.key('escape');
  await app.done;
});

test('A plain CP437 host stays still and can change scenes without terminal controls',async t=>{
  const transport = new MemoryTransport({caps:makeCaps('ansi'),cols:40,rows:14});
  const session = new TerminalSession(transport,{plain:true});
  t.after(()=>session.close());
  const done = runApp(session,harbor);
  const read = () => decodeCP437(Buffer.concat(transport.take()));
  const opening = read();
  assert.match(opening,/NIGHT HARBOR[\s\S]+striped lighthouse[\s\S]+M off/);
  assert.doesNotMatch(opening,/\x1b/);
  transport.send(Buffer.from('md'));
  await turn();
  const sunrise = read();
  assert.match(sunrise,/sunrise/);
  assert.doesNotMatch(sunrise,/\x1b|Sailing/);
  transport.send(Buffer.from('q'));
  await done;
  assert.equal(session.reading,false);
});
