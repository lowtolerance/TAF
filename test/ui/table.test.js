import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h, createView, draw, Table } from '@lowtolerance/taf';
import { Screen, REVERSE } from '@lowtolerance/taf/term/screen';

const row = (s,y) => s.ch.slice(y*s.cols,(y+1)*s.cols).join('');
const send = async (v,...keys) => {
  for (const name of keys) await v.dispatch(name === ' ' ? {name:'char',ch:name} : {name});
};

test('stable numeric sorting preserves source selection, does not mutate rows and cycles to original order', async () => {
  const s = new Screen(16,5), v = createView();
  const rows = Object.freeze([['A',10],['B',2],['C',2],['D',31]].map(Object.freeze));
  const events = [];
  const log = e => events.push([e.type,e.value]);
  const tree = h(Table,{
    columns:[{label:'Name',w:7}, {label:'Score',align:'end'}], rows,
    onSort:log, onActivate:log, onChange:log,
  });
  v.draw(s,tree);
  await send(v,'right',' ');
  v.draw(s,tree);
  assert.equal(row(s,0),'Name     ^ Score');
  assert.equal(row(s,1),'B              2');
  assert.equal(row(s,2),'C              2');
  assert.equal(s.get(0,3).at,REVERSE);
  await send(v,'enter','up','enter',' ');
  v.draw(s,tree);
  assert.equal(row(s,1)[0],'D');
  assert.equal(row(s,4)[0],'C');
  await send(v,' ');
  v.draw(s,tree);
  assert.equal(row(s,1)[0],'A');
  assert.deepEqual(events,[
    ['sort',{column:1,direction:'asc'}],['activate',0],['change',2],['activate',2],
    ['sort',{column:1,direction:'desc'}],['sort',null],
  ]);
});

test('horizontal and vertical scrolling preserve the selected row and header on narrow screens', async () => {
  const s = new Screen(7,3), v = createView();
  const columns = [{label:'City',key:'city',w:7},{label:'No.',key:'n',w:6,sortable:false}];
  const rows = Array.from({length:9},(_,n) => ({city:'Port '+n,n}));
  const tree = h('table',{columns,rows,onSort:() => assert.fail('disabled sort')});
  v.draw(s,tree);
  await send(v,'end','right',' ');
  v.draw(s,tree);
  assert.equal(row(s,0).trim(),'No.');
  assert.equal(row(s,2).trim(),'8');
  s.resize(7,1);
  v.draw(s,tree);
  await send(v,'pageup','left');
  v.draw(s,tree);
  assert.equal(row(s,0),'Port 7 ');
  s.resize(18,3);
  v.draw(s,tree);
  assert.equal(row(s,0).trim(),'City    No.');
  assert.equal(row(s,1).trim(),'Port 7  7');
  v.draw(s,h(Table,{columns,rows:rows.slice(0,2)}));
  assert.equal(row(s,2).trim(),'Port 1  1');
  v.draw(s,h(Table,{columns,rows:[],emptyText:'Empty'}));
  assert.equal(v.focused,undefined);
  assert.equal(row(s,1).trim(),'Empty');
  assert.equal(row(s,2).trim(),'');
});

test('an unsorted viewport reads only visible rows and sanitizes cell text', () => {
  const s = new Screen(8,3);
  const rows = new Array(10000);
  rows[0] = ['abc\x1b[2J'];
  rows[1] = ['1234567界'];
  Object.defineProperty(rows,2,{get() { assert.fail('invisible row read'); }});
  draw(s,h(Table,{columns:['Data'],rows}));
  assert.equal(row(s,1),'abc?[2J ');
  assert.equal(row(s,2),'1234567 ');
  for (const bad of [
    {columns:[]}, {columns:[{label:'bad',w:0}]}, {sort:{column:2,direction:'asc'}},
    {rows:[[{x:1}]]}, {selected:0.5},
  ]) assert.throws(() => draw(s,h(Table,{columns:['A'],rows:[['ok']],...bad})));
});

test('controlled selection and sorting take effect again on the next draw', async () => {
  const s = new Screen(12,3), v = createView();
  const tree = h(Table,{columns:['Name'], rows:[['z'],['a']],selected:1,sort:null});
  v.draw(s,tree);
  await send(v,' ','down');
  v.draw(s,tree);
  assert.equal(row(s,1).trim(),'z');
  assert.equal(s.get(0,2).at,REVERSE);
});
