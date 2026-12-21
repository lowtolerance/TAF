import test from 'node:test';
import assert from 'node:assert/strict';
import { createView, createElement as h, draw } from '@lowtolerance/taf';
import { Screen, REVERSE } from '@lowtolerance/taf/term/screen';
import { makeCaps } from '@lowtolerance/taf/term/caps';

const row = (s,y=0) => s.ch.slice(y*s.cols,(y+1)*s.cols).join('');
const send = async (view,...keys) => {
  for (const key of keys) await view.dispatch([...key].length === 1 ? {name:'char',ch:key} : {name:key});
};

test('single line editing by code point, horizontal scroll, submit, limit and cursor ownership', async () => {
  const s = new Screen(8,2), view = createView(), values = [];
  const tree = h('column',null,
    h('input',{id:'name', w:4, maxLength:3, placeholder:'Name',
      onChange:e => values.push(e.value), onActivate:e => values.push('!'+e.value)}),
    h('button',null,'OK'));
  view.draw(s,tree);
  assert.equal(row(s).trim(),'Name');
  await send(view,'a','界','🐢','b','\x1b','\x9b');
  view.draw(s,tree);
  assert.deepEqual(s.ch.slice(0,4),['🐢','',' ',' ']);
  assert.deepEqual(s.cursor,{x:2,y:0,visible:true});
  await send(view,'left','backspace','B','home','delete','right','end','enter');
  assert.deepEqual(values,['a','a界','a界🐢','a🐢','aB🐢','B🐢','!B🐢']);
  view.draw(s,tree);
  assert.equal(s.cursor.x,3);
  await send(view,'tab');
  view.draw(s,tree);
  assert.equal(s.cursor.visible,false);
  assert.deepEqual(s.ch.slice(0,4),['B','🐢','',' ']);
});

test('controlled values win, defaults persist, passwords are masked on both wire profiles', async () => {
  for (const profile of ['ansi','modern']) {
    const view = createView(), s = new Screen(20,2);
    const tree = h('column',null,
      h('input',{password:true,value:'secret'}),
      h('checkbox',{defaultChecked:true},'Save'));
    view.draw(s,tree);
    await send(view,'z','tab',' ');
    view.draw(s,tree);
    assert.equal(row(s).trim(),'******');
    assert.equal(row(s,1).trim(),'[ ] Save');
    const caps = makeCaps(profile);
    const bytes = caps.encode(s.render(caps));
    assert.ok(bytes.includes('******'));
    assert.ok(!bytes.includes('secret'));
    view.draw(s,tree);
    assert.equal(s.render(caps),'');
  }
});

test('menu skips disabled entries, tracks the viewport, wraps and activates one action', async () => {
  const s = new Screen(9,2), view = createView(), calls = [];
  const tree = h('menu',{items:[
    {label:'Off',disabled:true},'One',{label:'Two',disabled:true},
    {label:'Three',action:async e => calls.push('action:'+e.value)},'Four',
  ], onChange:e => calls.push(e.value), onActivate:e => calls.push('open:'+e.value)});
  view.draw(s,tree);
  assert.equal(row(s,1).trim(),'> One');
  await send(view,'down','enter');
  view.draw(s,tree);
  assert.equal(row(s,1).trim(),'> Three');
  assert.equal(s.at[9],REVERSE);
  await send(view,'end','down','up','home','pagedown');
  assert.deepEqual(calls,[3,'open:3','action:3',4,1,4,1,3]);
  s.resize(6,1);
  view.draw(s,tree);
  assert.equal(row(s),'> Thre');
  await send(view,'pageup');
  view.draw(s,tree);
  assert.equal(row(s),'> One ');
});

test('tabs keep selection visible, lists clamp on shrink and empty lists give up focus', async () => {
  const s = new Screen(8,3), view = createView();
  const tree = items => h('column',null,
    h('tabs',{id:'tabs',items:['Alpha','Beta','C']}),
    h('list',{id:'choices',items,grow:1}));
  view.draw(s,tree(['a','b','c']));
  await send(view,'left','right','right','tab','end');
  view.draw(s,tree(['a','b']));
  assert.equal(row(s).trim(),'[Beta]');
  assert.equal(row(s,2).trim(),'> b');
  view.draw(s,tree([]));
  assert.equal(view.focused,'tabs');
  assert.equal(row(s).trim(),'[Beta]');
});

test('literal labels, bounded progress and status, stateless draw does not take the cursor', () => {
  const s = new Screen(12,5);
  s.showCursor(1,4);
  draw(s,h('column',null,
    h('status',{bg:4, align:'end'},'|01\x1b[2J\x9b'),
    h('progress',{value:0.25}),
    h('progress',{value:2}),
    h('progress',{value:-1}),
    h('checkbox',{checked:true},'on')));
  assert.equal(row(s),'    |01?[2J?');
  assert.equal(s.bg[0],4);
  assert.equal(row(s,1),'███░░░░░░░░░');
  assert.equal(row(s,2),'█'.repeat(12));
  assert.equal(row(s,3),'░'.repeat(12));
  assert.equal(row(s,4).trim(),'[x] on');
  assert.deepEqual(s.cursor,{x:1,y:4,visible:true});
  for (const bad of [
    h('input',{value:'\x1b[A'}), h('input',{maxLength:-1}), h('list',{items:[null]}),
    h('list',{selected:0.1,items:[]}),h('progress',{value:NaN}),h('input',null,'child'),
  ]) assert.throws(() => draw(s,bad));
});

test('paging to a disabled edge reaches the nearest enabled item', async () => {
  const view = createView(), s = new Screen(8,6);
  const disabled = {label:'-', disabled:true};
  const tree = h('list',{items:[disabled,'a','b','c',disabled]});
  view.draw(s,tree);
  await send(view,'pagedown');
  view.draw(s,tree);
  assert.equal(row(s,3).trim(),'> c');
  await send(view,'pageup');
  view.draw(s,tree);
  assert.equal(row(s,1).trim(),'> a');
});
