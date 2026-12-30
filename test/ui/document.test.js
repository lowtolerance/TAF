import test from 'node:test';
import assert from 'node:assert/strict';
import {createDocument} from '@lowtolerance/taf/ui/document';

const profile = {encoding:'utf8',width:'grapheme'};
test('a saved source position survives reflow, combining marks and CP437 fallback',()=>{
  const blocks = [{id:'one',text:'e\u0301界👩‍💻 hello\r\nnext'},{id:'two',text:'hello'}];
  const doc = createDocument(blocks);
  const a = doc.find('hello');
  assert.deepEqual(doc.find('hello',a),{id:'two',offset:0});
  const page = doc.viewport({width:3,height:1,profile});
  assert.deepEqual(page.lines,[{id:'one',offset:0,text:'e\u0301界'}]);
  assert.deepEqual(page.next,{id:'one',offset:3});
  const opened = createDocument(blocks).viewport({width:6,height:2,anchor:page.next,profile});
  assert.deepEqual(opened.lines.map(l=>l.text),['e\u0301界👩‍💻 ','hello']);
  assert.equal(doc.viewport({width:12,height:1,anchor:a,profile:{...profile,encoding:'cp437'}})
    .lines[0].text,'é?? hello');
});
test('page through empty lines without splitting wide cells or executing controls',()=>{
  const doc = createDocument([{id:'one',text:'界\n\n\x1bA\n'},{id:'two',text:''}]);
  let anchor;
  const all = [];
  do {
    const {lines,next} = doc.viewport({width:1,height:1,profile,anchor});
    all.push(lines[0].text);
    anchor = next;
    assert.ok(all.length<10);
  } while (anchor);
  assert.deepEqual(all,['?','','?','A','','']);
  assert.throws(()=>doc.viewport({width:400,height:1,profile}));
  assert.throws(()=>doc.find('a',{id:'absent',offset:0}));
  assert.throws(()=>createDocument([{id:'big',text:'x'.repeat(8193)}]));
});
