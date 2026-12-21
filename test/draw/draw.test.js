import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h, Fragment } from '@lowtolerance/taf';
import { draw } from '@lowtolerance/taf/ui/draw';
import { Screen, rgb } from '@lowtolerance/taf/term/screen';
import { makeCaps } from '@lowtolerance/taf/term/caps';

const row = (s, y) => s.ch.slice(y*s.cols, (y+1)*s.cols).join('');

test('nested local bounds clip children on all sides without moving them', () => {
  const screen = new Screen(11, 7);
  screen.fill(0, 0, 11, 7, '.');
  draw(screen, h('box', { kind:'single', x:-2, w:10, h:5 },
    h('box', { kind:'double', w:8, h:3 },
      h('text', { x:-1, y:-1 }, 'abcdefghi\n123456789\nabcdefghi'))),
    { x:2, y:1, w:7, h:5 });
  assert.deepEqual(Array.from({length:7}, (_,y) => row(screen,y)), [
    '...........',
    '..───────..',
    '..══════╗..',
    '..234567║..',
    '..══════╝..',
    '..───────..',
    '...........',
  ]);
});

test('overlays preserve the parent and match direct border and title drawing', () => {
  for (const kind of ['single', 'double', 'round', 'heavy', 'block']) {
    const a = new Screen(18, 6), b = new Screen(18, 6);
    for (const screen of [a, b]) screen.fill(0,0,18,6,'·',{bg:1});
    const style = { fg:rgb(48,121,222), bg:2, at:8 };
    const options = { kind, title:'hello', titleStyle:{fg:0,bg:3,at:0}, fillInside:false };
    draw(a, h('box', {x:1, y:1, w:14, h:4, ...style, ...options},
      h('text', {align:'center'}, 'two'),
      h('text', {y:1, align:'end', fg:0, bg:0, at:0}, '0')));
    b.box(1,1,14,4,style,options);
    b.center(2,'two',style,2,12);
    b.put(13,3,'0',{fg:0,bg:0,at:0});
    assert.deepEqual(a.snapshot(),b.snapshot());
  }
});

test('long titles never overwrite the right corner, a custom default kind is respected', () => {
  const s = new Screen(9,3);
  s.boxKindOf = () => 'single';
  draw(s,h('box',{w:7, title:'abcdefgh'}));
  assert.equal(row(s,0),'┌─ abc┐  ');
  draw(s,h('box',{w:6, title:'A界'}));
  assert.equal(row(s,0),'┌─ A ┐┐  ');
});

test('only an owned region is erased on redraw and explicit empty bounds are a no-op', () => {
  const s = new Screen(10,4);
  s.fill(0,0,10,4,'!');
  const label = value => h('box', {kind:'single', bg:1}, h('text',null,value));
  const bounds = {x:1,y:1,w:8,h:3};
  draw(s,label('longer'),bounds);
  draw(s,label('hi'),bounds);
  draw(s,label('lost'),{w:0});
  assert.equal(row(s,0),'!!!!!!!!!!');
  assert.equal(row(s,2),'!│hi    │!');
  assert.equal(s.get(4,2).bg,1);
});

test('literal text, fragments, zeros, newlines and sibling paint order', () => {
  const s = new Screen(16,3);
  draw(s, [
    h('text',null, h(Fragment,null,'|04',false,0,null,['|PA']), '\r\n', '\x1b[2J\x07\x7f\x9b'),
    h('text',{x:1,y:0}, 'X'),
    h('text',{x:2,w:6,y:2,align:'end'},'A\u0301界'),
  ]);
  assert.equal(row(s,0).trim(),'|X40|PA');
  assert.equal(row(s,1).trim(),'?[2J???');
  assert.deepEqual(s.ch.slice(2*16+5,2*16+8),['A','界','']);
  draw(s, ['a', 0, h(Fragment,null,'b')]);
  assert.equal(row(s,0).slice(0,3),'a0b');
});

test('a clipped wide glyph becomes a blank within the clip and never leaves a half', () => {
  const s = new Screen(8,2);
  s.fill(0,0,8,2,'!');
  draw(s, h('text', {x:-1, w:6}, '界ab界'), {x:1,y:0,w:4,h:1});
  assert.equal(row(s,0),'! ab !!!');
  draw(s, h('text', {w:4, align:'center', y:1}, '界界界'));
  assert.deepEqual(s.ch.slice(8),[' ','界','',' ','!','!','!','!']);
  draw(s, 'x', {x:2,y:1,w:1,h:1});
  assert.deepEqual(s.ch.slice(8,12),[' ','界','',' ']);
  draw(s, h('text',{x:2,y:1},'x'));
  assert.equal(row(s,1),'  x !!!!');
  draw(s, [h('text', {y:1},'界界'), h('text',{x:1,y:1},'界')]);
  assert.deepEqual(s.ch.slice(8,12),[' ','界','',' ']);
});

test('surface reads only visible columns and rows, copies all attributes and holds no reference', () => {
  const s = new Screen(8,4);
  const source = new Screen(4,3);
  source.put(0,1,'abcd',{fg:0,bg:0,at:1});
  source.put(0,2,' ef ',{fg:rgb(4,5,6),bg:12,at:32});
  const frame = source.snapshot();
  draw(s,h('box',{kind:'double',fg:4},
    h('surface',{x:-1,y:-1,w:3,frame})));
  assert.equal(row(s,1),'║bc    ║');
  assert.equal(row(s,2),'║ef    ║');
  frame.ch[5] = '!';
  frame.at[5] = 0;
  assert.deepEqual(s.get(1,1),source.get(1,1));
  assert.deepEqual(s.get(2,2),source.get(2,2));
});

test('rejects malformed frame shapes, styles and non-cell glyphs', () => {
  const s = new Screen(2,2);
  const frame = new Screen(1,1).snapshot();
  const copy = patch => draw(s,h('surface',{frame:{...frame,...patch}}));
  for (const patch of [{rows:0}, {cols:0.5}, {cols:2}, {fg:[]}, {at:[0,0]}, {ch:'A'}, {bg:null}])
    assert.throws(() => copy(patch), /frame/);
  for (const g of ['', 'ab', '界', '\x1b', '\x7f', '\x80', '\u0300', '\ud800', 'x\n', 42])
    assert.throws(() => copy({ch:[g]}), /glyph/);
  for (const patch of [{fg:[256]}, {bg:[null]}, {fg:[-2]}, {at:[-1]}, {at:[NaN]}])
    assert.throws(() => copy(patch), /style/);
  assert.throws(() => draw(s,h('surface',{frame},'x')), /children/);
  assert.throws(() => draw(s,h('text',null,h('box',{}))), /only text/);
});

test('invalid geometry and styles fail early, giant boxes only touch visible cells', () => {
  const s = new Screen(1,1);
  for (const props of [{w:-1}, {h:1.5}, {x:NaN}, {y:Infinity}, {x:Number.MAX_SAFE_INTEGER,w:1}]) {
    assert.throws(() => draw(s,h('box',props)),RangeError);
    assert.throws(() => draw(s,'hello',props),RangeError);
  }
  assert.throws(() => draw(s,h('box',{kind:'toString'})), /kind/);
  assert.throws(() => draw(s,h('text',{align:'left'},'x')), /alignment/);
  assert.throws(() => draw(s,h('text',{fg:()=>1},'x')), /style/);
  draw(s,h('box',{x:-1e9,y:-1e9,w:2e9,h:2e9,bg:3}));
  assert.deepEqual(s.get(0,0),{ch:' ',fg:-1,bg:3,at:0});
  draw(s,h('box',{kind:'double'}));
  assert.equal(s.get(0,0).ch,'╝');
});

test('draw respects live resize, never renders or changes the cursor, and reuses diff state', () => {
  const s = new Screen(1,1);
  const tree = h('text',{align:'end',fg:4},'hi');
  draw(s,tree);
  assert.equal(s.get(0,0).ch,'i');
  s.resize(300,120);
  const caps = makeCaps('modern');
  s.showCursor(3,2);
  s.render(caps);
  draw(s,tree);
  assert.equal(row(s,0).slice(-2),'hi');
  assert.deepEqual(s.cursor,{x:3,y:2,visible:true});
  assert.match(s.render(caps), /hi/);
  draw(s,tree);
  assert.equal(s.render(caps),'');
});

test('an overlapping surface requires a snapshot to avoid copying over the source', () => {
  const s = new Screen(4,1);
  s.put(0,0,'ABCD');
  assert.throws(() => draw(s,h('surface',{frame:s,x:1})), /snapshot/);
  draw(s,h('surface',{frame:s.snapshot(),x:1}));
  assert.equal(row(s,0),'AABC');
});
