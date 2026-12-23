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
