import test from 'node:test';
import assert from 'node:assert/strict';
import { Screen } from '@lowtolerance/taf/term/screen';
import { charWidth, strWidth } from '@lowtolerance/taf/term/width';
import { drawMci, stripMci, mciWidth } from '@lowtolerance/taf/term/mci';
import { makeCaps } from '@lowtolerance/taf/term/caps';

const controls = String.fromCharCode(...Array.from({length:33}, (_, i) => 0x7f + i));
const colors = {mode:'colors', ansi:false};

test('C0, DEL and C1 consume no columns, printable neighbors still do', () => {
  for (const ch of '\x00\x1b\x1f' + controls) assert.equal(charWidth(ch), 0);
  for (const ch of ' ~\u00a0¡') assert.equal(charWidth(ch), 1);
  assert.equal(strWidth('A' + controls + '界'), 3);
  assert.equal(mciWidth('|14A' + controls + 'B', colors), 2);
  assert.equal(stripMci('|14A' + controls + 'B', colors), 'AB');
});

for (const [name, write] of [
  ['Screen.put', (s, text) => s.put(1, 0, text)],
  ['drawMci', (s, text) => drawMci(s, 1, 0, '|14' + text, colors)],
]) {
  test(name + ' skips DEL and C1 before storing cells or encoding terminal output', () => {
    for (const profile of ['modern', 'ansi']) {
      const caps = makeCaps(profile);
      const actual = new Screen(40, 2), expected = new Screen(40, 2);
      assert.equal(write(actual, 'A' + controls + 'B'), 3);
      write(expected, 'AB');
      assert.deepEqual(actual.snapshot(), expected.snapshot());
      assert.deepEqual(caps.encode(actual.render(caps)), caps.encode(expected.render(caps)));
    }
  });

  test(name + ' preserves printable CP437 glyphs decoded from bytes 80–9F', () => {
    const caps = makeCaps('ansi');
    const bytes = Buffer.from(Array.from({length:32}, (_, i) => 0x80 + i));
    const s = new Screen(40, 2);
    assert.equal(write(s, caps.decode(bytes)), 33);
    assert.deepEqual(caps.encode(s.ch.slice(1,33).join('')), bytes);
  });
}
