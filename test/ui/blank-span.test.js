import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement as h, draw} from '@lowtolerance/taf';
import {Screen} from '@lowtolerance/taf/term/screen';

test('editor blank spans match bounded cell writes across wide glyphs', () => {
  for (const width of [15, 16, 40]) {
    for (const offset of [-1, 5, width-1]) {
      const fast = new Screen(48, 4);
      const reference = new Screen(48, 4);
      reference.set = (...args) => Screen.prototype.set.call(reference, ...args);
      for (const screen of [fast, reference]) {
        screen.fill(0, 0, 48, 4, '.', {fg:3, bg:4, at:1});
        screen.set(3+offset, 2, '\u754c', 1, 2, 0);
        draw(screen, h('editor', {id:'e', defaultValue:'abc', grow:1}),
          {x:3, y:1, w:width, h:2});
      }
      assert.equal(fast.ch[48+3], 'a');
      for (const key of ['ch','fg','bg','at']) assert.deepEqual(fast[key], reference[key]);
    }
  }
});
