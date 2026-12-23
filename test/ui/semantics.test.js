import test from 'node:test';
import assert from 'node:assert/strict';
import {createView,createElement as h} from '@lowtolerance/taf';
import {Screen} from '@lowtolerance/taf/term/screen';
import {renderPlain,createAnnouncer} from '@lowtolerance/taf/ui/semantics';
test('on-demand reading order, focus, hidden controls, masked text and modal isolation',()=>{
  const v = createView(), s = new Screen(40,10);
  const fields = h('column',{},
    h('input',{password:true,value:'secret',accessibleLabel:'Password'}),
    h('checkbox',{checked:true},'Stay\x1b'),
    h('button',{disabled:true},'Forgot'),
    h('button',{},'Submit'));
  v.draw(s,fields);
  const items = v.describe();
  assert.equal(JSON.stringify(items).includes('secret'),false);
  assert.equal(renderPlain(items),'> input Password protected\ncheckbox Stay? checked\nbutton Forgot disabled\nbutton Submit');
  assert.deepEqual(items[1].actions,['toggle']);
  v.next();
  assert.equal(v.describe()[1].focused,true);
  v.draw(s,[fields,h('box',{id:'top',modal:true},h('button',{},'Continue'))]);
  assert.equal(renderPlain(v.describe()),'> button Continue');
});
test('read-only fields expose their text without offering an edit action',()=>{
  const v = createView();
  v.draw(new Screen(40,12),h('column',{},
    h('input',{readOnly:true,value:'Title'}),
    h('editor',{readOnly:true,value:'Body'}),
    h('input',{value:'Draft'})));
  assert.deepEqual(v.describe().map(({value,actions})=>[value,actions]),
    [['Title',[]],['Body',[]],['Draft',['edit']]]);
});
test('announcements coalesce without disclosing edits or repeating decorative frames',()=>{
  let time = 0;
  const v = createView(), s = new Screen(30,10);
  const tell = createAnnouncer({now:()=>time});
  function change(text){
    v.draw(s,[h('input',{value:'draft'}),h('status',{y:1},text)]);
    return tell(v.describe());
  }
  assert.equal(change('One'),'status One');
  assert.equal(change('Two'),'');
  time = 500;
  assert.equal(change('Three'),'status Three');
  time = 1300;
  assert.equal(change('Three'),'');
});

test('summary errors, named errors and announcements never echo protected validator input',async()=>{
  const view = createView(), screen = new Screen(32,8);
  let errors;
  const tree = h('form',{messages:{protectedError:'Check entry'},onInvalid:e=>{errors=e.errors;}},
    h('input',{name:'pass',value:'private',password:true,validate:text=>'Invalid '+text}),
    h('formError'),h('formError',{name:'pass'}));
  view.draw(screen,tree);
  await view.dispatch({name:'enter'});
  view.draw(screen,tree);
  assert.equal(errors.pass,'Check entry');
  const report = createAnnouncer()(view.describe());
  assert.equal(report,'formError Check entry\nformError Check entry');
  assert.doesNotMatch(screen.ch.join('')+JSON.stringify(view.describe()),/private/);
});
test('a custom surface supplies text on demand, without reading canvas cells',()=>{
  const v = createView(), s = new Screen(10,4);
  let reads = 0;
  v.draw(s,h('surface',{frame:new Screen(3,3),describe:()=>{reads++; return 'Exit north\x1b';}}));
  assert.equal(reads,0);
  assert.equal(renderPlain(v.describe()),'surface Exit north?');
  assert.equal(reads,1);
});
