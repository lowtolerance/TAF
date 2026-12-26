import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Button,Column,createElement as h,runView,useState} from '@lowtolerance/taf';
import {assertCleanCapture,captureApp} from '@lowtolerance/taf/testing';
import {measure} from '@lowtolerance/taf/term/measure';
import {inspectionLines,wrap} from '../../examples/studio/inspect.js';

function Cue({active}) {
  const [count,set] = useState(0);
  return h(Button,{onActivate:()=>set(count+1)},active?'Next cue':'Reset');
}

function app(ui) {
  return runView(ui,()=>h(Column,{w:20,h:5},
    h(Cue,{active:true,privateText:'HIDDEN'}),h(Cue,{active:false})),{
    debugValues:{Cue:{props:['active','privateText'],state:[0]}},
  });
}

for (const profile of ['ansi','web']) {
  test('Studio follows focus through a routed action and profiles '+profile,async ()=>{
    const capture = await captureApp(app,{profile,cols:40,rows:14,debug:true,reducedMotion:true,
      steps:[{key:'enter'},{key:'tab'}]});
    assertCleanCapture(capture);
    const {diagnostics,lifecycle,debug,inspector,semantics} = capture;
    const before = structuredClone({debug,inspector,semantics});
    const tree = inspectionLines(capture,'tree',36).join('\n');
    assert.match(tree,/Focus 2 of 2\n> button Reset/);
    assert.match(tree,/Cue  20x1 at 0,0\s+useState\s+props.active = true\s+state\[0\] = 1/);
    assert.match(tree,/Cue  20x1 at 0,1\s+useState\s+props.active = false\s+state\[0\] = 0/);
    assert.match(tree,/> \[2\] button Reset/);
    assert.doesNotMatch(tree,/privateText|HIDDEN/);
    const events = inspectionLines(capture,'trace',100).join('\n');
    assert.match(events,/s1 f1 +input enter.*route activate button Cue.*s1 f2 +frame.*input tab.*route focus button Cue focus 2/s);
    assert.deepEqual([...events.matchAll(/^#(\d+)/gm)].map(m=>Number(m[1])),debug.events.map(e=>e.seq));
    const stats = inspectionLines(capture,'stats',36).join('\n');
    assert.ok(stats.includes('Draw '+debug.frame.durationMs+' ms'));
    assert.ok(stats.includes('Budget '+debug.frame.budgetMs+' ms'));
    assert.ok(stats.includes(profile==='web'?debug.transport.cells+' cells  /':debug.transport.bytes+' bytes  /'));
    assert.match(stats,/MOTION +\/ +reduced/);
    assert.match(stats,/Teardown settled/);
    assert.deepEqual({debug,inspector,semantics},before);
    // A live preview has no end-of-capture timing or cleanup report.
    const live = inspectionLines({debug,inspector,semantics,profile},'stats',80).join('\n');
    assert.match(live,/Queue peak/);
    assert.doesNotMatch(live,/Teardown|flush max|undefined/);
    assert.equal(diagnostics.flushes,debug.frames);
    assert.equal(lifecycle.transportListeners,0);
  });
}

test('Studio reports eviction and retains the event order from the SDK ring',async ()=>{
  const capture = await captureApp(app,{debug:true,steps:Array.from({length:18},()=>({key:'tab'}))});
  const {events,dropped} = capture.debug;
  assert.ok(dropped>0);
  const lines = inspectionLines(capture,'trace',36);
  assert.equal(lines[1],dropped+' earlier events discarded');
  assert.deepEqual(lines.flatMap(line=>line.match(/^#(\d+)/)?.[1] ?? []),events.map(e=>String(e.seq)));
});

test('Studio wraps graphemes, masks protected controls and caps the scrollback',()=>{
  assert.deepEqual([...wrap('select Next cue',8)],['select','Next cue']);
  assert.deepEqual([...wrap('開e\u0301界',3)],['開e\u0301','界']);
  assert.deepEqual([...wrap('界',1)],['?']);
  const items = [{role:'input',masked:true,focused:true,label:'PRIVATE',value:'HIDDEN'},
    ...Array(100).fill({role:'text',label:'\x1b[0m\x07\r\n\u009b\u202e'+'界'.repeat(190)})];
  const lines = inspectionLines({semantics:items},'tree',36);
  assert.equal(lines.length,512);
  assert.match(lines.at(-1),/omitted/);
  assert.match(lines[0],/protected/);
  for (const line of lines) {
    assert.doesNotMatch(line,/[\p{Cc}\p{Bidi_Control}]|PRIVATE|HIDDEN/u);
    assert.ok(measure(line,{encoding:'utf8',width:'grapheme'}).reduce((n,r)=>n+r.cells,0)<=36);
  }
});
