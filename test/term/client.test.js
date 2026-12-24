import test from 'node:test';
import assert from 'node:assert/strict';
import xterm from '@xterm/headless';
import { TerminalSession } from '@lowtolerance/taf/session';
import { capsForTerm, makeCaps } from '@lowtolerance/taf/term/caps';
import { clientCaps, detectClient } from '@lowtolerance/taf/term/client';
import { createKeyDecoder } from '@lowtolerance/taf/term/decoder';
import { createEventDecoder } from '@lowtolerance/taf/term/events';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';

const pick = ({encoding,color,blocks,sixel,mouse,client}) => ({encoding,color,blocks,sixel,mouse,client});

// Answer each round the way a terminal would, optionally one byte at a time.
function fake(caps, answer, {split = false} = {}) {
  const t = new MemoryTransport({caps}), sent = [];
  const write = t.write;
  t.write = bytes => {
    const ok = write.call(t,bytes);
    sent.push(Buffer.from(bytes).toString('latin1'));
    t.take();
    const text = answer(sent.at(-1),sent.length);
    if (text) setImmediate(() => {
      const out = Buffer.from(text,'latin1');
      if (split) for (const b of out) t.send(Buffer.of(b)); else t.send(out);
    });
    return ok;
  };
  return {t, sent};
}

const syncterm = (query,round) => round === 1
  ? '\x1b[=67;84;101;114;109;1;332c\x1b[2;3R' : '\x1b[<0;1;2;3;4;5;6;7c\x1b[2;1R';

test('SyncTERM keeps CP437 and gains the color, Sixel and mouse support it reports', async () => {
  for (const split of [false,true]) {
    const {t, sent} = fake(capsForTerm('syncterm'),syncterm,{split});
    const caps = await detectClient(t);
    assert.deepEqual(pick(caps),{encoding:'cp437',color:'truecolor',blocks:'half',sixel:true,mouse:'sgr',
      client:{name:'SyncTERM',version:'1.332'}});
    assert.equal(caps.boldBright,true);
    assert.equal(t.caps,caps);
    assert.deepEqual([...caps.encode('é')],[130]);
    assert.ok(!sent.join('').includes('\x1bP'), 'a classic client could print a DCS query');
  }
});

test('a text-mode SyncTERM is not credited with graphics or color', async () => {
  const {t} = fake(capsForTerm('syncterm'),(q,n) => n === 1 ? syncterm(q,n) : '\x1b[<0;7c\x1b[2;1R');
  const caps = await detectClient(t);
  assert.equal(caps.color,16);
  assert.equal(caps.sixel,false);
});

test('a modern terminal reports its name, color, Sixel and mouse support', async () => {
  const {t} = fake(capsForTerm('xterm'),(q,n) => n === 1 ? '\x1b[?62;4;22c\x1b[2;2R'
    : '\x1bP>|foot(1.21.0)\x1b\\\x1b[?1006;2$y\x1bP1$r0;38:2::1:2:3m\x1b\\\x1b[2;1R');
  assert.deepEqual(pick(await detectClient(t)),{encoding:'utf8',color:'truecolor',blocks:'quadrant',sixel:true,
    mouse:'sgr',client:{name:'foot',version:'1.21.0'}});
});

test('measured encoding corrects a wrong name in both directions', async () => {
  const wide = fake(capsForTerm(''),() => '\x1b[2;2R');
  const utf8 = await detectClient(wide.t);
  assert.deepEqual([utf8.encoding,utf8.boldBright,utf8.avoidLastCell,utf8.color],['utf8',false,false,16]);
  assert.equal(wide.sent.length,1,'an unidentified terminal gets one round');
  const {t} = fake(capsForTerm('xterm-256color'),() => '\x1b[?6c\x1b[2;3R');
  const cp437 = await detectClient(t);
  assert.deepEqual([cp437.encoding,cp437.blocks,cp437.color],['cp437','half',256]);
});

test('silence, dumb terminals and unsupported modes fall back to the name', async () => {
  const quiet = fake(capsForTerm('ansi'),() => '');
  const caps = await detectClient(quiet.t,{timeoutMs:5});
  assert.deepEqual([caps.encoding,caps.color,caps.sixel,caps.mouse],['cp437',16,false,undefined]);
  assert.equal(quiet.sent.length,1);
  const dumb = fake(capsForTerm('dumb'),() => '');
  await detectClient(dumb.t);
  assert.equal(dumb.sent.length,0);
  const {t} = fake(capsForTerm('xterm'),(q,n) => n === 1 ? '\x1b[?6c\x1b[2;2R' : '\x1b[?1006;0$y\x1b[2;1R');
  assert.equal((await detectClient(t)).mouse,undefined);
});

test('choices win, survive JSON and are validated', async () => {
  const choices = JSON.parse(JSON.stringify({color:16,sixel:false,mouse:'none'}));
  const {t} = fake(capsForTerm('syncterm'),syncterm);
  const caps = await detectClient(t,{choices});
  assert.deepEqual([caps.color,caps.sixel,caps.mouse],[16,false,'none']);
  assert.equal(clientCaps(makeCaps('web'),{blocks:'sextant'}).blocks,'sextant');
  assert.equal(clientCaps(makeCaps('web'),{blocks:'sextant',encoding:'cp437'}).blocks,'half');
  for (const bad of [{color:8},{term:'x'},{sixel:1}]) assert.throws(() => clientCaps(makeCaps('web'),bad),RangeError);
  await assert.rejects(detectClient(new MemoryTransport({cells:true})),TypeError);
  await assert.rejects(detectClient(new MemoryTransport(),{timeoutMs:0}),RangeError);
});

test('typing during detection and late replies reach the session correctly', async () => {
  const {t} = fake(capsForTerm('xterm'),() => 'h\x1b[A\x1b[1;2R\x1b[2;2Ré'.replace('é','\xc3\xa9'));
  await detectClient(t);
  t.send(Buffer.from('\x1b[?62;4cz')); // late, while the host is still busy
  const session = new TerminalSession(t);
  const keys = [];
  for (let i = 0; i < 5; i++) keys.push(await session.key(100));
  assert.deepEqual(keys.map(k => k?.ch ?? k?.name),['h','up','f3','é','z']);
  t.send(Buffer.from('q'));
  assert.equal((await session.key(100)).ch,'q');
  session.close();
  for (const event of ['data','drain','close','newListener']) assert.equal(t.listenerCount(event),0,event);
});

test('hanging up, flooding and a full writer all settle', async () => {
  const gone = new MemoryTransport({caps:capsForTerm('ansi')});
  const pending = detectClient(gone);
  gone.close();
  await pending;
  assert.throws(() => new TerminalSession(gone));
  const flood = new MemoryTransport({caps:capsForTerm('ansi')});
  const flooded = detectClient(flood);
  flood.send(Buffer.alloc(5000,65));
  await flooded;
  assert.equal(flood.closed,true);
  const slow = new MemoryTransport({caps:capsForTerm('ansi'),capacity:1});
  const waiting = detectClient(slow,{timeoutMs:5});
  setTimeout(() => slow.take(),20);
  await waiting;
  const session = new TerminalSession(slow);
  session.screen.put(0,0,'ok');
  session.flush();
  assert.equal(session.closed,false);
  session.close();
});

test('a real xterm.js terminal is identified and left with a clean screen', async t => {
  const term = new xterm.Terminal({cols:80,rows:25,allowProposedApi:true});
  t.after(() => term.dispose());
  const link = new MemoryTransport({caps:capsForTerm('xterm')});
  const write = link.write;
  link.write = bytes => { const ok = write.call(link,bytes); link.take(); term.write(bytes); return ok; };
  term.onData(text => link.send(text));
  const caps = await detectClient(link);
  assert.equal(caps.encoding,'utf8');
  assert.equal(caps.sixel,false);
  await new Promise(done => term.write('',done));
  for (let y = 0; y < term.rows; y++) assert.equal(term.buffer.active.getLine(y).translateToString(true),'');
});

test('an unrequested reply is one unknown event, never typed text', () => {
  for (const reply of ['\x1b[?62;4c','\x1b[=67;84;101c','\x1b[<0;4;7c','\x1b[?1006;2$y','\x1b[2;3R']) {
    const plain = [], mouse = [];
    createKeyDecoder(k => plain.push(k)).write(reply + 'a');
    const events = createEventDecoder(e => mouse.push(e.key),() => ({cols:80,rows:25,revision:1}),{pointer:'sgr'});
    events.write(reply + 'a');
    assert.deepEqual(plain.map(k => k.ch ?? k.name),['unknown','a'],JSON.stringify(reply));
    assert.equal(mouse.at(-1).ch,'a');
    assert.ok(mouse.length <= 2,JSON.stringify(reply));
  }
});
