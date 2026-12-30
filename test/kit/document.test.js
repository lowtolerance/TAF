import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement as h, createView } from '@lowtolerance/taf';
import { Screen, REVERSE, UNDERLINE } from '@lowtolerance/taf/term/screen';
import { createDocument } from '@lowtolerance/taf/ui/document';
import { renderPlain } from '@lowtolerance/taf/ui/semantics';
import { createReader, DocumentView } from '../../packages/kit/document.js';

function viewer(reader,w = 12,height = 3) {
  const view = createView(), screen = new Screen(w,height);
  function draw(props) {
    view.draw(screen,h(DocumentView,{id:'reader',reader,w,h:height,...props}));
    return screen.ch.join('');
  }
  draw();
  return {view,screen,draw,key:async name => { await view.dispatch({name}); return draw(); }};
}

test('a source bookmark survives reflow, JSON restart and CP437 substitutions', () => {
  const blocks = [{id:'a',text:'ab👩‍💻界e\u0301\nXYZ',style:{fg:9}},{id:'b',text:'ab'}];
  const reader = createReader(blocks);
  const {screen,draw,view} = viewer(reader,4,2);
  assert.deepEqual(screen.ch.slice(0,4),['a','b','👩‍💻','']);
  assert.equal(screen.get(3,0).fg,9);
  assert.deepEqual(reader.find('e\u0301'),{id:'a',offset:8});
  assert.equal(draw(),'界e\u0301 XYZ ');
  assert.equal(screen.get(0,0).at,REVERSE);
  assert.match(renderPlain(view.describe()),/Match 界e\u0301 XYZ/);
  const anchor = JSON.parse(JSON.stringify(reader.anchor));
  const restored = createReader(blocks,{anchor});
  const wide = viewer(restored,8,1);
  assert.equal(wide.draw({encoding:'cp437'}),'ab??é   ');
  assert.deepEqual(restored.anchor,anchor);
  assert.deepEqual(reader.find('ab'),{id:'a',offset:0});
  assert.deepEqual(reader.find('ab'),{id:'b',offset:0});
  assert.deepEqual(reader.find('ab'),{id:'a',offset:0});
  assert.equal(reader.find('no match'),undefined);
  assert.equal(reader.find('.*'),undefined);
});

test('word wrapping keeps grapheme clusters, source offsets, hard breaks and focus cues', async () => {
  const text = 'old test e\u0301界 👩‍💻!\r\nrest now';
  const reader = createReader([{id:'a',text}]);
  const {draw,view,screen} = viewer(reader,5,2);
  const props = {wrap:'word',focused:'reader'};
  assert.equal(draw(props),'old  test ');
  assert.equal(screen.get(0,0).at,UNDERLINE);
  assert.deepEqual(reader.find('e\u0301界'),{id:'a',offset:text.indexOf('e\u0301界')});
  assert.equal(draw(props),'e\u0301界  👩‍💻!  ');
  await view.dispatch({name:'up'});
  assert.equal(draw(props),'test e\u0301界  ');
  assert.equal(reader.anchor.offset,4);
  await view.dispatch({name:'end'});
  assert.equal(draw(props),'rest now  ');
  assert.equal(reader.anchor.offset,text.indexOf('rest'));
  reader.follow(false);
  assert.equal(draw({wrap:'word',encoding:'cp437'}),'rest now  ');
  const long = viewer(createReader('12345 67890123'),5,3);
  assert.equal(long.draw({wrap:'word'}),'1234567890123  ');
  assert.throws(() => draw({wrap:'unknown'}));
});

test('keyboard pages overlap, pause and resume following without losing the anchor', async () => {
  const reader = createReader('abcde\r\nfgh\nij\nk\nl');
  const {key,draw} = viewer(reader,3,3);
  assert.equal(draw(),'abcde fgh');
  assert.equal(await key('pagedown'),'fghij k  ');
  assert.equal(await key('pagedown'),'ij k  l  ');
  assert.equal(await key('pageup'),'de fghij ');
  assert.equal(await key('home'),'abcde fgh');
  assert.equal(await key('end'),'ij k  l  ');
  reader.append({id:'tail',text:'m'});
  assert.equal(draw(),'k  l  m  ');
  assert.equal(await key('up'),'ij k  l  ');
  assert.equal(reader.following,false);
  reader.append({id:'last',text:'n'});
  assert.equal(draw(),'ij k  l  ');
  reader.follow(true);
  assert.equal(draw(),'l  m  n  ');
  assert.equal(await key('up'),'k  l  m  ');
  assert.equal(await key('down'),'l  m  n  ');
});

test('wheel handles unfocused scroll, bubbles at edges and a click only takes focus', async () => {
  const reader = createReader('a\nb\nc'), view = createView({pointer:true}), screen = new Screen(10,4);
  let bubbled = 0;
  const draw = () => view.draw(screen,h('column',{onScroll:() => { bubbled++; return true; }},
    h('input',{id:'query'}),h(DocumentView,{reader,id:'result',w:10,h:2})));
  const send = (action,deltaRows = 0) => view.dispatchPointer({kind:'pointer',action,button:deltaRows ? null : 0,
    deltaRows,col:1,row:1,revision:view.revision,shift:false,alt:false,ctrl:false});
  draw();
  await send('wheel',1);
  draw();
  assert.equal(view.focused,'query');
  assert.equal(screen.get(0,1).ch,'b');
  assert.equal(bubbled,0);
  await send('wheel',1);
  assert.equal(bubbled,1);
  await send('press');
  await send('release');
  assert.equal(view.focused,'result');
  assert.equal(reader.anchor.id,'line-2');
  await view.dispatch({name:'up'});
  assert.equal(reader.anchor.id,'line-1');
  await view.dispatch({name:'up'});
  assert.equal(bubbled,2);
});

test('trusted frame art clips as cells and describes its alt text even mid-frame', async () => {
  const art = new Screen(5,3);
  art.put(0,0,'A界',{fg:10});
  art.put(0,1,'BC');
  art.put(0,2,'DE');
  const reader = createReader([{id:'image',frame:art,alt:'A green leaf'},{id:'text',text:'fg'}]);
  art.clear();
  const {key,draw,view,screen} = viewer(reader,2,2);
  assert.equal(draw(),'A BC');
  assert.equal(screen.get(0,0).fg,10);
  assert.equal(await key('down'),'BCDE');
  assert.match(renderPlain(view.describe()),/A green leaf/);
  assert.equal(await key('end'),'DEfg');
  assert.equal(await key('up'),'BCDE');
  assert.deepEqual(reader.find('leaf'),{id:'image',offset:0});
  assert.equal(draw(),'A BC');
});

test('empty sources, invalid dimensions, unsafe links, controls and limits', () => {
  const reader = createReader([]);
  const {draw,view} = viewer(reader,20,2);
  assert.equal(reader.anchor,undefined);
  assert.equal(reader.find('abc'),undefined);
  assert.equal(draw(),' '.repeat(40));
  assert.throws(() => reader.append({id:'url',text:'click',href:'javascript:alert(1)'}));
  assert.throws(() => reader.append({id:'broken',text:'x'.repeat(8193)}));
  assert.throws(() => reader.append({id:'missing-alt',frame:new Screen(2,1)}));
  assert.throws(() => reader.append({id:'ink',text:'hi',style:{fg:999}}));
  assert.throws(() => reader.restore({id:'missing',offset:0}));
  assert.throws(() => reader.find('x'.repeat(257)));
  assert.throws(() => draw({w:301}));
  reader.append({id:'log',text:'\x1b]8;;file:///a\x07\u202e<b>'});
  assert.throws(() => reader.append({id:'log',text:'again'}));
  assert.throws(() => reader.restore({id:'log',offset:100}));
  assert.match(draw(),/^\?\]8;;file:\/\/\/a\?\?<b>/);
  assert.doesNotMatch(renderPlain(view.describe()),/[\x1b\x07\u202e]/);
});

test('reverse scrolling matches the core document viewport at narrow wraps and hard breaks', async () => {
  const blocks = [{id:'one',text:'abc\r\n\n界👩‍💻e\u0301あ\r\n'},{id:'two',text:'\na\nbcd\n'}];
  for (const width of [1,2,5]) for (const encoding of ['cp437','utf8']) {
    const profile = {width:'grapheme',encoding};
    const {lines} = createDocument(blocks).viewport({width,height:120,profile});
    const reader = createReader(blocks), view = createView(), screen = new Screen(width,2);
    const draw = () => view.draw(screen,h(DocumentView,{id:'log',reader,w:width,h:2,encoding}));
    draw();
    await view.dispatch({name:'end'});
    for (const {id,offset} of lines.slice(0,-1).reverse()) {
      draw();
      assert.deepEqual(reader.anchor,{id,offset});
      await view.dispatch({name:'up'});
    }
  }
  const reader = createReader('界'.repeat(8192));
  const {key} = viewer(reader,1,3);
  assert.equal(await key('end'),'???');
  assert.equal(reader.anchor.offset,8189);
  await key('pageup');
  assert.equal(reader.anchor.offset,8187);
});

test('100k source lines render one bounded page and can jump to a late match', async () => {
  function* log() {
    for (let i = 0; i < 100_000; i++) yield {id:String(i),text:'event '+i};
  }
  const reader = createReader(log()), {draw,key,view} = viewer(reader,11,2);
  assert.equal(draw(),'event 0    event 1    ');
  assert.deepEqual(reader.find('99998'),{id:'99998',offset:6});
  assert.equal(draw(),'event 99998event 99999');
  assert.equal(view.describe().length,1);
  assert.equal(await key('up'),'event 99997event 99998');
  assert.equal(await key('end'),'event 99998event 99999');
  assert.throws(() => reader.append({id:'new',text:'outside'}),RangeError);
});
