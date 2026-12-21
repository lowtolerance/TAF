import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h, createView } from '@lowtolerance/taf';
import { Screen, REVERSE } from '@lowtolerance/taf/term/screen';
import { parseKeys } from '@lowtolerance/taf/term/input';
import { createKeyDecoder } from '@lowtolerance/taf/term/decoder';

test('Tab and split Shift+Tab wrap through visible enabled controls in tree order', async () => {
  assert.deepEqual(parseKeys('\t\x1b[Z'), [{name:'tab'},{name:'backtab'}]);
  const keys = [], decoder = createKeyDecoder(k => keys.push(k));
  decoder.write('\t\x1b[');
  decoder.write('Z');
  const seen = [];
  const button = id => h('button', {
    id, onFocus:e => seen.push('+'+id+':'+e.relatedTarget),
    onBlur:e => seen.push('-'+id+':'+e.relatedTarget),
  }, id);
  const s = new Screen(12,5), view = createView({initialFocus:'b'});
  const tree = h('column', null, button('a'), h('row',{disabled:true}, button('skip')),
    h('input',{id:'zero', h:0}), h('list',{items:[]}), button('b'),
    h('menu',{items:[{label:'x',disabled:true}]}), h('status',null,'end'), button('clipped'));
  view.draw(s,tree);
  assert.equal(view.focused,'b');
  assert.equal(s.get(0,2).at, REVERSE);
  assert.equal(view.focus('skip'),false);
  assert.equal(view.focus('clipped'),false);
  await view.dispatch(keys[0]);
  assert.equal(view.focused,'a');
  await view.dispatch(keys[1]);
  assert.equal(view.focused,'b');
  view.draw(s,tree);
  assert.deepEqual(seen, ['+b:undefined','-b:a','+a:b','-a:b','+b:a']);
  const custom = h('text',{focusable:true,id:'custom'},'Next');
  view.draw(s,custom);
  assert.equal(view.focused,'custom');
  assert.equal(view.focus('b'),false);
  view.draw(s,[]);
  assert.equal(view.focused, undefined);
  assert.equal(view.next(),false);
  assert.equal(await view.dispatch({name:'tab'}),false);
  assert.throws(() => view.draw(s,[button('a'),button('a')]),/Duplicate/);
});

test('stable ids preserve focus and field state through reorder and resize, unmount drops it', async () => {
  const s = new Screen(14,4), view = createView();
  const a = h('input',{id:'a'}), b = h('input',{id:'b'});
  view.draw(s,h('column',null,a,b));
  assert.equal(view.focus('b'),true);
  await view.dispatch({name:'char',ch:'X'});
  s.resize(10,2);
  view.draw(s,h('column',null,b,a));
  assert.equal(view.focused,'b');
  assert.deepEqual(s.cursor,{x:1,y:0,visible:true});
  assert.equal(s.ch[0],'X');
  view.draw(s,h('column',null,a));
  assert.equal(view.focused,'a');
  view.draw(s,h('column',null,b,a));
  assert.equal(s.ch[0],' ');
  assert.equal(view.previous(),true);
  assert.equal(view.focused,'b');
  assert.equal(view.next(),true);
  assert.equal(view.focused,'a');
});

test('capture, bubble, cancelable defaults and unhandled keys have separate semantics', async () => {
  const calls = [];
  const log = e => calls.push(e.currentTarget+'>'+e.target);
  const view = createView({onKey:e => { calls.push('fallback'); e.preventDefault(); }});
  const s = new Screen(20,4);
  view.draw(s,h('column', {
    id:'root', onKeyCapture:e => {
      log(e);
      if (e.key.name === 'tab') e.preventDefault();
    }, onKey:log,
  }, h('button',{
    id:'ok', onKeyCapture:log, onKey:async e => {
      await Promise.resolve();
      log(e);
      if (e.key.name === 'enter') e.stopPropagation();
    }, onActivate:e => calls.push(e.type),
  },'OK'),h('button',{id:'other'},'Other')));
  assert.equal(await view.dispatch({name:'tab'}),true);
  assert.equal(view.focused, 'ok');
  assert.deepEqual(calls.splice(0),['root>ok','ok>ok','ok>ok','root>ok']);
  await view.dispatch({name:'enter'});
  assert.deepEqual(calls.splice(0),['root>ok','ok>ok','ok>ok','activate']);
  assert.equal(await view.dispatch({name:'escape'}),true);
  assert.deepEqual(calls.splice(0),['root>ok','ok>ok','ok>ok','root>ok','fallback']);
});

test('a handler can move focus without sending the original key to either button', async () => {
  const view = createView(), s = new Screen();
  const onActivate = () => assert.fail('unexpected activation');
  view.draw(s,h('row',null,h('button',{id:'a',onKey:() => view.focus('b'),onActivate},'a'),
    h('button',{id:'b',onActivate},'b')));
  await view.dispatch({name:'enter'});
  assert.equal(view.focused,'b');
});

test('async dispatch is serialized, errors release the controller and resize bypasses widgets', async () => {
  const view = createView({onResize:() => ++resizes});
  const s = new Screen();
  let resizes = 0, calls = 0;
  view.draw(s,h('button',{
    onKey:() => ++calls,
    onActivate:async () => { throw new Error('boom'); },
  },'ok'));
  const pending = view.dispatch({name:'enter'});
  assert.throws(() => view.draw(s,[]),/current event/);
  await assert.rejects(view.dispatch({name:'enter'}),/in progress/);
  await assert.rejects(pending,/boom/);
  await view.dispatch({name:'resize'});
  assert.equal(resizes,1);
  assert.equal(calls,1);
});
