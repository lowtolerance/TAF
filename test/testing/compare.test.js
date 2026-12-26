import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement as h,runView,Timeline} from '@lowtolerance/taf';
import {BOLD} from '@lowtolerance/taf/term/screen';
import {captureApp,snapshotCapture,diffSnapshots,assertSnapshot,assertAccessible} from '@lowtolerance/taf/testing';

const size = {cols:30,rows:7};
const spec = {id:'cue',loop:true,tracks:[{target:'go',property:'x',from:0,to:3,durationMs:1000}]};
const menu = ui=>runView(ui,()=>h(Timeline,{spec},h('column',{},
  h('text',{},'Songs'),h('button',{id:'go'},'Go'),h('button',{},'Back'),
  h('button',{disabled:true},'Wait'))),{motion:{mode:'reduced'},now:()=>0});

test('detached JSON goldens compare logical ANSI, modern and web output and omit diagnostics',async()=>{
  const web = await captureApp(menu,{...size,inspect:true});
  const expected = snapshotCapture({...web,result:1n,semantics:web.semantics.map(s=>({...s,group:undefined}))});
  const saved = JSON.parse(JSON.stringify(expected));
  web.frame.cursor.x++;
  web.frame.ch[0] = '?';
  assert.deepEqual(expected,saved);
  assert.equal('wireBase64' in saved,false);
  assert.equal('diagnostics' in saved,false);
  for (const profile of ['ansi','modern','web']) {
    const capture = await captureApp(menu,{...size,profile});
    assertSnapshot(saved,snapshotCapture(capture));
  }
  const tab = snapshotCapture(await captureApp(menu,{...size,steps:[{key:'tab'}]}));
  assert.throws(()=>assertSnapshot(saved,tab,{limit:1}),error=>{
    assert.equal(error.code,'TAF_SNAPSHOT');
    assert.equal(error.diff.changedSemantics,2);
    assert.deepEqual(error.diff.semanticIndices,[1]);
    assert.equal(error.diff.cells.length,1);
    assert.ok(error.diff.changedCells>1);
    return true;
  });
});

test('differences preserve wide cells, detect style and cursor changes and align resizes by coordinates',async()=>{
  const draw = changed=>ui=>{
    ui.screen.put(0,0,'界');
    ui.screen.set(1,1,'a',changed ? 2 : 3,changed ? 4 : 5,changed ? BOLD : 0);
    if (changed) ui.screen.showCursor(1,1);
    ui.flush();
  };
  const before = snapshotCapture(await captureApp(draw(false),{cols:3,rows:3}));
  const after = snapshotCapture(await captureApp(draw(true),{cols:4,rows:3}));
  assert.equal(before.runs[1][1],'');
  const diff = diffSnapshots(before,after);
  assert.equal(diff.equal,false);
  assert.equal(diff.changedCells,4);
  assert.deepEqual(diff.size,{expected:{cols:3,rows:3},actual:{cols:4,rows:3}});
  assert.deepEqual(diff.cells[1],{col:1,row:1,expected:{ch:'a',fg:3,bg:5,at:0},actual:{ch:'a',fg:2,bg:4,at:BOLD}});
  assert.equal(diff.cells[0].expected,null);
  assert.deepEqual(diff.cursor.actual,{x:1,y:1,visible:true});
  assert.equal(diffSnapshots(after,before).cells[0].actual,null);
  const cursorOnly = diffSnapshots(before,{...before,cursor:after.cursor});
  assert.equal(cursorOnly.changedCells,0);
  assert.equal(cursorOnly.equal,false);
});

test('plain wire comparisons locate a byte-only change and distinguish missing output',async()=>{
  const plain = await captureApp(menu,{...size,profile:'ansi',plain:true});
  const expected = snapshotCapture(plain,{wire:true});
  const bytes = Buffer.from(expected.wireBase64,'base64');
  assert.match(bytes.toString(),/Songs/);
  bytes[2] ^= 1;
  const actual = {...expected,wireBase64:bytes.toString('base64')};
  const diff = diffSnapshots(expected,actual);
  assert.deepEqual(diff.wire,{offset:2,expectedBytes:bytes.length,actualBytes:bytes.length});
  assert.equal(diff.changedCells,0);
  assert.equal(diff.changedSemantics,0);
  assert.throws(()=>assertSnapshot(expected,actual),/wire changed at byte 2/);
  assert.equal(diffSnapshots(expected,snapshotCapture(plain)).wire.actualBytes,null);
});

test('invalid fixture dimensions, run counts, wire bytes and diff limits fail early',async()=>{
  const blank = snapshotCapture(await captureApp(ui=>ui.flush()));
  assert.deepEqual(blank.runs,[[2000,' ',-1,-1,0]]);
  for (const patch of [{schema:2},{cols:1e8},{runs:[]},{runs:[[1e8,' ',0,0,0]]},{wireBase64:'LL!*'},
    {cursor:{x:80,y:0,visible:true}},{runs:[[2000,'a'.repeat(1025),0,0,0]]},{semantics:[{}]},
    {semantics:[{role:'input',label:'Name',actions:[],focused:true,disabled:false,value:'private'}]}])
    assert.throws(()=>diffSnapshots({...blank,...patch},blank),TypeError);
  for (const limit of [0,129,NaN]) assert.throws(()=>diffSnapshots(blank,blank,{limit}),RangeError);
});

test('semantic assertions check focus, labels, enabled actions and observed reduced motion',async()=>{
  const capture = await captureApp(menu,{...size,inspect:true,steps:[{key:'tab'}]});
  assertAccessible(capture,{focus:'Back',labels:['Songs','Wait'],actions:['Go','Back'],motion:'reduced'});
  assert.throws(()=>assertAccessible(capture,{focus:'Go',labels:['Other'],actions:['Wait'],motion:'off'}),error=>{
    assert.equal(error.code,'TAF_ACCESSIBILITY');
    assert.deepEqual(error.issues.map(i=>i.rule),['focus','label','action','motion']);
    return true;
  });
  assert.throws(()=>assertAccessible({...capture,inspector:undefined},{motion:'reduced'}),/motion/);
  assert.throws(()=>assertAccessible(capture,{action:'Wait'}),TypeError);
  const unnamed = await captureApp(ui=>runView(ui,()=>h('input',{value:'draft'})));
  assert.throws(()=>assertAccessible(unnamed),/unnamed-control/);
  assert.throws(()=>assertAccessible({semantics:[]}),/missing-semantics/);
  const text = await captureApp(ui=>runView(ui,()=>h('text',{},'No actions')));
  assertAccessible(text,{focus:null,labels:['No actions']});
});
