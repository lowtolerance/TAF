import assert from 'node:assert/strict';
import test from 'node:test';
import { Screen } from '@lowtolerance/taf/term/screen';
import { Canvas, Painter, VGA } from '@lowtolerance/taf/term/painter';

test('Canvas edits repair either half of a wide glyph before copying', () => {
  const art = new Canvas(5, 1);
  const pen = new Painter(art);
  pen.write('中文.');
  pen.moveTo(1, 0);
  pen.write('XY');
  assert.deepEqual(art.ch, [' ', 'X', 'Y', ' ', '.']);
  const screen = new Screen(5, 1);
  art.blit(screen, 0, 0, 0, 5, 1);
  assert.deepEqual(screen.ch, art.ch);
});

test('clipped source glyphs become blanks and the destination outside the copy is preserved', () => {
  const art = new Canvas(3, 1);
  new Painter(art, {base:{fg:6}}).write('界!');
  const screen = new Screen(5, 3);
  screen.fill(0, 0, 5, 3, '.');
  art.blit(screen, 0, 1, 0, 1, 1);
  art.blit(screen, 0, -1, 1, 3, 1);
  art.blit(screen, 0, 1, 2, 3, 1);
  assert.deepEqual(screen.ch.slice(0, 5), ['.', ' ', '.', '.', '.']);
  assert.equal(screen.get(1, 0).fg, 6);
  assert.deepEqual(screen.ch.slice(5, 10), [' ', '!', '.', '.', '.']);
  assert.deepEqual(screen.ch.slice(10), ['.', '界', '', '!', '.']);
  screen.put(0, 0, '中文.');
  art.blit(screen, 0, 1, 0, 2, 1);
  assert.deepEqual(screen.ch.slice(0, 5), ['中', '', '文', '', '.']);
});

test('copying past either end of a canvas pads with blank rows', () => {
  const art = new Canvas(1, 1), screen = new Screen(1, 3);
  new Painter(art).write('A');
  art.blit(screen, -1, 0, 0, 1, 3);
  assert.deepEqual(screen.ch, [' ', 'A', ' ']);
  assert.deepEqual(screen.get(0, 0), {ch:' ', fg:VGA[7], bg:VGA[0], at:0});
});

test('a glyph wider than the entire painter region cannot wrap into its neighbor', () => {
  const screen = new Screen(4, 2);
  screen.fill(0, 0, 4, 2, '.');
  const pen = new Painter(screen, {x0:1, width:1, height:2});
  pen.write('界AB');
  assert.equal(screen.ch.join(''), '.A...B..');
});
