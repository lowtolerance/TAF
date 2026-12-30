import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h, createView } from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';

function pointer(view, action, col, row, deltaRows = 0, revision = view.revision) {
  return view.dispatchPointer({
    kind:'pointer', action, col, row, revision, deltaRows,
    button:action === 'wheel' ? null : 0, shift:false, alt:false, ctrl:false,
  });
}

async function click(view, col, row) {
  await pointer(view,'press',col,row);
  await pointer(view,'release',col,row);
}

test('press focuses, redraw preserves a click, release elsewhere cancels it', async () => {
  const v = createView({pointer:true}), s = new Screen(20,4), hits = [];
  const button = id => h('button',{id,onActivate:e => hits.push(e.target)},id);
  const draw = () => v.draw(s,h('column',null,button('a'),button('b')));
  draw();
  const revision = v.revision;
  assert.ok(Number.isSafeInteger(revision));
  await pointer(v,'press',5,1);
  assert.equal(v.focused,'b');
  assert.deepEqual(hits,[]);
  draw();
  await pointer(v,'release',5,1,0,revision);
  await pointer(v,'press',5,0);
  await pointer(v,'release',5,1);
  await pointer(v,'release',5,0);
  assert.deepEqual(hits,['b']);
});

test('ancestor clips and disabled subtrees limit hits, changed geometry invalidates gestures', async () => {
  const v = createView({pointer:true}), s = new Screen(24,6), hits = [];
  const button = id => h('button',{id,w:14,onActivate:e => hits.push(e.target)},id);
  const draw = w => v.draw(s,h('column',null,button('home'),
    h('row',{disabled:true},button('off')),h('row',{w},button('partial'))));
  draw(7);
  await click(v,3,1);
  await click(v,7,2);
  assert.equal(v.focused,'home');
  const stale = v.revision;
  await pointer(v,'press',4,2);
  assert.equal(v.focused,'partial');
  draw(12);
  assert.notEqual(v.revision,stale);
  await pointer(v,'release',4,2);
  await pointer(v,'press',8,2,0,stale);
  await pointer(v,'release',8,2,0,stale);
  assert.deepEqual(hits,[]);
  await click(v,8,2);
  assert.deepEqual(hits,['partial']);
});

test('top modal traps keys, tab traversal and clicks, then returns focus to the opener', async () => {
  const v = createView({pointer:true}), s = new Screen(28,10), calls = [];
  const button = id => h('button',{id,onActivate:e => calls.push(e.target)},id);
  const draw = open => v.draw(s,h('column',{onKeyCapture:() => calls.push('outside')},
    button('home'),button('open'),
    open && h('box',{id:'lower',modal:true,h:3},button('hidden')),
    open && h('box',{id:'top',modal:true,h:3},h('row',null,button('no'),button('yes')))));
  draw(false);
  await pointer(v,'press',4,1);
  draw(true);
  assert.equal(v.focused,'no');
  assert.equal(v.focus('home'),false);
  await click(v,4,1);
  await click(v,4,3);
  await v.dispatch({name:'backtab'});
  assert.equal(v.focused,'yes');
  await v.dispatch({name:'tab'});
  await v.dispatch({name:'enter'});
  await click(v,10,6);
  draw(false);
  assert.equal(v.focused,'open');
  await pointer(v,'release',4,1);
  assert.deepEqual(calls,['no','yes']);
});

test('pointer defaults honor key capture, validation and the keyboard submit path', async () => {
  const v = createView({pointer:true}), s = new Screen(20,3), events = [];
  let block = true;
  v.draw(s,h('form',{
    onKeyCapture:e => { if (block && e.key.name === 'enter') e.preventDefault(); },
    onInvalid:e => events.push(e.errors),
    onSubmit:e => events.push(e.values),
  },h('checkbox',{name:'agree',id:'agree',required:true},'Agree'),
  h('button',{id:'save',submit:true},'Save')));
  await click(v,5,1);
  assert.deepEqual(events,[]);
  block = false;
  await click(v,5,1);
  assert.equal(v.focused,'agree');
  await click(v,1,0);
  await click(v,5,1);
  await v.dispatch({name:'enter'});
  assert.deepEqual(events,[{agree:'Required'},{agree:true},{agree:true}]);
});

test('wheel and arrow keys share the nearest scroll chain without moving focus', async () => {
  const v = createView({pointer:true}), s = new Screen(20,5), calls = [];
  const scroll = async ({target,currentTarget,deltaRows}) => {
    calls.push([target,currentTarget,deltaRows]);
    return currentTarget === 'outer' || deltaRows > 0;
  };
  v.draw(s,h('column',{id:'outer',onScroll:scroll},h('button',{id:'home'},'Home'),
    h('row',{id:'inner',focusable:true,h:2,onScroll:scroll})));
  await pointer(v,'wheel',2,1,1);
  await pointer(v,'wheel',2,1,-1);
  assert.equal(v.focused,'home');
  v.focus('inner');
  await v.dispatch({name:'down'});
  await v.dispatch({name:'up'});
  const path = [['inner','inner',1],['inner','inner',-1],['inner','outer',-1]];
  assert.deepEqual(calls,[...path,...path]);
});

test('wheel changes list selection without wrapping and bubbles only at the edges', async () => {
  const v = createView({pointer:true}), s = new Screen(20,5), calls = [];
  v.draw(s,h('column',{onScroll:e => { calls.push(['scroll',e.deltaRows]); return true; }},
    h('button',{id:'home'},'Home'),
    h('list',{id:'list',items:['a',{label:'b',disabled:true},'c'],
      onChange:e => calls.push(['select',e.value])})));
  for (const delta of [1,1,-1,-1]) await pointer(v,'wheel',2,1,delta);
  assert.equal(v.focused,'home');
  assert.deepEqual(calls,[['select',2],['scroll',1],['select',0],['scroll',-1]]);
});

test('keyboard-only views trap nested dialogs and restore each opener, including a clipped modal', async () => {
  const s = new Screen(30,10), calls = [];
  const v = createView({onKey:() => calls.push('global')});
  assert.equal('dispatchPointer' in v,false);
  const b = id => h('button',{id,onActivate:() => calls.push(id)},id);
  const draw = depth => v.draw(s,[b('base'), depth > 0 &&
    h('box',{id:'parent',modal:true},h('row',null,b('cancel'),b('open')),
      depth > 1 && h('box',{id:'child',modal:true,y:depth === 3 ? 30 : 1},b('OK')))]);
  draw(0);
  draw(1);
  await v.dispatch({name:'tab'});
  assert.equal(v.focused,'open');
  draw(2);
  assert.equal(v.focused,'OK');
  await v.dispatch({name:'enter'});
  draw(3);
  assert.equal(v.focused,undefined);
  assert.equal(v.next(),false);
  await v.dispatch({name:'enter'});
  draw(1);
  assert.equal(v.focused,'open');
  draw(0);
  assert.equal(v.focused,'base');
  assert.deepEqual(calls,['OK']);
});

test('a disabled overlay blocks lower controls and scroll never escapes a modal', async () => {
  const v = createView({pointer:true}), s = new Screen(16,5), calls = [];
  const draw = disabled => v.draw(s,h('box',{onScroll:() => assert.fail('outside')},
    h('column',{id:'dialog',modal:true,onScroll:() => { calls.push('inside'); return false; }},
      h('button',{id:'lower',onActivate:() => calls.push('lower')},'lower')),
    disabled && h('button',{id:'cover',disabled:true,w:4,h:1},'off')));
  draw(true);
  await click(v,1,1);
  await click(v,7,1);
  await pointer(v,'wheel',7,1,1);
  await v.dispatch({name:'down'});
  assert.deepEqual(calls,['lower','inside','inside']);
});

test('invalid reports, resize, keyboard input and explicit invalidation cancel pending clicks', async () => {
  const v = createView({pointer:true}), s = new Screen(10,3);
  const draw = () => v.draw(s,h('button',{onActivate:() => assert.fail('stale action')},'X'));
  draw();
  await pointer(v,'press',1,0);
  assert.equal(await pointer(v,'release',1.5,0),false);
  await pointer(v,'release',1,0);
  for (const interrupt of [() => v.dispatch({name:'left'}), () => v.dispatch({name:'resize'}),
    () => v.invalidatePointer(), () => s.resize(11,3)]) {
    const revision = v.revision;
    await pointer(v,'press',1,0);
    await interrupt();
    draw();
    await pointer(v,'release',1,0,0,revision);
    await pointer(v,'release',1,0);
  }
});

test('wheel and keyboard input share one dispatch lock even when scrolling rejects', async () => {
  const v = createView({pointer:true}), s = new Screen(14,2);
  const wait = Promise.withResolvers();
  v.draw(s,h('column',{focusable:true,onScroll:() => wait.promise}));
  const pending = pointer(v,'wheel',1,0,1);
  await assert.rejects(v.dispatch({name:'tab'}), /in progress/);
  await assert.rejects(pointer(v,'press',1,0), /in progress/);
  wait.reject(new Error('failed scroll'));
  await assert.rejects(pending,/failed scroll/);
  assert.ok(await v.dispatch({name:'tab'}));
});

test('a replaced menu item and a prevented Enter cannot trigger an action', async () => {
  const v = createView({pointer:true}), s = new Screen(18,4), changes = [];
  const draw = label => v.draw(s,h('menu',{items:['A',label],
    onKeyCapture:e => { if (e.key.name === 'enter') e.preventDefault(); },
    onChange:e => changes.push(e.value), onActivate:() => assert.fail('prevented action')}));
  draw('B');
  await pointer(v,'press',2,1);
  draw('C');
  await pointer(v,'release',2,1);
  assert.deepEqual(changes,[]);
  await click(v,2,1);
  assert.deepEqual(changes,[1]);
});

test('fragmented SGR clicks and keyboard events produce the same focus and action sequence', async () => {
  const { createEventDecoder } = await import('../../planning/1.3/w2/events.js');
  async function exercise(stream) {
    const s = new Screen(20,4), v = createView({pointer:true}), calls = [], events = [];
    const button = id => h('button',{id,onActivate:() => calls.push(id),
      onFocus:() => calls.push('+'+id),onBlur:() => calls.push('-'+id)},id);
    const draw = () => v.draw(s,h('column',null,button('A'),button('B')));
    draw();
    const decoder = createEventDecoder(e => events.push(e),
      () => ({cols:s.cols,rows:s.rows,revision:v.revision}), {pointer:'sgr'});
    for (const byte of Buffer.from(stream)) decoder.write(Buffer.of(byte));
    for (const event of events) {
      if (event.kind === 'key') await v.dispatch(event.key);
      else await v.dispatchPointer(event);
      draw();
    }
    decoder.reset();
    return calls;
  }
  const keyboard = await exercise('\t\r');
  assert.deepEqual(keyboard,['+A','-A','+B','B']);
  assert.deepEqual(await exercise('\x1b[<0;1;2M\x1b[<0;1;2m'),keyboard);
});

test('invalidation during capture cancels the default action until a new draw', async () => {
  const v = createView({pointer:true}), s = new Screen(20,2);
  v.draw(s,h('button',{onKeyCapture:() => v.invalidatePointer(),
    onActivate:() => assert.fail('obsolete action')},'Go'));
  await click(v,1,0);
  assert.equal(await pointer(v,'press',1,0),false);
});

test('newest visible control wins in overlaps and wrong button reports cannot activate', async () => {
  const v = createView({pointer:true}), s = new Screen(20,3), calls = [];
  const button = (id,x) => h('button',{id,x,w:10,h:1,onActivate:e => calls.push(e.target)},id);
  v.draw(s,[button('left',0),button('right',5)]);
  await click(v,6,0);
  await click(v,1,0);
  await pointer(v,'press',6,0);
  const release = {kind:'pointer', action:'release', col:6,row:0,revision:v.revision,
    button:2,deltaRows:0,shift:false,ctrl:false,alt:false};
  assert.equal(await v.dispatchPointer(release),false);
  await pointer(v,'release',6,0);
  assert.deepEqual(calls,['right','left']);
});

test('a focused editor at a scroll boundary yields one step to the enclosing viewport', async () => {
  const v = createView({pointer:true}), s = new Screen(16,4), steps = [];
  const tree = h('column',{onScroll:({deltaRows}) => { steps.push(deltaRows); return true; }},
    h('editor',{id:'editor',h:2,defaultValue:'a\nb\nc'}));
  const draw = () => v.draw(s,tree);
  draw();
  await pointer(v,'wheel',2,1,1);
  await v.dispatch({name:'up'});
  draw();
  await pointer(v,'wheel',2,0,-1);
  draw();
  await v.dispatch({name:'up'});
  assert.deepEqual(steps,[1,-1]);
  assert.equal(s.cursor.y,0);
});
