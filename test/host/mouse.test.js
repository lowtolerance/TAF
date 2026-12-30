import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { EventEmitter } from 'node:events';
import { setImmediate as turn } from 'node:timers/promises';
import test from 'node:test';
import { createElement as h, runView } from '@lowtolerance/taf';
import { runApp } from '@lowtolerance/taf/runtime';
import { TerminalSession, Disconnected } from '@lowtolerance/taf/session';
import { makeCaps } from '@lowtolerance/taf/term/caps';
import { Screen } from '@lowtolerance/taf/term/screen';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { stdioTransport } from '@lowtolerance/taf/transport/stdio';
import { checklist } from '../../examples/checklist/app.js';

const enable = '\x1b[?1006h\x1b[?1000h', disable = '\x1b[?1000l\x1b[?1006l';
const enableDrag = '\x1b[?1006h\x1b[?1002h', disableDrag = '\x1b[?1002l\x1b[?1006l';
const press = '\x1b[<0;1;1M', release = '\x1b[<0;1;1m';
const sample = (revision, action = 'press', col = 0, row = 0) => ({
  kind:'pointer', revision, action, col, row, button:0, deltaRows:0,
  shift:false, ctrl:false, alt:false,
});
function pair(t, options = {}, settings = {}) {
  const wire = new MemoryTransport({capacity:64,...options});
  const session = new TerminalSession(wire,{mouse:true,...settings});
  t.after(()=>session.close());
  const output = () => Buffer.concat(wire.take()).toString();
  return {wire,session,output};
}
const button = ({exit}) => h('button',{onActivate:()=>exit('done')},'OK');

test('SGR and classic byte clients click the same local surface cell, with Enter on every host', async t => {
  // Both wire formats below address screen cell (6,3) in zero-based coordinates.
  const legacy = code => Buffer.of(27,91,77,32+code,33+6,33+3);
  for (const [mouse,bytes] of [
    ['sgr',Buffer.from('\x1b[<0;7;4M\x1b[<0;7;4m')],
    ['legacy',Buffer.concat([legacy(0),legacy(3)])],
    [false,Buffer.alloc(0)],
  ]) {
    const {session,wire} = pair(t,{}, {mouse});
    const events = [], frame = new Screen(4,2);
    const result = runApp(session,ui => runView(ui,({exit}) => h('surface',{
      id:'map', x:4, y:2, frame:frame.snapshot(), focusable:true,
      onPointer:e => { events.push([e.action,e.col,e.row]); },
      onKey:({key}) => { if (key.name === 'enter') exit(events); },
    }),{pointer:true}));
    for (const byte of bytes) wire.send(Buffer.of(byte));
    wire.send('\r');
    assert.deepEqual(await result,mouse ? [['click',2,1]] : []);
  }
});

test('host and view must both opt in, with a keyboard fallback on unknown terminals', async t => {
  for (const [mouse,pointer] of [[false,true],['none',true],['sgr',false]]) {
    const {wire,session,output} = pair(t,{caps:makeCaps('ansi')},{mouse});
    const result = runApp(session,ui=>runView(ui,button,{pointer}));
    wire.send('\r');
    assert.equal(await result,'done');
    assert.doesNotMatch(output(),/\?100[06]/);
  }
  const wire = new MemoryTransport();
  assert.throws(()=>new TerminalSession(wire,{mouse:'guess'}),/protocol/);
  assert.throws(()=>new TerminalSession(wire,{mouse:'sgr',createDecoder(){}}),/built-in/);
  const session = new TerminalSession(wire);
  t.after(()=>session.close());
  await runApp(session,ui=>assert.equal(ui.openPointer(),undefined));
});

test('one bounded queue preserves keys, clicks, wheel and host posts without widening key()', async t => {
  const {wire,session,output} = pair(t,{caps:makeCaps('modern',{mouse:'sgr'})},{mouse:undefined});
  await runApp(session,async ui=>{
    const reader = ui.openPointer();
    reader.flush(7);
    assert.equal(ui.canCheckpoint,false);
    assert.ok(output().startsWith(enable));
    assert.throws(()=>ui.openPointer(),/already in use/);
    await assert.rejects(ui.key(),/already in use/);
    assert.throws(()=>reader.flush(-1),/revision/);
    const pending = reader.read();
    await assert.rejects(reader.read(),/already in use/);
    for (const byte of Buffer.from('a'+press+release+'\x1b[<93;2;3M\x1b[B')) wire.send(Buffer.of(byte));
    const custom = {name:'pointer', x:5};
    session.post(custom);
    assert.deepEqual(await pending,{kind:'key',key:{name:'char',ch:'a'}});
    assert.deepEqual(await reader.read(),sample(7));
    assert.deepEqual(await reader.read(),sample(7,'release'));
    assert.deepEqual(await reader.read(),{...sample(7,'wheel',1,2),
      button:null,deltaRows:1,ctrl:true,alt:true,shift:true});
    assert.deepEqual(await reader.read(),{kind:'key',key:{name:'down'}});
    assert.equal((await reader.read()).key,custom);
    assert.equal(await reader.read(0),null);
    wire.send(press+'b');
    reader.close();
    assert.equal(output(),disable);
    assert.equal((await ui.key()).ch,'b');
    assert.equal(ui.canCheckpoint,true);
    wire.send(release+'c');
    assert.equal((await ui.key()).ch,'c');
    assert.equal(session.queue.length,0);
  });
});

test('a changed or unpresented layout rejects stale clicks but preserves keyboard typeahead', async t => {
  const {wire,session} = pair(t,{cells:true,capacity:1});
  await runApp(session,async ui=>{
    const reader = ui.openPointer();
    reader.flush(1);
    wire.send(sample(1));
    wire.send({name:'left'});
    reader.flush(2); // blocked, still showing the old grid
    wire.send(sample(1,'release'));
    wire.send(sample(2));
    assert.equal(session.queue.length,1);
    assert.equal(wire.take()[0].pointerRevision,1);
    const {pointerRevision:revision} = wire.take()[0];
    assert.equal(revision,2);
    const actual = {...sample(revision),name:'escape',extra:'ignore'};
    for (const bad of [{col:80},{row:-1},{row:25},{action:'drag'},{shift:'yes'},{revision:1}])
      wire.send({...actual,...bad});
    wire.send(actual);
    actual.col = 8;
    assert.deepEqual(await reader.read(),{kind:'key',key:{name:'left'}});
    assert.deepEqual(await reader.read(),sample(2));
    const pending = reader.read();
    wire.send(sample(revision,'release'));
    wire.resize(70,25);
    assert.equal(await pending,null);
    assert.equal((await reader.read()).key.name,'resize');
    reader.flush(2);
    assert.notEqual(wire.take()[0].pointerRevision,revision);
    assert.equal(session.queue.length,0);
  });
});

test('SGR motion follows the active frame and resets on mode change, child, transfer and exit', async t => {
  const {wire,session,output} = pair(t);
  const move = '\x1b[<32;2;3M';
  await runApp(session,async ui=>{
    const reader = ui.openPointer();
    reader.flush(1);
    assert.ok(output().startsWith(enable));
    wire.send(move);
    assert.equal(session.queue.length,0);
    reader.flush(1,{drag:true});
    assert.equal(output(),disable+enableDrag);
    wire.send(press+move+release);
    assert.deepEqual(await reader.read(),sample(1));
    assert.deepEqual(await reader.read(),sample(1,'move',1,2));
    assert.deepEqual(await reader.read(),sample(1,'release'));
    reader.flush(2,{drag:true});
    assert.equal(output(),'');
    await ui.push(()=>assert.equal(output(),disableDrag));
    reader.flush(2,{drag:true});
    assert.ok(output().startsWith(enableDrag));
    await session.binary(io=>io.write(Buffer.from('payload')));
    assert.ok(output().startsWith(disableDrag+'payload'));
    reader.flush(2,{drag:true});
    assert.ok(output().startsWith(enableDrag));
    reader.flush(3);
    assert.equal(output(),disableDrag+enable);
    reader.flush(4,{drag:true});
    output();
  });
  assert.equal(output(),disableDrag);

  const classic = pair(t,{caps:makeCaps('ansi',{encoding:'cp437'})},{mouse:'legacy'});
  await runApp(classic.session,ui=>ui.openPointer().flush(1,{drag:true}));
  assert.doesNotMatch(classic.output(),/\?100[26]/);
});

test('motion is bounded under load and never displaces discrete reports or crosses keys', async t => {
  for (const maxKeys of [3,7]) {
    const {wire,session} = pair(t,{cells:true},{maxKeys,diagnostics:true});
    await runApp(session,async ui=>{
      const reader = ui.openPointer();
      reader.flush(1);
      const [first] = wire.take();
      assert.equal(first.pointerDrag,undefined);
      for (const action of ['move','cancel']) wire.send(sample(first.pointerRevision,action));
      assert.equal(session.queue.length,0);
      reader.flush(1,{drag:true});
      const [active] = wire.take();
      const token = active.pointerRevision;
      assert.equal(active.pointerDrag,true);
      assert.notEqual(token,first.pointerRevision);
      wire.send(sample(first.pointerRevision,'move'));
      wire.send({...sample(token,'move'),button:1});
      wire.send({...sample(token,'cancel'),deltaRows:1});
      assert.equal(session.queue.length,0);
      wire.send(sample(token));
      for (let col=0;col<2000;col++) wire.send(sample(token,'move',col%80,1));
      wire.send({name:'left'});
      for (let col=0;col<2000;col++) wire.send(sample(token,'move',col%80,2));
      wire.send(sample(token,'release',79,2));
      assert.equal(session.diagnostics.overflows,0);
      assert.deepEqual(await reader.read(),sample(1));
      if (maxKeys===7) {
        assert.deepEqual(await reader.read(),sample(1,'move',0,1));
        assert.deepEqual(await reader.read(),sample(1,'move',79,1));
      }
      assert.deepEqual(await reader.read(),{kind:'key',key:{name:'left'}});
      if (maxKeys===7) {
        assert.deepEqual(await reader.read(),sample(1,'move',0,2));
        assert.deepEqual(await reader.read(),sample(1,'move',79,2));
      }
      assert.deepEqual(await reader.read(),sample(1,'release',79,2));
      assert.equal(session.queue.length,0);
      wire.send(sample(token,'cancel'));
      assert.deepEqual(await reader.read(),sample(1,'cancel'));
      reader.flush(1);
      wire.send(sample(token,'move'));
      assert.equal(session.queue.length,0);
    });
  }
});

test('SGR out-and-back drag in one packet does not become a click', async t => {
  const {wire,session,output} = pair(t,{},{maxKeys:4});
  const frame = new Screen(4,2), events = [];
  const done = runApp(session,ui => runView(ui,({exit}) => h('surface',{
    id:'strip',frame,focusable:true,
    onPointer:e=>events.push(e.action),
    onDrag:e=>events.push([e.action,e.col]),
    onKey:({key})=>{ if (key.ch==='q') exit(); },
  }),{pointer:true}));
  assert.ok(output().startsWith(enableDrag));
  wire.send(press+'\x1b[<32;2;1M\x1b[<32;3;1M\x1b[<32;1;1M'+release+'q');
  await done;
  assert.deepEqual(events,[['move',1],['move',0],['end',0]]);
  assert.ok(output().endsWith(disableDrag));
});

test('parent and confirmation use distinct hit maps, including across queued clicks', async t => {
  const {wire,session} = pair(t,{cells:true});
  const result = runApp(session,checklist);
  // A failed assertion closes the session during teardown; retain the original
  // result for the final assertion without creating an unhandled rejection.
  result.catch(()=>{});
  const latest = () => wire.take().at(-1);
  async function frameUntil(predicate) {
    const end = performance.now()+5000;
    while (performance.now()<end) {
      const frame = latest();
      if (frame && predicate(frame)) return frame;
      await turn();
    }
    assert.fail('Timed out waiting for a changed pointer frame');
  }
  function click(frame, text) {
    const index = frame.ch.join('').indexOf(text);
    assert.ok(index >= 0,text);
    for (const action of ['press','release'])
      wire.send(sample(frame.pointerRevision,action,index%frame.cols,Math.floor(index/frame.cols)));
  }
  const parent = latest();
  click(parent,'Delete');
  click(parent,'Toggle');
  const dialog = await frameUntil(frame=>frame.pointerRevision!==parent.pointerRevision &&
    frame.ch.join('').includes('Delete the selected task'));
  assert.notEqual(dialog.pointerRevision,parent.pointerRevision);
  assert.match(dialog.ch.join(''),/Delete the selected task/);
  click(parent,'Delete');
  click(dialog,'Cancel');
  const restored = await frameUntil(frame=>frame.pointerRevision!==dialog.pointerRevision &&
    !frame.ch.join('').includes('Delete the selected task'));
  assert.notEqual(restored.pointerRevision,dialog.pointerRevision);
  assert.notEqual(restored.pointerRevision,parent.pointerRevision);
  assert.doesNotMatch(restored.ch.join(''),/Delete the selected task/);
  click(restored,'Delete');
  const reopened = await frameUntil(frame=>frame.pointerRevision!==restored.pointerRevision &&
    frame.ch.join('').includes('Delete the selected task'));
  click(reopened,'OK');
  await frameUntil(frame=>frame.pointerRevision!==reopened.pointerRevision &&
    frame.ch.join('').includes(' / 3 complete'));
  wire.send({name:'escape'});
  const tasks = await result;
  assert.equal(tasks.length,3);
  assert.equal(tasks.some(task=>task.done),false);
});

test('keyboard child suspends tracking and old reports cannot activate the parent', async t => {
  const {wire,session,output} = pair(t);
  await runApp(session,async ui=>{
    const reader = ui.openPointer();
    reader.flush(1);
    output();
    wire.send(press+'x');
    await ui.push(async child=>{
      assert.equal(output(),disable);
      assert.throws(()=>reader.flush(1),/suspended/);
      wire.send(release+'y');
      assert.equal((await child.key()).ch,'x');
      assert.equal((await child.key()).ch,'y');
    });
    reader.flush(1);
    assert.ok(output().startsWith(enable));
    assert.equal(session.queue.length,0);
    // runApp releases a forgotten reader when the app returns.
  });
  assert.equal(output(),disable);
  wire.send('z');
  assert.equal((await session.key()).ch,'z');
});

test('raw, openRaw and binary transfers reset reporting before bytes and resume on redraw', async t => {
  const {wire,session,output} = pair(t);
  await runApp(session,async ui=>{
    const reader = ui.openPointer();
    for (const method of ['raw','openRaw','binary']) {
      reader.flush(4);
      assert.ok(output().startsWith(enable));
      wire.send(press.slice(0,5));
      let received;
      const listen = chunk=>{received=chunk;};
      const exchange = io=>{
        assert.throws(()=>reader.flush(4),/in use/);
        io.write(Buffer.from('payload'));
        wire.send(Buffer.from(press));
      };
      if (method==='openRaw') {
        const handle = session.openRaw(listen);
        exchange(handle);
        await handle.close();
      } else await session[method](io=>{io.onData(listen); exchange(io);});
      assert.equal(received.toString(),press);
      const sent = output();
      assert.ok(sent.startsWith(disable));
      assert.ok(sent.includes('payload'));
      assert.ok(!sent.includes(enable));
      wire.send('x');
      assert.equal((await reader.read()).key.ch,'x');
    }
  });
});

test('blocked writer drains the reset before any transfer data', async t => {
  const {wire,session,output} = pair(t,{capacity:1});
  await runApp(session,async ui=>{
    const reader = ui.openPointer();
    for (const drag of [false,true]) {
      reader.flush(1,{drag});
      const transfer = session.binary(io=>io.write(Buffer.from('bytes')));
      assert.equal(output(),drag ? enableDrag : enable);
      assert.equal(output(),drag ? disableDrag : disable);
      assert.equal(output(),'bytes');
      await transfer;
      assert.match(output(),/\x1b\[0m/);
    }
    reader.flush(2);
    assert.equal(output(),enable);
    output();
  });
  assert.equal(output(),disable);
});

test('disconnect, overflow and handler errors release the pointer reader', async t => {
  const {session,wire,output} = pair(t,{}, {maxKeys:2,diagnostics:true});
  const failing = runApp(session,ui=>runView(ui,()=>h('button',{
    onActivate(){throw Error('handler failed');},
  },'Fail'),{pointer:true}));
  wire.send(press+release);
  await assert.rejects(failing,/handler failed/);
  assert.ok(output().endsWith(disable));
  assert.equal(session.reading,false);
  const result = runApp(session,ui=>runView(ui,button,{pointer:true}));
  wire.send(press.repeat(5));
  await assert.rejects(result,Disconnected);
  assert.equal(session.diagnostics.overflows,1);
  assert.equal(session.diagnostics.queueDepth,0);
  assert.equal(session.reading,false);
});

test('Ctrl+C on a local TTY turns mouse reporting off before leaving the alternate screen', async () => {
  const input = new PassThrough();
  const writes = [];
  Object.assign(input,{isTTY:true,setRawMode(){}});
  const output = Object.assign(new EventEmitter(),{
    isTTY:true, writable:true,
    write(chunk) { writes.push(chunk.toString()); return true; },
  });
  const session = new TerminalSession(stdioTransport({input,output}),{mouse:'sgr'});
  const result = runApp(session,ui=>runView(ui,button,{pointer:true}));
  assert.ok(writes.join('').includes(enable));
  writes.length = 0;
  input.write('\x03');
  await assert.rejects(result,Disconnected);
  assert.ok(writes.join('').startsWith(disable+'\x1b[0m\x1b[?25h\x1b[?1049l'));
});

test('local Ctrl+C resets both tracking modes if a switch is still blocked', async () => {
  for (const drag of [false,true]) {
    const input = Object.assign(new PassThrough(),{isTTY:true,setRawMode(){}});
    const writes = [];
    const output = Object.assign(new EventEmitter(),{
      isTTY:true, writable:true,
      write(chunk) { writes.push(chunk.toString()); return writes.length === 1; },
    });
    const session = new TerminalSession(stdioTransport({input,output}),{mouse:'sgr'});
    await assert.rejects(runApp(session,ui=>{
      const reader = ui.openPointer();
      reader.flush(1,{drag});
      reader.flush(2,{drag:!drag});
      input.write('\x03');
    }),Disconnected);
    assert.deepEqual(writes,[
      '\x1b[?1049h', drag ? enableDrag : enable,
      '\x1b[?1002l'+disable,'\x1b[0m\x1b[?25h\x1b[?1049l',
    ]);
  }
});

test('128 keys interspersed with clicks survive coalesced redraws in exact order', async t => {
  const {wire,session} = pair(t,{capacity:256});
  const expected = [], seen = [];
  const done = runApp(session,ui=>runView(ui,()=>h('button',{
    onActivate:()=>seen.push('click'),
  },'Test'),{
    pointer:true,coalesceFrames:true,maxKeysPerTurn:7,
    onKey({key},{exit}) { if (key.ch === '!') exit(); else seen.push(key.ch); },
  }));
  let batch = '';
  for (let i=0;i<128;i++) {
    const ch = String(i%10);
    expected.push(ch);
    batch += ch;
    if (!(i%4)) {
      expected.push('click');
      batch += press+release;
    }
  }
  wire.send(batch+'!');
  await done;
  assert.deepEqual(seen,expected);
  assert.equal(session.queue.length,0);
});

test('a decorative wipe cannot swallow the release of a stationary button in the same packet', async t => {
  const {wire,session} = pair(t);
  let now = 0, clicks = 0;
  const done = runApp(session,ui => runView(ui,ctx=> {
    if (!ctx.motion.get('intro')) ctx.motion.play({id:'intro',tracks:[
      {target:'rule',transition:'wipe',durationMs:200},
    ]});
    return h('column',null,
      h('button',{onActivate:()=>clicks++},'Next'),
      h('text',{id:'rule'},'---------------------'));
  },{pointer:true, now:()=>now, onKey({key},ctx){if (key.ch==='q') ctx.exit();}}));
  now = 100;
  wire.send(press+release+'q');
  await done;
  assert.equal(clicks,1);
});
