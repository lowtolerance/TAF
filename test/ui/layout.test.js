import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h, draw, Row, Column, Panel } from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';

const rows = s => Array.from({length:s.rows}, (_,i) => s.ch.slice(i*s.cols,(i+1)*s.cols).join(''));

test('fixed, intrinsic and weighted slots share the live content area', () => {
  const s = new Screen(20, 5);
  const tree = h(Panel, {kind:'single', fg:7},
    h(Column, null,
      h('text', null, 'Header'),
      h(Row, {gap:1, grow:1},
        h('status', {w:3}, 'ABCDEF'),
        h('status', {grow:1, w:1, bg:1}, '123456789'),
        h('status', {grow:2, bg:2}, 'abcdefghijk')),
      h('text', {align:'end'}, 'Footer')));
  draw(s, tree);
  assert.deepEqual(rows(s), [
    '┌──────────────────┐',
    '│Header            │',
    '│ABC 12345 abcdefgh│',
    '│            Footer│',
    '└──────────────────┘',
  ]);
  assert.equal(s.get(9,2).bg, 1);
  assert.equal(s.get(11,2).bg, 2);
  s.resize(11,6);
  draw(s, tree);
  assert.equal(rows(s)[2], '│ABC 12 ab│');
  assert.equal(rows(s)[4], '│   Footer│');
});

test('natural cell widths, nested padding and alignment preserve clipping and style', () => {
  const s = new Screen(16,7);
  s.fill(0,0,16,7,'.');
  draw(s, h(Column, {justify:'end', padding:1, fg:12},
    h(Row, {align:'center', h:3, gap:1, justify:'center'},
      '界', 'A', h('text',null,'X\nY\nZ'))), {x:1, y:0, w:14});
  assert.equal(rows(s)[3], '.........X......');
  assert.deepEqual(s.ch.slice(4*16+5,4*16+10), ['界','','A','.','Y']);
  assert.equal(s.get(9,5).fg,12);
  draw(s,h(Row, {}, h('text', {x:-1, w:3}, '12345'), h('text',null,'ABC')), {x:1, w:5, h:1});
  assert.equal(rows(s)[0],'.23.AB..........');
});

test('centered panels use intrinsic sizes, clamp to the parent and keep absolute children', () => {
  const s = new Screen(13,5);
  draw(s,h(Panel,{center:true, kind:'single'}, h(Column,null,h('text',null,'Hello'))));
  assert.deepEqual(rows(s).slice(1,4), ['   ┌─────┐   ','   │Hello│   ','   └─────┘   ']);
  s.resize(4,3);
  draw(s,h(Panel,{center:true, w:20, h:8, kind:'single'}, h('text',{x:1}, 'XY')));
  assert.deepEqual(rows(s), ['┌──┐','│ X│','└──┘']);
});

test('zero space, overflow, huge clipped controls and bad constraints', () => {
  const s = new Screen(3,2);
  draw(s,h(Column,null, h('text',{h:3},'a\nb\nc'), h('button',{grow:1},'x')));
  assert.deepEqual(rows(s),['a  ','b  ']);
  draw(s,h(Row,{w:1e9},h('progress',{grow:1,value:0.5})));
  assert.equal(rows(s)[0], '███');
  for (const props of [{gap:-1},{padding:0.5},{align:'left'},{justify:'stretch'}])
    assert.throws(() => draw(s,h(Row,props,'x')));
  assert.throws(() => draw(s,h(Column,null,h('text',{grow:-1}))),RangeError);
  assert.throws(() => draw(s,h(Column,null,h('text',{h:1.2}))),RangeError);
});

test('blank spans match the per-cell writer through wide pairs and clipped panels',()=>{
  for (const cols of [12,40,80,132,240]) for (const offset of [0,1,3]) {
    const render=slow=>{
      const screen=new Screen(cols,7);
      if (slow) screen.set=screen.set.bind(screen);
      for (let y=0;y<7;y++) screen.put(0,y,'界'.repeat(cols/2),{fg:2,bg:3,at:1});
      draw(screen,h(Panel,{kind:'single',bg:4,fg:6,title:'Draft'},
        h(Column,null,h('button',{},'Test'),h('text',{},'字'))),
        {x:offset,y:0,w:cols-2*offset,h:7});
      return screen.snapshot();
    };
    assert.deepEqual(render(false),render(true));
  }
});
