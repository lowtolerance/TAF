import test from 'node:test';
import assert from 'node:assert/strict';
import { Screen } from '@lowtolerance/taf/term/screen';
import { makeCaps } from '@lowtolerance/taf/term/caps';
import { charWidth, truncate, pad } from '@lowtolerance/taf/term/width';

test('a saved frame survives repeated restores, edits and a resize', () => {
  const screen = new Screen(4, 1);
  screen.put(0, 0, '界ab', {fg:5, bg:1, at:4});
  const saved = screen.snapshot();
  screen.clear();
  screen.restore(saved);
  screen.clear();
  screen.restore(saved);
  assert.deepEqual(screen.ch, ['界', '', 'a', 'b']);
  assert.deepEqual(screen.get(1, 0), {ch:'', fg:5, bg:1, at:4});
  screen.resize(1, 1);
  screen.restore(saved);
  assert.deepEqual(screen.ch, [' ']);
});

test('writing over one or two wide glyphs never leaves a stray half', () => {
  const screen = new Screen(5, 1);
  screen.put(0, 0, '中文.');
  screen.set(1, 0, '界', 6, 3, 1);
  assert.deepEqual(screen.ch, [' ', '界', '', ' ', '.']);
  assert.deepEqual(screen.get(2, 0), {ch:'', fg:6, bg:3, at:1});
  screen.put(1, 0, 'A');
  assert.deepEqual(screen.ch, [' ', 'A', ' ', ' ', '.']);
  screen.set(4, 0, '');
  assert.equal(screen.get(4, 0).ch, ' ');
});

test('clipping and odd fills leave blanks where only half a glyph would fit', () => {
  const screen = new Screen(5, 2);
  screen.fill(0, 0, 5, 2, '.');
  assert.equal(screen.put(-1, 0, '界abc界'), 6);
  screen.fill(0, 1, 3, 1, '界');
  assert.deepEqual(screen.ch, [' ', 'a', 'b', 'c', ' ', '界', '', ' ', '.', '.']);
  screen.fill(-1, 1, 4, 1, '界');
  assert.deepEqual(screen.ch.slice(5), [' ', '界', '', '.', '.']);
  assert.equal(truncate('abc', 0), '');
  assert.equal(pad('界', 0), '');
});

for (const profile of ['modern','ansi']) {
  test(profile + ' re-renders both cells after editing the right half', () => {
    const screen = new Screen(4, 2);
    const caps = makeCaps(profile);
    const render = () => caps.decode(caps.encode(screen.render(caps)));
    screen.put(0, 0, '界.');
    assert.ok(render().includes(profile === 'ansi' ? '? .' : '界.'));
    screen.put(1, 0, '!');
    assert.deepEqual(screen.ch.slice(0, 4), [' ', '!', '.', ' ']);
    assert.match(render(), / !/);
    assert.equal(render(), '');
  });
}

test('a continuation cannot itself start another wide pair', () => {
  assert.equal(charWidth(''), 0);
  const screen = new Screen(4, 1), caps = makeCaps('modern');
  screen.put(0, 0, 'abc!');
  screen.render(caps);
  screen.set(0, 0, '漢');
  screen.set(1, 0, '');
  screen.set(2, 0, '');
  assert.deepEqual(screen.ch, ['漢', '', ' ', '!']);
  assert.match(screen.render(caps), /漢 /);
  assert.equal(screen.render(caps), '');
});

test('an old snapshot with orphans clears stale cells, including at the start of a row', () => {
  const screen = new Screen(3, 2), caps = makeCaps('modern');
  screen.fill(0, 0, 3, 2, 'X');
  const old = screen.snapshot();
  old.ch = ['漢', '', '', '', 'Y', 'Z'];
  screen.render(caps);
  screen.restore(old);
  const diff = screen.render(caps);
  assert.match(diff, /漢 /);
  assert.match(diff, / YZ/);
  assert.deepEqual(screen.pch, ['漢', '', ' ', ' ', 'Y', 'Z']);
  assert.equal(screen.render(caps), '');
});

test('whole-screen clears match cell writes and preserve the diff and cursor', () => {
  class Instrumented extends Screen {
    writes = 0;
    set(...args) { this.writes++; super.set(...args); }
  }
  const screen = new Screen(4,2), reference = new Instrumented(4,2);
  const caps = makeCaps('modern');
  for (const s of [screen,reference]) {
    s.put(0,0,'界ab');
    s.put(2,1,'語');
    s.showCursor(2,1);
    s.render(caps);
  }
  const buffers = [screen.ch,screen.fg,screen.bg,screen.at];
  for (const style of [{fg:9,bg:3,at:4},undefined]) {
    reference.writes = 0;
    screen.clear(style);
    reference.clear(style);
    assert.equal(reference.writes,8);
    assert.deepEqual(screen.snapshot(),reference.snapshot());
    assert.deepEqual(screen.cursor,reference.cursor);
    assert.equal(screen.render(caps),reference.render(caps));
    assert.equal(screen.render(caps),'');
    for (const [i,field] of ['ch','fg','bg','at'].entries()) assert.equal(screen[field],buffers[i]);
  }
});
