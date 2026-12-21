import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h, normalize } from '@lowtolerance/taf';
import { jsx } from '@lowtolerance/taf/jsx-runtime';
import { draw } from '@lowtolerance/taf/ui/draw';
import { Screen } from '@lowtolerance/taf/term/screen';

test('a compiled tile and a plain JS tile agree on origin, contents and styles', () => {
  const classic = h('box', { w:6, h:3, kind:'single' }, h('text', null, 'Hi'));
  const automatic = jsx('box', { w:6, h:3, kind:'single', children:jsx('text',{children:'Hi'}) });
  assert.deepEqual(normalize(classic), normalize(automatic));
  const reference = new Screen(6,3);
  reference.box(0,0,6,3,{}, { kind:'single' });
  reference.put(1,1,'Hi');
  for (const tree of [classic, automatic]) {
    const screen = new Screen(6,3);
    draw(screen,tree);
    assert.equal(screen.ch.join(''), ['┌────┐','│Hi  │','└────┘'].join(''));
    assert.deepEqual(screen.snapshot(), reference.snapshot());
  }
});

test('a clipped surface copies blanks and styles, leaves surrounding cells and cursor alone', () => {
  const frame = new Screen(2,2);
  frame.put(0,0,'AB',{fg:0,bg:1});
  frame.put(0,1,' C',{fg:14,bg:3,at:1});
  const screen = new Screen(4,4);
  screen.fill(0,0,4,4,'!',{fg:8});
  screen.showCursor(3,1);
  const expected = new Screen(4,4);
  expected.fill(0,0,4,4,'!',{fg:8});
  expected.set(1,1,'A',0,1,0);
  expected.set(1,2,' ',14,3,1);
  draw(screen, h('surface',{frame:frame.snapshot()}), {x:1,y:1,w:1,h:2});
  assert.deepEqual(screen.snapshot(), expected.snapshot());
  assert.deepEqual(screen.cursor, { x:3, y:1, visible:true });
  assert.ok(screen.needsClear);
});
