import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as turn } from 'node:timers/promises';
import { runApp } from '@lowtolerance/taf/runtime';
import { TerminalSession, Disconnected } from '@lowtolerance/taf/session';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { makeCaps } from '@lowtolerance/taf/term/caps';
import { createAudio } from '@lowtolerance/taf/audio';
import stepdeck from '../../examples/stepdeck/app.js';
import { createClock } from '../../examples/stepdeck/clock.js';

function start(t, options={}, services={}) {
  const wire = new MemoryTransport({cells:true,capacity:128,...options});
  const session = new TerminalSession(wire, {mouse:true});
  t.after(() => session.close());
  const done = runApp(session, stepdeck, services);
  let frame, text;
  async function wait(label) {
    const deadline = performance.now() + 4000;
    do {
      await turn();
      const next = wire.take().at(-1);
      if (!next) continue;
      frame = next;
      text = frame.ch.join('');
      if (text.includes(label)) return text;
    } while (performance.now() < deadline);
    assert.fail('Expected ' + label + ' in ' + text);
  }
  function keys(...names) {
    for (const name of names) wire.send(name.length === 1 ? {name:'char',ch:name} : {name});
  }
  function click(label, dx=0, dy=0, deltaRows=0) {
    const i = text.indexOf(label);
    assert.ok(i>=0, label);
    for (const action of (deltaRows ? ['wheel'] : ['press','release'])) {
      wire.send({kind:'pointer',action,button:deltaRows ? null : 0,deltaRows,
        col:i%frame.cols+dx,row:Math.floor(i/frame.cols)+dy, revision:frame.pointerRevision,
        shift:false,ctrl:false,alt:false});
    }
  }
  return {wire,session,keys,wait,click,done};
}

test('Stepdeck maps entire pads, resizes, and shares one cursor with the keyboard', async t => {
  const a = start(t);
  const b = start(t,{cols:40,rows:16});
  await a.wait('KICK 01 ON');
  a.click('SNARE',6+4*15+3,1);
  await a.wait('SNARE 16 ON');
  a.keys('right','enter');
  await a.wait('SNARE 16 OFF');
  a.wire.resize(30,14);
  await a.wait('Resize to 40x16');
  a.wire.resize(40,16);
  await a.wait('SNARE 16 OFF');
  a.click('CLAP',6+2*8+1);
  await a.wait('CLAP 09 ON');
  a.click('CLAP',6,0,-1);
  await a.wait('105 BPM');
  a.keys('m');
  await a.wait('CLAP 09 ON MUTED');
  a.keys('escape');
  b.keys('escape');
  const one = await a.done, two = await b.done;
  assert.equal(one.bpm,105);
  assert.equal(two.bpm,104);
  assert.equal(one.bank[0].tracks[3][8],true);
  assert.equal(two.bank[0].tracks[3][8],false);
  assert.equal(two.muted[3],false);
});

test('child cancellation restores name editing after resize and banks keep independent drafts', async t => {
  const a = start(t);
  a.keys('backtab','end','p','f2');
  await a.wait('Pattern bank');
  a.wire.resize(40,16);
  await a.wait('Pattern bank');
  a.keys('escape','m');
  await a.wait('Backbeatpm');
  a.keys('enter','f2');
  await a.wait('Pattern bank');
  a.click('Four floor');
  await a.wait('02    Four floor');
  a.click('[ Clear ]');
  await a.wait('Clear this pattern?');
  a.click('Cancel');
  await a.wait('KICK 01 ON');
  a.click('[ Clear ]');
  await a.wait('Clear this pattern?');
  a.click('OK');
  await a.wait('KICK 01 OFF');
  a.click('[ Stats ]');
  await a.wait('Banks 2');
  a.click('[ Exit ]');
  const {bank,slot} = await a.done;
  assert.equal(slot,1);
  assert.equal(bank[0].name,'Backbeatpm');
  assert.equal(bank[0].tracks[0][0],true);
  assert.equal(bank[1].tracks.flat().some(Boolean),false);
  assert.equal(a.session.reading,false);
});

test('playback respects mute, stops before child input and releases owned voices on disconnect', async t => {
  const live = new Map();
  const audio = createAudio({granted:true,consent:true,effects:true,limit:12,
    assets:['kick','snare','hat','clap','host'],
    adapter:{start(token,id){live.set(token,id);},stop(token){live.delete(token);}}});
  t.after(() => audio.dispose());
  const other = audio.play('host');
  const a = start(t,{}, {audio});
  a.keys('m','p');
  await a.wait('PLAYING');
  assert.ok([...live.values()].includes('hat'));
  assert.ok(![...live.values()].includes('kick'));
  a.keys('f2');
  await a.wait('Pattern bank');
  assert.deepEqual([...live.values()],['host']);
  a.keys('escape');
  await a.wait('STOPPED');
  a.keys('m','p');
  await a.wait('PLAYING');
  assert.ok([...live.values()].includes('kick'));
  a.wire.close();
  await assert.rejects(a.done,Disconnected);
  assert.deepEqual([...live.values()],['host']);
  assert.equal(other.active,true);
});

test('Stepdeck accepts keyboard-only CP437 byte sessions without audio', async t => {
  const wire = new MemoryTransport({caps:makeCaps('ansi'),cols:40,rows:16});
  const session = new TerminalSession(wire, {mouse:false});
  t.after(() => session.close());
  const done = runApp(session,stepdeck);
  wire.send(Buffer.from('\x1b[C\r+\x1b'));
  const result = await done;
  assert.equal(result.bank[0].tracks[0][1],true);
  assert.equal(result.bpm,105);
  assert.ok(Buffer.concat(wire.take()).includes('STEPDECK'));
});

test('sixteenth-note clock skips a stalled interval, wraps, follows tempo and cancels', () => {
  let time = 0, next, delay, tempo = 100;
  const steps = [];
  const clock = createClock(() => tempo, n => steps.push(n), {
    now:() => time,
    schedule(fn,ms) { next = fn; delay = ms; return 0; },
    cancel(id) { assert.equal(id,0); next = undefined; },
  });
  clock.start();
  clock.start();
  assert.equal(delay,150);
  time = 149; next();
  assert.equal(delay,1);
  time = 151; next();
  assert.equal(delay,149);
  time = 2420; next();
  assert.equal(delay,130);
  tempo = 120;
  time = 2550; next();
  assert.equal(delay,125);
  assert.deepEqual(steps,[0,1,0,1]);
  clock.stop();
  assert.equal(next,undefined);
  assert.equal(clock.playing,false);
});

test('direct pattern links select a slot without changing playback or other sessions',async t=>{
  const one=start(t,{}, {destination:'/stepdeck/pattern/3'});
  const two=start(t,{}, {destination:'/stepdeck/pattern/5'});
  await one.wait('Shuffle');
  await two.wait('Backbeat');
  one.keys('escape');
  two.keys('escape');
  assert.equal((await one.done).slot,2);
  assert.equal((await two.done).slot,0);
});
