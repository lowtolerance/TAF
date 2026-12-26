import assert from 'node:assert/strict';
import test from 'node:test';
import xterm from '@xterm/headless';
import {createElement as h,runView} from '@lowtolerance/taf';
import {captureApp,createTestClock} from '@lowtolerance/taf/testing';
import {decodeCP437} from '@lowtolerance/taf/term/cp437';
import {rgb} from '@lowtolerance/taf/term/screen';

function counter(ui) {
  let count = 0;
  return runView(ui,({exit}) => h('box',{title:'Tester'}, h('column',{},
    h('text',{},'Count '+count),
    h('button',{onActivate:() => count++},'Add'),
    h('button',{onActivate:() => exit(count)},'Quit'))),{pointer:true});
}

test('three concurrent callers replay real virtual and byte input, pointer and resize',async () => {
  const results = await Promise.all(['ansi','modern','web'].map((profile,i) =>
    captureApp(counter,{profile,steps:[
      {resize:[30,8]}, {click:[13,2]}, ...Array(i).fill({key:'enter'}), {key:'tab'}, {key:'enter'},
    ]})));
  for (const [i,r] of results.entries()) {
    assert.equal(r.result,i+1);
    assert.equal(r.exited,true);
    assert.deepEqual([r.cols,r.rows],[30,8]);
    assert.equal(r.text.split('\n').length,8);
    assert.match(r.text,new RegExp('Count '+(i+1)));
    assert.equal(r.semantics.find(s => s.focused).label,'Quit');
    assert.equal(r.diagnostics.overflows,0);
    assert.equal(r.diagnostics.queueDepth,0);
    assert.equal(r.wireBase64 === '',r.profile==='web');
    assert.deepEqual(JSON.parse(JSON.stringify(r.frame)),r.frame);
    assert.equal(r.frame.fg.length,240);
  }
});

test('byte capture separates logical colors and glyphs from CP437/16-color fallback',async () => {
  const app = ui => {
    ui.screen.put(0,0,'┌é✓',{fg:rgb(255,128,0)});
    ui.screen.showCursor(2,1);
    ui.flush();
    ui.screen.clear(); // Unflushed changes cannot leak into the presented frame.
    ui.screen.hideCursor();
  };
  const ansi = await captureApp(app,{profile:'ansi'});
  const classic = Buffer.from(ansi.wireBase64,'base64');
  assert.equal(classic.includes(Buffer.from([0xda,0x82,0xfb])),true);
  assert.doesNotMatch(decodeCP437(classic),/38;[25];/);
  const modern = await captureApp(app,{profile:'modern'});
  assert.match(Buffer.from(modern.wireBase64,'base64').toString(),/38;2;255;128;0m┌é✓/);
  const web = await captureApp(app);
  assert.deepEqual(web.frame,ansi.frame);
  assert.deepEqual(web.frame,modern.frame);
  assert.deepEqual(web.frame.cursor,{x:2,y:1,visible:true});
  assert.equal(web.frame.fg[0],rgb(255,128,0));
  assert.ok(web.text.startsWith('┌é✓'));
});

test('plain sessions expose semantic output without ANSI or pointer control',async () => {
  const capture = await captureApp(counter,{profile:'ansi',plain:true,steps:[{key:'enter'}]});
  assert.match(capture.text,/Count 1/);
  assert.doesNotMatch(capture.text,/\x1b/);
  assert.equal(capture.exited,false);
  assert.equal(capture.result,undefined);
});

test('CP437 transcript replays the final increment in an independent terminal parser',async t => {
  const options = {profile:'ansi',cols:30,rows:8,steps:[{key:'enter'},{key:'enter'}]};
  const first = await captureApp(counter,options);
  const second = await captureApp(counter,options);
  assert.equal(first.wireBase64,second.wireBase64);
  const term = new xterm.Terminal({cols:30,rows:8,allowProposedApi:true});
  t.after(() => term.dispose());
  await new Promise(done => term.write(decodeCP437(Buffer.from(first.wireBase64,'base64')),done));
  const row = y => term.buffer.active.getLine(y).translateToString(true);
  assert.ok(row(0).startsWith('┌─ Tester'));
  assert.equal(row(1),first.text.split('\n')[1]);
  assert.match(row(1),/Count 2/);
  assert.match(row(2),/\[ Add \]/);
});

test('per-session input clocks expire pending reads, handle ESC and clear on disconnect',async () => {
  const clock = createTestClock();
  const app = async ui => {
    assert.equal(await ui.key(30),null);
    assert.equal(ui.services.now(),30);
    const input = [];
    for (let i=0;i<5;i++) input.push(await ui.key());
    return input;
  };
  const {result} = await captureApp(app,{profile:'ansi',clock,services:{now:clock.now},
    steps:[{advance:29},{advance:1},{text:'éB'},{key:'left'},{key:'f12'},{key:'escape'}]});
  assert.deepEqual(result,[{name:'char',ch:'é'},{name:'char',ch:'B'},{name:'left'},{name:'f12'},{name:'escape'}]);
  assert.equal(clock.pending,0);
  let stopped = false;
  const waiting = await captureApp(async ui => {
    try { await ui.key(500); }
    finally { stopped = ui.signal.aborted; }
  },{clock});
  assert.equal(waiting.exited,false);
  assert.ok(stopped);
  assert.equal(clock.pending,0);
});

test('invalid and unused steps, app faults, teardown faults and timeouts fail loudly',async () => {
  const key = ui => ui.key();
  for (const step of [{key:'unknown'},{key:'enter',text:'a'},{text:'\x1b'},{click:[-1,0]},
    {resize:[300,121]},{advance:-1}]) {
    await assert.rejects(captureApp(counter,{steps:[step]}));
  }
  await assert.rejects(captureApp(key,{steps:[{key:'a'},{key:'b'}]}),/before step 2/);
  await assert.rejects(captureApp(key,{profile:'ansi',steps:[{click:[0,0]}]}),/pointer-enabled/);
  await assert.rejects(captureApp(() => { throw Error('startup failed'); }),/startup failed/);
  await assert.rejects(captureApp(async ui => {
    try { await ui.key(); } finally { throw Error('cleanup failed'); }
  }),/cleanup failed/);
  let signal;
  await assert.rejects(captureApp(async ui => {
    signal = ui.signal;
    await new Promise(() => {});
  },{timeoutMs:20}),/timed out/);
  assert.equal(signal.aborted,true);
});
