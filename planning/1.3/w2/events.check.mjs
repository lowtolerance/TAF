import test from 'node:test';
import assert from 'node:assert/strict';
import { TerminalSession, Disconnected } from '@lowtolerance/taf/session';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { parseKeys } from '@lowtolerance/taf/term/input';
import { createEventDecoder } from './events.js';

const layout = () => ({cols:80, rows:25, revision:7});
const opts = {pointer:'sgr', bracketedPaste:true};
const keys = text => parseKeys(text).map(key => ({kind:'key', key}));
const click = '\x1b[<0;1;25M';
const begin = '\x1b[200~', end = '\x1b[201~';
const paste = text => ({kind:'paste', text, revision:7});
const press = {kind:'pointer', action:'press', button:0, col:0, row:24,
  shift:false, ctrl:false, alt:false, deltaRows:0, revision:7};

function decode(chunks, options = opts) {
  const output = [];
  const decoder = createEventDecoder(e => output.push(e), layout, options);
  for (const chunk of chunks) decoder.write(chunk);
  decoder.reset();
  return output;
}

test('opt-in preserves legacy key order and split UTF-8, UTF-16, CRLF and SyncTERM', () => {
  const text = '🛶é\r\n\r\0\x1b[1;5C\x1bOP\x1b[15~\x1b[Z\x1b[V\x1b[U\x1b[K\x1b[@';
  for (const input of [text, Buffer.from(text)]) {
    for (let i = 0; i <= input.length; i++)
      assert.deepEqual(decode([input.slice(0,i),input.slice(i)]), keys(text));
  }
  assert.deepEqual(decode([Buffer.of(0x82),click], {...opts,encoding:'cp437'}), [...keys('é'),press]);
  assert.deepEqual(decode([click], {}), keys(click));
});

test('every split preserves discrete keys, clicks, literal paste and wheel ordering', () => {
  const literal = 'é👩🏽‍💻\r\n\x03' + click + '\x1b[20\x1b';
  const data = Buffer.from('a' + click + begin + literal + end + '\x1b[<65;80;1M' + 'b');
  const expected = [...keys('a'), press, paste(literal),
    {...press, action:'wheel',button:null,deltaRows:1,col:79,row:0}, ...keys('b')];
  for (let i = 0; i <= data.length; i++)
    assert.deepEqual(decode([data.subarray(0,i),data.subarray(i)]), expected);
  assert.deepEqual(decode(Array.from(data, b => Buffer.of(b))), expected);
  assert.deepEqual(decode(['x'.repeat(128),click,'\x1b[<30;1;25m','\x1b[<64;1;25M']),
    [...keys('x'.repeat(128)), press,
      {...press,action:'release',button:2,shift:true,alt:true,ctrl:true},
      {...press,action:'wheel',button:null,deltaRows:-1}]);
});

test('malformed, unsupported and out-of-grid reports never produce hits', () => {
  for (const body of ['0;0;1M','0;1;26M','0;81;1M','32;1;1M','65;1;1m','0;-1;2M',
    '0;1;2;3M','128;1;1M','9'.repeat(500)+';1;1M']) {
    assert.deepEqual(decode(['a\x1b[<'+body+'z']),keys('az'));
  }
  assert.deepEqual(decode([click,'a'],{bracketedPaste:true}), keys('a'));
  assert.deepEqual(decode([begin,'q\r',end,'a'],{pointer:'sgr'}),keys('a'));
});

test('paste is bounded by UTF-8 bytes and discarded through its closing marker', () => {
  const rejected = [];
  const options = {...opts,maxPasteBytes:4,onReject:r => rejected.push(r)};
  assert.deepEqual(decode([begin,'éé',end,begin,'ééx\r',click,end,'z'],options),[paste('éé'),...keys('z')]);
  assert.deepEqual(rejected,['paste']);
  assert.throws(() => decode([], {...opts,maxPasteBytes:65537}), RangeError);
  assert.throws(() => decode(['x'.repeat(65537)]), RangeError);
  assert.throws(() => decode([], {pointer:'x10'}), TypeError);
});

test('resize and modal revision changes invalidate a fragmented gesture or paste', () => {
  let revision = 1;
  const output = [];
  const d = createEventDecoder(e => output.push(e), () => ({...layout(), revision}),
    {...opts,onReject:r => output.push(r)});
  d.write('a\x1b[<0;');
  revision++;
  d.write('1;25M' + begin + 'no');
  revision++;
  d.write(end + 'b');
  assert.deepEqual(output,[...keys('a'),'stale','stale',...keys('b')]);
});

test('timeouts, reset and overflow leave no timers or replayed paste shortcuts', () => {
  const pending = new Map(), output = [];
  const clock = {
    setTimeout(cb, ms) { pending.set(cb, ms); return cb; },
    clearTimeout(cb) { pending.delete(cb); },
  };
  function expire(ms) {
    assert.deepEqual([...pending.values()], [ms]);
    const [cb] = pending.keys();
    pending.delete(cb);
    cb();
  }
  const d = createEventDecoder(e => output.push(e), layout,
    {...opts, clock, onReject:r => output.push(r)});
  d.write('\x1b');
  expire(50);
  d.write('\x1b[<0;');
  expire(50);
  d.write('1;25M\x1b[<0;');
  expire(50);
  d.write('k' + begin + 'q');
  expire(5000);
  d.write('q\r' + end + 'a' + begin + 'q');
  d.reset();
  d.write('b\x1b[');
  d.reset();
  assert.deepEqual(output,[...keys('\x1b'),'timeout','timeout',...keys('k'),'timeout',...keys('ab')]);
  assert.equal(pending.size,0);
});

// Test-only bridge. A private envelope exercises the existing queue without
// widening KeyInput or allowing an app to compete for a second input stream.
function sessionFixture(t, maxKeys = 256) {
  const wire = new MemoryTransport();
  let revision = 7;
  wire.on('resize', () => { revision++; });
  const frame = () => ({cols:wire.cols, rows:wire.rows, revision});
  const session = new TerminalSession(wire, {
    maxKeys,
    createDecoder(push, options) {
      return createEventDecoder(event => push({name:'event', event}), frame, {...options,...opts});
    },
  });
  t.after(() => session.close());
  async function read() {
    const {name,event} = await session.key();
    if (name === 'resize') return {kind:'resize'};
    if (event.kind !== 'key' && event.revision !== revision) return {kind:'stale'};
    return event;
  }
  return {wire, session, read};
}

test('one real session reader preserves a burst, resize order and rejects stale queued hits', async t => {
  const {wire, read} = sessionFixture(t);
  const first = read();
  await assert.rejects(read(), /already in use/);
  wire.send('a' + click + begin + 'q\r' + end);
  wire.resize(40,20);
  const burst = 'wxyz'.repeat(32);
  wire.send(burst);
  assert.deepEqual(await first, keys('a')[0]);
  assert.deepEqual(await read(), {kind:'stale'});
  assert.deepEqual(await read(), {kind:'stale'});
  assert.deepEqual(await read(), {kind:'resize'});
  for (const expected of keys(burst)) assert.deepEqual(await read(), expected);
});

test('raw and binary transfers reset framing and own their bytes exclusively', async t => {
  const {wire, session, read} = sessionFixture(t);
  for (const mode of ['raw','binary']) {
    wire.send(mode === 'raw' ? begin + 'private' : '\x1b[<0;');
    await session[mode](async io => {
      await assert.rejects(read(), /already in use/);
      const payload = [];
      io.onData(data => { payload.push(data); });
      wire.send(Buffer.from(click));
      assert.equal(Buffer.concat(payload).toString(), click);
    });
    wire.send('k' + click);
    assert.deepEqual(await read(), keys('k')[0]);
    assert.deepEqual(await read(), press);
  }
});

test('bounded session queue disconnects on overflow instead of dropping discrete events', async t => {
  const {wire, read} = sessionFixture(t, 2);
  wire.send('k' + click + begin + 'paste' + end);
  await assert.rejects(read(), Disconnected);
});
