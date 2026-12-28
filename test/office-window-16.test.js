import test from 'node:test';
import assert from 'node:assert/strict';
import { captureApp, assertAccessible, assertCleanCapture } from '@lowtolerance/taf/testing';
import { decodeCP437 } from '@lowtolerance/taf/term/cp437';
import office from '../examples/office/app.js';

const keys = (...names) => names.map(key=>({key}));
async function run(steps,options={}) {
  const result = await captureApp(office,{profile:'web',cols:120,rows:30,inspect:true,mouse:true,steps,...options});
  assertCleanCapture(result);
  assertAccessible(result);
  return result;
}
const start = [...keys('1'),{text:'Report'},...keys('ctrl-n','2','f9')];
const width = capture => capture.text.split('\n').find(line=>line.includes('╬'))?.indexOf('╬');

for (const profile of ['ansi','modern','web']) {
  test('Office keeps the active editor and width through split, compact mode and focus on '+profile,async()=>{
    const compact = [...start,...keys('f10','shift-left','escape','7','enter','up','ctrl-c'),
      {resize:[44,12]},...keys('f6','ctrl-v')];
    const small = await run(compact,{profile});
    assert.match(small.text,/Report7/);
    assert.equal(width(small),undefined);
    const expanded = await run([...compact,{resize:[120,30]},...keys('f7','f7')],{profile});
    assert.match(expanded.text,/Report7/);
    assert.equal(width(expanded),55);
    assert.match(expanded.text,/F10 Resize/);
    if (profile === 'ansi') {
      const wire = decodeCP437(Buffer.from(expanded.wireBase64,'base64'));
      assert.match(wire,/╬/);
      assert.doesNotMatch(wire,/\x1b\[[0-9;]*(?:38|48);(?:2|5);/);
    }
  });
}

test('A divider drag and a tap on the other sheet move focus without editing it',async()=>{
  const captured = await run([...start,{drag:[[60,7],[64,7],[70,7]]},{tap:[84,3]},{text:'!'}]);
  assert.equal(width(captured),70);
  assert.match(captured.text,/Report!/);
  assert.match(captured.text,/Write\s+Focus/);
  const closed = await run([...start,...keys('ctrl-w')]);
  assert.equal(width(closed),undefined);
  assert.match(closed.text,/Report/);
  assert.doesNotMatch(closed.text,/Untitled.grid/);
});

test('Split picker can create a second editor and can be cancelled',async()=>{
  const pick = keys('1','f9');
  assert.equal(width(await run([...pick,{key:'escape'}])),undefined);
  const side = await run([...pick,...keys('down','enter')]);
  assert.equal(width(side),60);
  assert.match(side.text,/Untitled.grid/);
  assert.match(side.text,/Write\s+Focus/);
});

test('Home reads the folder once per visit, refreshes on request and shows unsaved tabs',async()=>{
  let reads = 0;
  const files = {prefs:()=>({}),list:()=>[{name:'version'+(++reads)+'.md',kind:'write',path:'x',time:0}]};
  const home = await run([...keys('right','left','down','up','f5','1','X','ctrl-n')],{services:{files}});
  assert.equal(reads,3);
  assert.match(home.text,/Open documents/);
  assert.match(home.text,/Untitled.md\s+Unsaved/);
  assert.match(home.text,/version3.md/);
  assert.match(home.text,/Samples to try/);
});

test('Session-only previews reopen saved documents after closing a tab without crossing sessions',async()=>{
  const save = [{key:'1'},{text:'Local draft'},...keys('ctrl-s','enter','ctrl-w')];
  const home = await run(save);
  assert.match(home.text,/Saved this session/);
  assert.match(home.text,/Untitled.md/);
  const reopened = await run([...save,...keys('ctrl-o','enter')]);
  assert.match(reopened.text,/Local draft/);
  assert.doesNotMatch((await run([])).text,/Untitled.md|Local draft/);
});

test('A failed Save As keeps the original name and unsaved text available for recovery',async()=>{
  let rescued;
  const files = {prefs:()=>({}),list:()=>[],resolve:x=>x,exists:()=>false,
    write() { throw Error('No space left'); },rescue(name,path,text) { rescued = {name,path,text}; }};
  const result = await run([{key:'1'},{text:'Draft'},...keys('ctrl-s',...Array(11).fill('backspace')),
    {text:'other.txt'},{key:'enter'}],{services:{files}});
  assert.match(result.text,/No space left/);
  assert.match(result.text,/Untitled.md \*/);
  assert.deepEqual(rescued,{name:'Untitled.md',path:undefined,text:'Draft\n'});
});

test('Save As respects explicit TSV and CSV conversion and leaves a sniffed CSV alone',async()=>{
  for (const [from,to,source,expected] of [
    ['a.csv','b.tsv','A,B\n','A\tB\n'],
    ['a.tsv','b.csv','A\tB\n','A,B\n'],
    ['a.csv','b.csv','A;B\n','A;B\n'],
  ]) {
    const writes = [];
    const files = {prefs:()=>({}),resolve:x=>x,label:x=>x,parent:()=>'',exists:p=>p===from,
      read:()=>source,changed:()=>false,write:(path,text)=>writes.push([path,text])};
    await run([{key:'ctrl-k'},{text:'Save as'},...keys('enter',...Array(from.length).fill('backspace')),
      {text:to},...keys('enter','ctrl-s')],{services:{files,open:[from]}});
    assert.deepEqual(writes,[[to,expected],[to,expected]]);
  }
});

test('Hangup rescues a partially entered CSV formula in a lossless workbook',async()=>{
  let rescued;
  const files = {prefs:()=>({}),label:x=>x,exists:()=>true,read:()=>'Old\n',
    rescue(name,path,text) { rescued={name,path,text}; }};
  await run([{text:'=1+2'}],{services:{files,open:['report.csv']}});
  assert.equal(rescued.path,'report.csv');
  assert.equal(rescued.name,'report.grid');
  assert.equal(JSON.parse(rescued.text).sheets[0].cells.A1,'=1+2');
});

test('Grid drafts stay in the original cell across Go to, Find, Select all and pane switches',async()=>{
  for (const jump of [keys('ctrl-g','B','1','enter'),keys('ctrl-f',...'target','escape'),keys('ctrl-a')]) {
    let saved;
    const files = {prefs:()=>({}),exists:()=>true,label:x=>x,read:path=>path==='a.csv' ? 'original,target\n' : 'Report',
      changed:()=>false,write:(path,text)=>{ saved = text; }};
    await run([{key:'f9'},{text:'draft'},...jump,...keys('f6','f6','ctrl-s')],{services:{files,open:['a.csv','b.md']}});
    assert.equal(saved,'draft,target\n');
  }
});
