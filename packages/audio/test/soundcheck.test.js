import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as turn} from 'node:timers/promises';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {createSession, defineBank} from '../src/index.js';
import soundcheck, {sounds} from '../examples/soundcheck/app.js';

function visit(t,{cells=false,plain=false,audio}={}) {
  const caps = makeCaps(cells ? 'web' : 'ansi');
  const wire = new MemoryTransport({caps,cells,cols:40,rows:14});
  const session = new TerminalSession(wire,{plain,mouse:cells,diagnostics:true});
  const done = runApp(session,soundcheck,{plain,audio});
  done.catch(()=>{});
  t.after(async()=>{
    session.close();
    await Promise.allSettled([done]);
  });
  let frame;
  async function read(expected) {
    let output = '';
    for (let i=0;i<128;i++) {
      await turn();
      const frames = wire.take();
      if (cells) {
        frame = frames.at(-1) ?? frame;
        output = frame?.ch.join('') ?? '';
      } else {
        const bytes = Buffer.concat(frames);
        assert.equal(bytes.includes(7),false,'silent sessions should never ring the bell');
        output += caps.decode(bytes);
        if (plain) assert.doesNotMatch(output,/\x1b|╔|CH[1-4]/);
      }
      const screen = session.screen.ch.join('');
      if (session.reading && !session.queue.length &&
          (plain || cells ? output : screen).includes(expected)) return {screen,output};
    }
    assert.fail('Missing '+expected+' in '+output);
  }
  function key(ch,expected) {
    wire.send(caps.encode(ch));
    return read(expected);
  }
  function click(label,expected) {
    const index = frame.ch.join('').indexOf('[ '+label+' ]');
    assert.ok(index>=0,'Missing button '+label);
    for (const action of ['press','release']) wire.send({
      kind:'pointer',action,button:0,deltaRows:0,shift:false,ctrl:false,alt:false,
      col:index%frame.cols+2,row:Math.floor(index/frame.cols),revision:frame.pointerRevision,
    });
    return read(expected);
  }
  async function exit() {
    wire.send(cells ? {name:'escape'} : caps.encode('q'));
    await done;
    assert.equal(session.reading,false);
    assert.equal(session.queue.length,0);
    assert.equal(session.diagnostics.overflows,0);
    session.close();
    assert.deepEqual(wire.eventNames(),[]);
  }
  return {wire,read,key,click,exit};
}

for (const plain of [false,true]) test('40x14 CP437 Soundcheck works without an audio grant in '+(plain?'plain':'ANSI')+' mode',async t=>{
  const {wire,read,key,exit} = visit(t,{plain});
  assert.equal(wire.caps.encoding,'cp437');
  const first = await read('stopped / Silent / 100% / Test 0');
  assert.match(first.screen,/MOD \/ 4 channels.*Order 00  Pattern 00  Row 00/);
  assert.match(first.screen,/T Test   \+\/- Music   Esc Exit/);
  if (plain) assert.match(first.output,/> button Play.*\r\nbutton Stop disabled.*\r\nbutton Lower music volume/);
  else assert.match(first.output,/╔/);
  await key('\r','playing / Silent');
  const pause = await key('P','paused / Silent');
  assert.match(pause.screen,/\[ Resume \]/);
  await key('p','playing / Silent');
  await key('t','100% / Test 1');
  await key('T','100% / Test 2');
  await key('-','90% / Test 2');
  await key('m','playing / Muted / 90%');
  await key('+','playing / Muted / 100%');
  await key('M','playing / Silent / 100%');
  const stop = await key('s','stopped / Silent / 100% / Test 2');
  assert.match(stop.screen,/Pattern 00  Row 00.*\[ Play \]/);
  if (plain) {
    const repeat = await key('\x0c','stopped / Silent / 100% / Test 2');
    assert.match(repeat.output,/text Order 00  Pattern 00  Row 00/);
  }
  wire.resize(39,14);
  await read('Resize to 40x14 or Esc');
  wire.resize(40,14);
  await read('stopped / Silent / 100% / Test 2');
  await exit();
});

test('pointer transport follows the MOD clock through late consent, pause, mute and exit',async t=>{
  const live = new Map(), log = [];
  let now = 0;
  const engine = createSession({bank:defineBank(sounds),now:()=>now,sink:{
    start(id,asset,options) { live.set(id,asset); log.push(['start',asset,options]); },
    pause(id) { log.push(['pause',live.get(id)]); },
    resume(id) { log.push(['resume',live.get(id)]); },
    level(id,volume) { log.push(['level',live.get(id),volume]); },
    stop(id) { live.delete(id); },
    ended(id) { live.delete(id); },
  }});
  t.after(()=>engine.service.dispose());
  const {read,click,exit} = visit(t,{cells:true,audio:engine.service});
  await read('stopped / Silent / 100%');
  await click('Play','playing / Silent');
  assert.deepEqual(log,[]);
  now = 1;
  engine.grant(true);
  const paused = await click('Pause','paused / Sound on');
  assert.match(paused.output,/Order 00  Pattern 00  Row 08/);
  assert.deepEqual(log,[['start','probe',{channel:'music',level:1,at:1}],['pause','probe']]);
  now = 3;
  const resumed = await click('Resume','playing / Sound on');
  assert.match(resumed.output,/Row 08/);
  assert.deepEqual(log.at(-1),['resume','probe']);
  await click('-','Sound on / 90%');
  assert.deepEqual(log.at(-1),['level','probe',.9]);
  await click('+','Sound on / 100%');
  await click('Mute','playing / Muted');
  assert.equal(live.size,0);
  await click('Unmute','playing / Sound on');
  assert.deepEqual([...live.values()],['probe']);
  await click('Stop','stopped / Sound on');
  assert.equal(live.size,0);
  await click('Play','playing / Sound on');
  await click('Test','Test 1');
  assert.deepEqual(log.at(-1).slice(0,2),['start','test']);
  await exit();
  assert.equal(live.size,0);
  const before = log.length;
  engine.grant(false);
  engine.grant(true);
  assert.equal(log.length,before,'no old cue may restart after the view exits');
});
