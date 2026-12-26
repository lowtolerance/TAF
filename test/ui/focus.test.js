import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement as h, createView, FocusScope} from '@lowtolerance/taf';
import {Screen} from '@lowtolerance/taf/term/screen';
import {renderPlain} from '@lowtolerance/taf/ui/semantics';

const button = (id, props) => h('button', {id,...props}, id);
const key = (view, name, modifiers) => view.dispatch({name,...modifiers});
const pointer = (view, action, col, row) => view.dispatchPointer({
  kind:'pointer', action, col, row, revision:view.revision, alt:false, shift:false, ctrl:false,
  button:action === 'wheel' ? null : 0, deltaRows:action === 'wheel' ? 1 : 0,
});

test('autoFocus selects the first eligible stop once and respects an explicit initialFocus', async () => {
  const screen = new Screen(30,8), events = [];
  const tree = h('column',null,
    button('home'), button('disabled',{autoFocus:true,disabled:true}),
    button('clipped',{autoFocus:true,h:0}), h('list',{items:[],autoFocus:true}),
    h('input',{id:'write',autoFocus:true,onFocus:() => events.push('focus'),onBlur:() => events.push('blur')}),
    button('next',{autoFocus:true}));
  const view = createView();
  view.draw(screen,tree);
  assert.equal(view.focused,'write');
  await key(view,'tab');
  view.draw(screen,tree);
  assert.equal(view.focused,'next');
  assert.deepEqual(events,['focus','blur']);
  const explicit = createView({initialFocus:'home'});
  explicit.draw(screen,tree);
  assert.equal(explicit.focused,'home');
  assert.equal(view.focused,'next');
});

test('a row scope wraps arrows and remembers focus per view without changing Tab order', async () => {
  const screen = new Screen(50,5);
  const tree = h('column',null,button('inbox'),
    h(FocusScope,{id:'tools',as:'row',arrows:'horizontal'},
      button('new'),button('skip',{disabled:true}),button('open',{autoFocus:true})),
    button('out'));
  const view = createView({initialFocus:'tools'});
  view.draw(screen,tree);
  assert.equal(view.focused,'open');
  await key(view,'right');
  assert.equal(view.focused,'new');
  await key(view,'backtab');
  assert.equal(view.focused,'inbox');
  view.draw(screen,tree);
  assert.ok(view.focus('tools'));
  assert.equal(view.focused,'new');
  await key(view,'left');
  assert.equal(view.focused,'open');
  await key(view,'tab');
  assert.equal(view.focused,'out');
  assert.ok(view.focus('tools'));
  assert.equal(view.focused,'open');
  assert.match(renderPlain(view.describe()),/> button open/);
  assert.ok(view.focus('new'));
  const second = createView({initialFocus:'tools'});
  second.draw(screen,tree);
  assert.equal(second.focused,'open');
  assert.equal(view.focused,'new');
});

test('removal, clipping and disablement fall back inside the current group when possible', () => {
  const screen = new Screen(40,6), view = createView({initialFocus:'actions'});
  const draw = (child, props) => view.draw(screen,h('column',null,
    button('outside'),h(FocusScope,{id:'actions',...props},
      button('first'),button('fallback',{autoFocus:true}),child)));
  for (const replacement of [null,button('x',{disabled:true}),button('x',{h:0})]) {
    draw(button('x'));
    assert.ok(view.focus('x'));
    draw(replacement);
    assert.equal(view.focused,'fallback');
  }
  draw(button('x'),{disabled:true});
  assert.equal(view.focused,'outside');
  assert.equal(view.focus('actions'),false);
  draw(button('x'),{h:0});
  assert.equal(view.focus('actions'),false);
  draw(button('x'));
  assert.equal(view.focused,'outside');
  view.focus('x');
  view.draw(screen,button('outside'));
  draw(button('x'));
  view.focus('actions');
  assert.equal(view.focused,'fallback');
});

test('nested modals isolate group focus, clicks and shortcuts, then restore each opener', async () => {
  const screen = new Screen(40,10), view = createView({pointer:true}), clicks = [];
  function draw(depth, opener = true) {
    view.draw(screen,h('column',null,
      button('outside'),
      h(FocusScope,{id:'bar',arrows:'vertical'},
        button('save',{onActivate:() => clicks.push('save')}),opener && button('open')),
      depth >= 1 && h(FocusScope,{modal:true,id:'dialog',arrows:'vertical'},
        button('close'),button('details',{autoFocus:true}),
        depth >= 2 && h(FocusScope,{modal:true,id:'confirm',disabled:depth===3},
          button('yes'),button('no',{autoFocus:true})))));
  }
  draw(0);
  await pointer(view,'press',1,2);
  await pointer(view,'release',1,2);
  assert.equal(view.focused,'open');
  draw(1);
  assert.equal(view.focused,'details');
  assert.equal(view.focus('bar'),false);
  await pointer(view,'press',1,1);
  await pointer(view,'release',1,1);
  assert.deepEqual(clicks,[]);
  await key(view,'down');
  assert.equal(view.focused,'close');
  draw(2);
  assert.equal(view.focused,'no');
  assert.equal(view.focus('dialog'),false);
  draw(3);
  assert.equal(view.focused,undefined);
  assert.equal(view.focus('bar'),false);
  draw(1);
  assert.equal(view.focused,'close');
  draw(0,false);
  assert.equal(view.focused,'save');
});

test('arrow navigation leaves text editing, controls, modifiers and scroll routing intact', async () => {
  const view = createView({pointer:true}), screen = new Screen(50,12), calls = [];
  let block = true;
  view.draw(screen,h(FocusScope,{id:'body',arrows:'vertical'},
    button('first',{onKey(event) { if (block) event.preventDefault(); }}),
    h('list',{id:'list',items:['one','two'],onChange:e => calls.push(e.value)}),
    h('editor',{id:'edit',defaultValue:'one\ntwo'}),
    h('row',{onScroll() { calls.push('scroll'); return false; }},button('scroll'))));
  await key(view,'down');
  assert.equal(view.focused,'first');
  block = false;
  await key(view,'down',{shift:true});
  await pointer(view,'wheel',0,0);
  assert.equal(view.focused,'first');
  await key(view,'down');
  await key(view,'down');
  assert.equal(view.focused,'list');
  view.focus('edit');
  await key(view,'up');
  assert.equal(view.focused,'edit');
  view.focus('scroll');
  await key(view,'down');
  assert.equal(view.focused,'scroll');
  assert.deepEqual(calls,[1,'scroll']);
});

test('a scope rejects ambiguous layout, identity and arrow settings', () => {
  for (const props of [{},{id:'@path'},{id:'x',as:'surface'},{id:'x',arrows:'left'}])
    assert.throws(() => FocusScope(props),TypeError);
});

test('disposing a focused modal releases its stops and any pending pointer gesture', async () => {
  const screen = new Screen(20,5), view = createView({pointer:true});
  view.draw(screen,h(FocusScope,{id:'popup',modal:true},
    h('surface',{id:'pad',focusable:true,frame:new Screen(8,3),onDrag() {}})));
  await pointer(view,'press',1,1);
  await pointer(view,'move',2,1);
  assert.ok(view.drag);
  view.dispose();
  assert.equal(view.drag,undefined);
  assert.equal(view.dragEnabled,false);
  assert.equal(view.focused,undefined);
  assert.equal(view.focus('popup'),false);
  assert.deepEqual(view.describe(),[]);
  await assert.rejects(pointer(view,'release',2,1),/disposed/);
});
