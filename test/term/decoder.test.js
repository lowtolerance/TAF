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
