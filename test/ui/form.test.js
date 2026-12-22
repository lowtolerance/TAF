import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h, createView, Form, FormError, Input, Editor, Button } from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';

const send = async (v,...keys) => {
  for (const key of keys) await v.dispatch(typeof key === 'object' ? key :
    key.length === 1 ? {name:'char',ch:key} : {name:key});
};
const save = {name:'s',ctrl:true};
const row = (s,y) => s.ch.slice(y*s.cols,(y+1)*s.cols).join('').trim();

test('a form reports errors in tree order, focuses the first invalid field, and submits a snapshot', async () => {
  const v = createView({initialFocus:'go'}), s = new Screen(24,9);
  const results = [], errors = [];
  const tree = h(Form,{id:'profile',onSubmit:e => results.push(e),onInvalid:e => errors.push(e.errors)},
    h('row',null, h('text',null,'Name '),h(Input,{name:'name', id:'name',required:'Enter a name',grow:1})),
    h(FormError,{name:'name'}),
    h(Editor,{id:'notes',name:'notes',h:2,validate:async text => text.length < 2 ? 'Two characters' : null}),
    h(FormError,{name:'notes'}),
    h('checkbox',{name:'agree',id:'agree',required:true},'I agree'),
    h('column',{disabled:true},h(Input,{name:'hidden',required:true})),
    h(Button,{id:'go',submit:true},'Go'),h(FormError));
  v.draw(s,tree);
  await send(v,'enter');
  assert.equal(results.length,0);
  assert.equal(v.focused,'name');
  assert.deepEqual(errors[0],{name:'Enter a name',notes:'Two characters',agree:'Required'});
  v.draw(s,tree);
  assert.equal(row(s,1),'Enter a name');
  assert.equal(row(s,4),'Two characters');
  assert.equal(row(s,8),'Enter a name');
  await send(v,'A','enter');
  assert.equal(v.focused,'notes');
  v.draw(s,tree);
  assert.equal(row(s,1),'');
  assert.equal(row(s,8),'Two characters');
  await send(v,'1','enter','2',save);
  assert.equal(v.focused,'agree');
  await send(v,' ','tab','enter');
  assert.equal(results.length,1);
  assert.equal(results[0].target,'profile');
  assert.deepEqual(results[0].values,{name:'A',notes:'1\n2',agree:true});
  assert.ok(Object.isFrozen(results[0].values));
  await send(v,'backtab',' ');
  assert.equal(results[0].values.agree,true);
});

test('cross-field validation, reset defaults, unchanged controlled values and validation cancellation', async () => {
  const v = createView(), s = new Screen();
  let reset, saved;
  const tree = h('form',{
    validate:async ({a,b}) => a !== b ? {b:'Mismatch'} : undefined,
    onReset:e => { reset=e.values; },onSubmit:e => { saved=e.values; },
    onKeyCapture:e => { if (e.key.name === 's') e.preventDefault(); },
  },h('input',{id:'a',name:'a',value:'a'}),h('input',{id:'b',name:'b',defaultValue:'b'}),
  h('formError'),h('button',{reset:true},'Reset'));
  v.draw(s,tree);
  await send(v,save);
  assert.equal(v.focused,'a');
  await send(v,'enter');
  assert.equal(v.focused,'b');
  v.draw(s,tree);
  assert.equal(row(s,2),'Mismatch');
  await send(v,'backspace','a','enter');
  assert.deepEqual(saved,{a:'a',b:'a'});
  await send(v,'tab',' ');
  v.draw(s,tree);
  assert.deepEqual(reset,{a:'a',b:'b'});
  assert.equal(row(s,1),'b');
  assert.equal(row(s,2),'');
});

test('field names preserve state on reorder, are scoped to one form and cannot pollute prototypes', async () => {
  const s = new Screen(), v = createView(), results = [];
  const form = (id,names) => h(Form,{id,onSubmit:e => results.push(e.values)},
    names.map(name => h(Input,{name})));
  v.draw(s,form('x',['__proto__','title']));
  await send(v,'p','tab','T');
  v.draw(s,form('x',['title','__proto__']));
  await send(v,'enter');
  assert.equal(results[0].title,'T');
  assert.equal(results[0].__proto__,'p');
  assert.equal(Object.getPrototypeOf(results[0]),Object.prototype);
  v.draw(s,form('y',['title','__proto__']));
  await send(v,'enter');
  assert.equal(results[1].title,'');
  assert.throws(() => v.draw(s,form('dup',['n','n'])),/Duplicate/);
  assert.throws(() => v.draw(s,h(Form,null,h(Form))),/nested/);
  assert.throws(() => v.draw(s,h(Button,{submit:true})),/inside a form/);
  assert.throws(() => v.draw(s,h(Form,null,h('input',{required:true}))),/name/);
});

test('async validation holds the dispatch lock and failure leaves the controller usable', async () => {
  const v = createView(), s = new Screen();
  let release;
  const pending = new Promise(resolve => { release=resolve; });
  v.draw(s,h(Form,null,h(Input,{name:'code',validate:() => pending})));
  const result = v.dispatch(save);
  await assert.rejects(v.dispatch(save),/progress/);
  release(123);
  await assert.rejects(result,/validation error/);
  assert.equal(await v.dispatch({name:'tab'}),true);
});
