import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h, createView, draw } from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';

const keys = async (view,...names) => {
  for (const name of names) await view.dispatch(name.startsWith('^') ? {name:name[1],ctrl:true} :
    [...name].length === 1 ? {name:'char',ch:name} : {name});
};
const row = (s,y) => s.ch.slice(y*s.cols,(y+1)*s.cols).join('').trimEnd();

test('line breaks, joining, deletion, undo, redo and diverging history use code points', async () => {
  const v = createView(), s = new Screen(6,3);
  let value;
  const tree = h('editor',{onChange:e => { value=e.value; }});
  v.draw(s,tree);
  await keys(v,'a','界','enter','🐢','b','home','backspace');
  assert.equal(value,'a界🐢b');
  await keys(v,'^z');
  assert.equal(value,'a界\n🐢b');
  v.draw(s,tree);
  assert.deepEqual(s.cursor,{visible:true,x:0,y:1});
  await keys(v,'^y','delete');
  assert.equal(value,'a界b');
  await keys(v,'^z','^z','!','^y');
  assert.equal(value,'a界\n!🐢b');
  await keys(v,'left','left','end','delete');
  assert.equal(value,'a界!🐢b');
});

test('vertical movement preserves cell columns and scrolls through a live resize', async () => {
  const s = new Screen(8,2), v = createView();
  const tree = h('editor',{defaultValue:'界AB\r\nx\n1234'});
  v.draw(s,tree);
  assert.equal(row(s,0),'x');
  await keys(v,'up');
  v.draw(s,tree);
  assert.deepEqual(s.cursor,{visible:true,x:1,y:0});
  await keys(v,'up');
  v.draw(s,tree);
  assert.deepEqual(s.cursor,{visible:true,x:4,y:0});
  assert.equal(row(s,0),'界AB');
  s.resize(3,1);
  v.draw(s,tree);
  assert.equal(row(s,0),'AB');
  assert.equal(s.cursor.x,2);
  await keys(v,'pagedown','pagedown');
  v.draw(s,tree);
  assert.equal(row(s,0),'34');
  s.resize(8,3);
  v.draw(s,tree);
  assert.equal(row(s,2),'1234');
  assert.deepEqual(s.cursor,{visible:true,x:4,y:2});
  s.resize(3,1);
  await keys(v,'home');
  v.draw(s,tree);
  assert.equal(row(s,0),'123');
  assert.equal(s.cursor.x,0);
});

test('editor clips partial glyphs, handles readonly and maxLength, and drops undo on replacement', async () => {
  const s = new Screen(4,3), v = createView();
  let changes = 0;
  const tree = props => h('editor',{maxLength:3,onChange:() => changes++, ...props});
  v.draw(s,tree({}));
  await keys(v,'界','B','C','D','enter','\x1b','\x90');
  v.draw(s,tree({}));
  assert.equal(row(s,0),' BC');
  assert.equal(changes,3);
  v.draw(s,tree({value:'new'}));
  await keys(v,'^z');
  v.draw(s,tree({readOnly:true}));
  await keys(v,'home','delete','z','enter','^y');
  v.draw(s,tree({readOnly:true}));
  assert.equal(changes,3);
  assert.equal(row(s,0),'new');
  s.showCursor(3,2);
  draw(s,h('editor',{value:'A\nB'}));
  assert.equal(row(s,0),'A');
  assert.equal(row(s,1),'B');
  assert.deepEqual(s.cursor,{visible:true,x:3,y:2});
  assert.throws(() => draw(s,tree({password:true})),/password/);
  assert.throws(() => draw(s,tree({value:'A\x07'})),/editor/);
});

test('editor paste is one undoable edit and caret placement uses cell columns',async()=>{
  const view=createView(), screen=new Screen(12,3);
  let value='';
  const tree=h('editor',{maxLength:16,onChange:e=>{value=e.value;}});
  view.draw(screen,tree);
  await view.dispatch({name:'paste',text:'A界B\r\nC'});
  assert.equal(value,'A界B\nC');
  await keys(view,'^z');
  assert.equal(value,'');
  await keys(view,'^y');
  view.draw(screen,tree);
  await view.dispatch({name:'place',row:0,col:3});
  await keys(view,'!');
  assert.equal(value,'A界!B\nC');
  await view.dispatch({name:'paste',text:'\x1b[2J'});
  assert.equal(value,'A界!B\nC');
});

test('single-line paste never dispatches Enter and honors the field limit',async()=>{
  const view=createView();
  let value;
  view.draw(new Screen(10,1),h('input',{maxLength:4,onChange:e=>{value=e.value;},onActivate:()=>assert.fail()}));
  await view.dispatch({name:'paste',text:'A\r\nBCDE'});
  assert.equal(value,'A BC');
});
