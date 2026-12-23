import test from 'node:test';
import assert from 'node:assert/strict';
import { createPanels, panelTree } from '@lowtolerance/taf/ui/panels';
import { draw, Row, createElement as h } from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';

const friends = {id:'f', label:'Friends', lines:['Finch'], actions:[{id:'join',key:'j',label:'Join'}]};
const news = {id:'n', label:'News', lines:['Hello']};
const delta = {changesOnly:true};

test('independent command scopes and focus cycle', () => {
  const group = createPanels([friends,{...news,actions:[{id:'jump',key:'J',label:'Jump'}]}]);
  assert.equal(group.command('J'),'join');
  group.next();
  assert.equal(group.command('j'),'jump');
  group.toggle('n');
  assert.equal(group.command('j'),undefined);
  assert.equal(group.focused,'n');
  group.next();
  assert.equal(group.focused,'f');
  assert.throws(()=>group.focus('missing'));
  assert.equal(group.focused,'f');
});

test('plain changes coalesce and collapsed data stays hidden until expanded', () => {
  const group = createPanels([friends,news]);
  assert.equal(group.plain(),'> Friends\nFinch\nJ Join\n  News\nHello');
  group.toggle('f');
  assert.equal(group.plain(delta),'> Friends (collapsed)');
  group.update('f',{lines:['Offline']});
  assert.deepEqual(group.snapshot()[0].lines,[]);
  assert.equal(group.plain(delta),'');
  group.toggle('f');
  assert.equal(group.plain(delta),'> Friends\nOffline\nJ Join');
  group.update('n',{lines:['One']});
  group.update('n',{lines:['Two\x1b[2J\n']});
  assert.equal(group.plain(delta),'  News\nTwo?[2J?');
  assert.equal(group.plain(delta),'');
});

test('visual panels share semantic content and clip within neighboring slots', () => {
  const group = createPanels([friends,news]);
  const s = new Screen(30,4);
  const paint = () => draw(s,h(Row,null,group.snapshot().map(p=>panelTree(p,{w:15,h:4}))));
  paint();
  assert.match(s.ch.join(''),/Finch/);
  assert.match(s.ch.join(''),/J Join/);
  group.plain();
  group.update('f',{lines:['x'.repeat(80)]});
  paint();
  assert.match(s.ch.join(''),/Hello/);
  assert.match(group.plain(delta),/xxxx/);
  group.toggle('f');
  paint();
  assert.doesNotMatch(s.ch.join(''),/J Join|xxxx/);
});

test('bad edits are atomic and caller objects cannot change registered commands', () => {
  const action = {...friends.actions[0]};
  const group = createPanels([{...friends,actions:[action]}]);
  action.key = 'x';
  assert.throws(()=>createPanels([friends,friends]));
  assert.throws(()=>createPanels([{...friends,id:'@home'}]),/cannot start with @/);
  assert.throws(()=>group.update('f',{id:'x'}));
  assert.throws(()=>group.update('f',{actions:[action,{...action,id:'other',key:'X'}]}));
  assert.throws(()=>group.update('f',{label:'bad\nlabel'}));
  assert.equal(group.command('j'),'join');
  assert.equal(group.command('x'),undefined);
});

test('hidden regions relinquish command focus and reannounce once on return',()=>{
  const group = createPanels([friends,news]);
  group.plain();
  group.setVisible('f',false);
  assert.equal(group.focused,'n');
  assert.equal(group.command('j'),undefined);
  assert.deepEqual(group.snapshot().map(p=>p.id),['n']);
  assert.throws(()=>group.focus('f'));
  assert.throws(()=>group.setVisible('n',false));
  group.next();
  assert.equal(group.plain(delta),'> News\nHello');
  group.update('f',{lines:['Returned']});
  assert.equal(group.plain(delta),'');
  group.setVisible('f',true);
  assert.match(group.plain(delta),/Returned/);
  assert.equal(group.plain(delta),'');
  group.next();
  assert.equal(group.command('j'),'join');
});
