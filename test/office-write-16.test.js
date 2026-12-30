import test from 'node:test';
import assert from 'node:assert/strict';
import { assertCleanCapture, recordApp } from '@lowtolerance/taf/testing';
import { decodeCP437, encodeCP437 } from '@lowtolerance/taf/term/cp437';
import office from '../examples/office/app.js';
import { themeFor } from '../examples/office/theme.js';
import { Write } from '../examples/office/write.js';

const make = (text, app = {}, name = 'plan.md') => new Write({
  prefs:{},colors:kind => themeFor('night',kind),...app,
},{name,text});
const lines = screen => Array.from({length:screen.rows},(_,i) => screen.ch.slice(i*screen.cols,(i+1)*screen.cols).join(''));
const command = (doc, label) => doc.commands().find(item => item.label === label).run();

test('Write keeps selection but hides the caret in a reference pane', () => {
  const doc = make('Draft');
  doc.rich.move({b:0,o:2},true);
  const active = doc.paint(44,9), {x,y} = doc.text;
  doc.app.reference = true;
  const passive = doc.paint(44,9);
  assert.equal(active.get(x,y).bg,passive.get(x,y).bg);
  assert.notEqual(active.get(x+2,y).bg,passive.get(x+2,y).bg);
  assert.ok(doc.rich.range);
});

test('Write jumps by block across duplicate headings and checklist rows without changing source', async () => {
  const text = '# Chapter\r\n\r\n- [x] Printed\r\n- [ ] Verify\r\n\r\n## Chapter\r\n\r\n- [ ] Sign\r\n';
  const doc = make(text,{pick:({items}) => items.find(item => item.detail === 'Heading 2')});
  const page = lines(doc.paint(110,23));
  assert.ok(page.some(row => row.includes('1/3 done')));
  assert.ok(page.some(row => /█+░+/.test(row)));
  const row = page.findIndex(line => line.slice(0,doc.side).includes('Verify'));
  assert.ok(row >= 0);
  doc.pointer({action:'click',col:3,row});
  assert.equal(doc.rich.caret.b,2);
  await doc.key({name:'f4'});
  assert.equal(doc.rich.caret.b,3);
  command(doc,'Next open task');
  assert.equal(doc.rich.caret.b,4);
  command(doc,'Next open task');
  assert.equal(doc.rich.caret.b,2);
  command(doc,'Check or uncheck item');
  assert.equal(doc.stats.done,2);
  assert.equal(doc.undo(),true);
  assert.equal(doc.stats.done,1);
  assert.equal(doc.serialize(),text);
  assert.equal(doc.dirty,false);
  assert.equal(doc.redo(),true);
  assert.equal(doc.stats.done,2);
});

test('Write counts visible words and characters, keeps a tab-local goal and respects cancellation', async () => {
  let goal = '250', dialog;
  const doc = make('[One](https://example.com/three) **two**\n\n- [x] Café\n',{
    choose:options => { dialog = options; return 'goal'; },
    ask:({check}) => {
      assert.ok(check({goal:'-3'}));
      assert.ok(check({goal:'1.5'}));
      assert.equal(check({goal:''}),undefined);
      return goal === null ? undefined : {goal};
    },
  });
  assert.equal(doc.stats.words,3);
  doc.rich.selectAll();
  assert.equal(doc.status(),'3 words selected');
  await command(doc,'Document statistics');
  assert.match(dialog.message,/Selected.*3 words\n11 characters selected/);
  doc.rich.move({b:0,o:1});
  doc.rich.move({b:0,o:3},true);
  assert.equal(doc.status(),'1 word selected');
  doc.rich.move({b:0,o:0});
  assert.equal(doc.status(),'3 / 250 words');
  assert.ok(lines(doc.paint(110,23)).some(row => row.includes('Word goal')));
  assert.equal(doc.dirty,false);
  assert.equal(make('New').goal,undefined);
  goal = null;
  await command(doc,'Edit word goal');
  assert.equal(doc.goal,250);
  goal = '';
  await command(doc,'Edit word goal');
  assert.equal(doc.goal,undefined);
  assert.doesNotMatch(doc.describe(),/example|Café/);
});

test('Write focus keeps the caret visible through reflow, preserves selection and accepts undo in plain text', async () => {
  const text = 'A few words '.repeat(200)+'tail';
  const doc = make(text,{},'notes.txt');
  doc.rich.move({b:0,o:Infinity});
  doc.paint(125,32);
  await doc.key({name:'f7'});
  assert.equal(doc.focusMode,true);
  assert.ok(lines(doc.paint(44,9)).some(row => row.includes('tail')));
  await doc.key({name:'left',shift:true});
  await doc.key({name:'f7'});
  assert.ok(doc.rich.range);
  assert.equal(doc.side,0);
  assert.ok(lines(doc.paint(125,32)).some(row => row.includes('tail')));
  await doc.key({name:'char',ch:'X'});
  assert.match(doc.serialize(),/taiX$/);
  assert.equal(doc.undo(),true);
  assert.equal(doc.serialize(),text);
  assert.equal(doc.dirty,false);
});

test('Write invalidates cached chart glyphs on encoding changes and the whole CP437 task marker toggles', () => {
  const text = 'Start\n\n- [ ] Task\n\n```chart\ntype: line\nA,1\nB,4\nC,2\n```\n';
  const doc = make(text);
  assert.match(lines(doc.paint(80,25)).join(''),/[\u2800-\u28ff]/);
  doc.app.encoding = 'cp437';
  const classic = lines(doc.paint(80,25));
  assert.doesNotMatch(decodeCP437(encodeCP437(classic.join(''))),/\?/);
  const row = classic.findIndex(line => line.includes('[ ] Task'));
  assert.ok(row >= 0);
  doc.pointer({action:'click',row:row+1,col:classic[row].indexOf(']')});
  assert.equal(doc.dirty,false);
  doc.pointer({action:'click',row,col:classic[row].indexOf(']')});
  assert.equal(doc.stats.done,1);
  assert.ok(lines(doc.paint(80,25)).some(line => line.includes('[x] Task')));
  doc.undo();
  assert.equal(doc.serialize(),text);
});

test('Write can search the outline and enter focus from the smallest supported Office window', async () => {
  for (const profile of ['web','ansi']) {
    const {capture} = await recordApp(office,{profile,cols:44,rows:12,inspect:true,steps:[
      {key:'down'},{key:'down'},{key:'enter'},{key:'f4'},{text:'confirm'},{key:'enter'},
      {key:'f7'},{resize:[110,28]},
    ]});
    assertCleanCapture(capture);
    assert.match(capture.text,/Confirm the last six stalls/);
    assert.doesNotMatch(capture.text,/Outline|Checklist|Ctrl\+K commands/);
    assert.ok(capture.semantics.some(item => /focus mode.*Open task/.test(item.label)));
    if (profile === 'ansi') {
      const wire = decodeCP437(Buffer.from(capture.wireBase64,'base64')).replace(/\x1b\[[\d;]*m/g,'');
      assert.match(wire,/\[ \] Confirm the last six stalls/);
      assert.match(wire,/\[x\] Insurance/);
    }
  }
});

test('Write selection statistics lead into a live goal and the focus footer exits by touch', async () => {
  const {capture} = await recordApp(office,{profile:'web',cols:44,rows:12,steps:[
    {key:'enter'},{text:'One two'},{key:'ctrl-a'},{key:'f3'},{key:'right'},{key:'enter'},
    {text:'100'},{key:'enter'},{key:'right'},{key:'f7'},{text:' three'},{tap:[4,11]},
  ]});
  assertCleanCapture(capture);
  assert.match(capture.text,/One two three/);
  assert.match(capture.text,/3 \/ 100 words/);
  assert.doesNotMatch(capture.text,/Exit focus/);
});
