import test from 'node:test';
import assert from 'node:assert/strict';
import { createKeyDecoder } from '@lowtolerance/taf/term/decoder';
import { parseKeys } from '@lowtolerance/taf/term/input';

test('terminal F11 and F12 match browser events even when split across packets', () => {
  const keys = [];
  const decoder = createKeyDecoder(key => keys.push(key));
  for (const ch of '\x1b[23~\x1b[24~') decoder.write(ch);
  assert.deepEqual(keys, [{name:'f11'}, {name:'f12'}]);
});

test('splitting UTF-8, UTF-16, Enter and function keys anywhere preserves events', () => {
  const text = '🛶é\r\n\r\0\x1b[1;5C\x1bOP\x1b[15~\x1b[Z';
  const expected = parseKeys(text);
  for (const input of [text, Buffer.from(text)]) {
    for (let split = 0; split <= input.length; split++) {
      const keys = [];
      const decoder = createKeyDecoder(key => keys.push(key));
      decoder.write(input.slice(0, split));
      decoder.write(input.slice(split));
      assert.deepEqual(keys, expected);
    }
  }
});

test('a partial escape has a fixed deadline, reset cancels it and oversized sequences recover', () => {
  const keys = [], timers = new Set();
  const decoder = createKeyDecoder(key => keys.push(key), {clock:{
    setTimeout(fn, ms) { assert.equal(ms, 50); timers.add(fn); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
  }});
  decoder.write('\x1b');
  assert.equal(keys.length, 0);
  [...timers][0]();
  assert.deepEqual(keys.pop(), {name:'escape'});
  decoder.write('\x1b[');
  const [deadline] = timers;
  decoder.write('11');
  assert.deepEqual([...timers], [deadline]);
  decoder.reset();
  assert.equal(timers.size, 0);
  decoder.write('\x1b[' + '9'.repeat(500) + '~z');
  assert.deepEqual(keys.map(k => k.name), ['unknown', 'char']);
  assert.equal(keys[0].seq.length, 32);
  assert.equal(keys[1].ch, 'z');
  assert.equal(timers.size, 0);
});

test('SyncTERM ANSI navigation aliases work in complete and fragmented input', () => {
  // Synchronet src/conio/cterm.c, ANSI mapping for PPAGE, NPAGE, END and IC.
  const sequence = '\x1b[V\x1b[U\x1b[K\x1b[@';
  const expected = ['pageup','pagedown','end','insert'].map(name => ({name}));
  assert.deepEqual(parseKeys(sequence), expected);
  assert.deepEqual(parseKeys('\x1b[5~\x1b[6~\x1b[F\x1b[2~'), expected);
  for (const encoding of ['cp437','utf8']) {
    const keys = [];
    const decoder = createKeyDecoder(key => keys.push(key), {encoding});
    for (const byte of Buffer.from(sequence)) decoder.write(Buffer.of(byte));
    assert.deepEqual(keys, expected);
  }
  for (const seq of ['\x1bOV','\x1bOU','\x1b[2K','\x1b[1;2@'])
    assert.deepEqual(parseKeys(seq), [{name:'unknown',seq}]);
});
