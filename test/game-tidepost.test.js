import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {assertAccessible,assertCleanCapture,captureApp,createTestClock} from '@lowtolerance/taf/testing';
import {createMemoryGameStore} from '@lowtolerance/taf/game/persistent';
import {presentation} from '../src/session/presentation.js';
import app from '../examples/tidepost/app.js';
import {tidepost,openHarbor,crossing,guide} from '../examples/tidepost/harbor.js';

test('the lighthouse, ghost trail and six-credit settlement survive every login',()=>{
  const store=createMemoryGameStore();
  let port=tidepost(store);
  for (let i=0;i<24;i++) {
    assert.ok(port.act(port.read().next));
    port.close();
    port=tidepost(store);
    if (port.read().state.phase==='claim') assert.equal(port.read().scene.trail.length,9);
  }
  const view=port.read();
  assert.equal(view.state.phase,'done');
  assert.equal(view.notice,'Sol lit your beacon');
  assert.deepEqual(view.state.jobs.balances,{Nia:4,Sol:6});
  assert.equal(view.scene.trail.length,12);
  assert.equal(port.act('use'),false);
  port.close();
});

for (const [label,caps] of [
  ['ANSI 16',makeCaps('ansi')],['ANSI 256',makeCaps('modern',{color:256})],
  ['RGB',makeCaps('modern')],['PIXEL',makeCaps('web')],
]) test('Tidepost 40x14 '+label+' handoff, pay and mail',async t=>{
  const cells=label==='PIXEL',clock=createTestClock();
  const wire=new MemoryTransport({cols:40,rows:14,caps,cells});
  if (cells) wire.pixels={width:8,height:16};
  const session=new TerminalSession(wire,{clock});
  presentation.get(session).viewClock=clock;
  t.after(()=>session.close());
  const running=runApp(session,app);
  running.catch(()=>{});
  async function send(ch) {
    wire.send(cells?{name:'char',ch}:caps.encode(ch));
    await turn();
  }
  const text=()=>session.screen.ch.join('');
  await turn();
  assert.match(text(),/TIDEPOST/);
  for (const c of ['Nia','█','▀','Next up','gold flag']) assert.ok(text().includes(c),c);
  if (cells) {
    assert.match(text(),/ANSI 16/);
    assert.ok(wire.take().every(frame=>!frame.images?.length));
    for (const tier of ['ANSI 256','RGB','PIXEL']) {
      await send('t');
      assert.ok(text().includes(tier));
    }
    const img=wire.take().at(-1).images[0];
    assert.equal(img.pixels.length,304*144);
    assert.ok(new Set(img.pixels).size>20);
  } else {
    const raw=Buffer.concat(wire.take()).toString('latin1');
    if (label==='ANSI 16') assert.doesNotMatch(raw,/\x1b\[(?:\d+;)*(?:38|48);[25];/);
    if (label==='ANSI 256') assert.match(raw,/38;5;\d+/);
    if (label==='RGB') assert.match(raw,/38;2;\d+;\d+;\d+/);
  }
  await send('w');
  assert.match(text(),/Next right/);
  await send('r');
  await send('v');
  const seen=new Set();
  for (let i=0;i<40;i++) {
    clock.advance(250);
    await turn();
    wire.take();
    for (const msg of ['in escrow','Claim','Carry fuel','Mail sent','HARBOR LIT'])
      if (text().includes(msg)) seen.add(msg);
  }
  assert.equal(seen.size,5,[...seen].join(', '));
  assert.match(text(),/Sol lit your beacon/);
  assert.match(text(),/1. Cove 92 +2. Inlet 89/);
  assert.ok(text().includes(label));
  await send('r');
  assert.match(text(),/Next up/);
  await send('q');
  await running;
  assert.equal(clock.pending,0);
});

test('Tidepost plain readers can navigate by the next action without map colors',async()=>{
  const result=await captureApp(app,{profile:'ansi',cols:40,rows:14,plain:true,
    reducedMotion:true,steps:[{key:'w'}]});
  assertCleanCapture(result);
  assertAccessible(result);
  assert.match(result.text,/Next right/);
  assert.match(result.text,/Lighthouse at 7,4/);
});

function posted() {
  const store=createMemoryGameStore(),port=tidepost(store);
  for (let i=0;i<9;i++) assert.ok(port.act(port.read().next));
  assert.equal(port.read().state.phase,'night');
  port.close();
  return store;
}
test('abandoned jobs return escrow and reopen the harbor at the deadline',()=>{
  const store=posted(),host=openHarbor(store,()=>9*crossing);
  assert.equal(host.advance().processed,2);
  const {events,structures,state}=host.read();
  assert.equal(state.phase,'build');
  assert.equal(state.jobs.escrow,0);
  assert.equal(state.jobs.balances.Nia,10);
  assert.deepEqual(events,[]);
  assert.deepEqual(structures,[]);
  assert.ok(host.connect('Nia').act(10,'up'));
});
test('an early returning owner cannot block a second player from settling the job',()=>{
  const host=openHarbor(posted(),()=>crossing);
  host.advance();
  const nia=host.connect('Nia'),sol=host.connect('Sol');
  for (let i=0;i<13;i++) assert.ok(sol.act(i+1,guide(host.read().state)));
  assert.equal(host.read().state.phase,'mail');
  assert.equal(host.read().state.jobs.balances.Sol,6);
  assert.equal(nia.read().notices.length,0);
});

test('a claimed job also refunds at 72h and the same players can start over',()=>{
  const store=posted();
  let time=crossing;
  const host=openHarbor(store,()=>time);
  const sol=host.connect('Sol');
  assert.ok(sol.act(1,'use'));
  time=9*crossing;
  assert.equal(host.advance().processed,1);
  assert.equal(host.read().state.jobs.balances.Nia,10);
  host.close();
  const second=tidepost(store);
  for (let i=0;i<24;i++) assert.ok(second.act(second.read().next));
  assert.equal(second.read().notice,'Sol lit your beacon');
  second.close();
});

test('reopening corrupt Tidepost state cannot change the stored revision',()=>{
  for (const change of [{path:null},{actor:{x:17,y:5}},{inlet:null},{jobs:{total:10}}]) {
    const store=createMemoryGameStore();
    const port=tidepost(store);
    port.close();
    const {value,version}=store.load('tidepost');
    assert.ok(store.commit('tidepost',version,{...value,state:{...value.state,...change}}));
    assert.throws(()=>tidepost(store),/save/);
    assert.equal(store.load('tidepost').version,version+1);
  }
});
