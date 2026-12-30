import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h, createView } from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';

function pointer(view, action, col, row, deltaRows = 0) {
  return view.dispatchPointer({
    kind:'pointer', action, col, row, revision:view.revision, deltaRows,
    button:action === 'wheel' ? null : 0, shift:false, alt:false, ctrl:false,
  });
}

async function click(view, col, row) {
  await pointer(view,'press',col,row);
  await pointer(view,'release',col,row);
}

test('a scrolled menu skips disabled hits and activates the clicked item once after selection', async () => {
  const v = createView({pointer:true}), s = new Screen(16,3), events = [];
  const log = e => events.push([e.type,e.value]);
  v.draw(s,h('menu',{defaultSelected:4,onChange:log,onActivate:log,items:[
    'A','B',{label:'C',action:e => events.push(['action',e.value])},
    {label:'D',disabled:true,action:() => assert.fail('disabled action')},'E',
  ]}));
  await click(v,2,1);
  assert.deepEqual(events,[]);
  await click(v,2,0);
  assert.deepEqual(events,[['change',2],['activate',2],['action',2]]);
});

test('tabs ignore separator cells, disabled labels and trailing space', async () => {
  const v = createView({pointer:true}), s = new Screen(18,1), changes = [];
  const tree = h('tabs',{items:['A','B',{label:'Off',disabled:true},'C'],
    onChange:e => changes.push(e.value)});
  v.draw(s,tree);
  // A occupies 0..2, B 4..6, Off 8..12 and C 14..16.
  for (const col of [3,7,10,13,17]) await click(v,col,0);
  assert.deepEqual(changes,[]);
  await click(v,15,0);
  v.draw(s,tree);
  assert.deepEqual(changes,[3]);
  assert.equal(s.ch.slice(14,17).join(''),'[C]');
});

test('a table header sorts, then two clicks select and activate the original row index', async () => {
  const v = createView({pointer:true}), s = new Screen(16,4), events = [];
  const log = e => events.push([e.type,e.value]);
  const tree = h('table',{
    columns:[{label:'Name',w:7,sortable:false},'Score'], rows:[['A',30],['B',20],['C',10]],
    onSort:log, onChange:log, onActivate:log,
  });
  v.draw(s,tree);
  await click(v,2,0);
  assert.deepEqual(events,[]);
  await click(v,10,0);
  assert.deepEqual(events.splice(0),[['sort',{column:1,direction:'asc'}]]);
  v.draw(s,tree);
  assert.equal(s.get(0,1).ch,'C');
  await click(v,2,1);
  assert.deepEqual(events.splice(0),[['change',2]]);
  v.draw(s,tree);
  await click(v,2,1);
  assert.deepEqual(events,[['activate',2]]);
});

test('input and editor clicks position the next insertion by cell within the drawn bounds', async () => {
  const v = createView({pointer:true}), s = new Screen(18,5), changes = [];
  const onChange = e => changes.push([e.target,e.value]);
  const tree = h('column',null,
    h('input',{id:'title',defaultValue:'A界B',onChange}),
    h('editor',{id:'body',h:2,defaultValue:'first\n界xy',onChange}));
  const draw = () => v.draw(s,tree,{x:2,y:1,w:12,h:3});
  draw();
  await click(v,5,1);
  draw();
  assert.deepEqual(s.cursor,{x:5,y:1,visible:true});
  await v.dispatch({name:'char',ch:'!'});
  draw();
  await click(v,4,3);
  draw();
  assert.equal(v.focused,'body');
  assert.deepEqual(s.cursor,{x:4,y:3,visible:true});
  await v.dispatch({name:'char',ch:'?'});
  assert.deepEqual(changes,[['title','A界!B'],['body','first\n界?xy']]);
});

test('wheel moves through a sorted table in display order and leaves typing in the input', async () => {
  const v = createView({pointer:true}), s = new Screen(16,5), changes = [];
  const onChange = e => changes.push([e.target,e.value]);
  v.draw(s,h('column',null,h('input',{id:'filter',onChange}),
    h('table',{id:'results',columns:['Score'],rows:[[30],[10],[20]],onChange,
      defaultSort:{column:0,direction:'asc'},defaultSelected:1})));
  await pointer(v,'wheel',2,2,1);
  assert.equal(v.focused,'filter');
  await pointer(v,'wheel',2,2,-1);
  await v.dispatch({name:'char',ch:'a'});
  assert.deepEqual(changes,[['results',2],['results',1],['filter','a']]);
});
