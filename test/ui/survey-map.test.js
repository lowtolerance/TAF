import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { runApp } from '@lowtolerance/taf/runtime';
import { TerminalSession } from '@lowtolerance/taf/session';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import survey from '../../examples/surface/app.js';

function start(t, mouse) {
  const wire = new MemoryTransport({cells:true});
  const session = new TerminalSession(wire,{mouse});
  const done = runApp(session,survey);
  t.after(async () => {
    session.close();
    await done.catch(() => {});
  });
  async function read() {
    // The bounded dispatcher can yield between any two keys under load.
    const deadline = performance.now()+4000;
    do { await turn(); } while (!session.reading && performance.now() < deadline);
    assert.ok(session.reading,'Survey did not finish dispatching input');
    const frame = wire.take().at(-1);
    return {...frame,text:frame.ch.join('')};
  }
  async function key(...names) {
    for (const name of names) wire.send({name});
    return read();
  }
  async function close() {
    wire.send({name:'escape'});
    await done;
    assert.equal(session.reading,false);
  }
  return {wire,read,key,close};
}

test('Survey allows keyboard-only exploration without changing the last selection', async t => {
  const {key,close} = start(t,false);
  assert.match((await key('up','left','enter')).text,/Selected \(0,0\) +Meadow/);
  const camp = await key('right','right','down');
  assert.match(camp.text,/Cursor +\(2,1\) +Pine Camp/);
  assert.match(camp.text,/Selected \(0,0\) +Meadow/);
  assert.match((await key('enter')).text,/Selected \(2,1\) +Pine Camp/);
  await close();
});

test('Survey shares the clicked cell with the keyboard and keeps local coordinates after resize', async t => {
  const {wire,read,key,close} = start(t,true);
  async function click(frame, symbol) {
    const index = frame.text.indexOf(symbol);
    assert.ok(index >= 0);
    assert.equal(index,frame.text.lastIndexOf(symbol));
    for (const action of ['press','release']) {
      wire.send({kind:'pointer',action,revision:frame.pointerRevision,button:0,deltaRows:0,
        col:index%frame.cols,row:Math.floor(index/frame.cols),shift:false,alt:false,ctrl:false});
    }
    return read();
  }
  const first = await read();
  assert.match(first.text,/Pick a cell/);
  assert.match((await click(first,'X')).text,/Selected \(8,3\) +Mill Bridge/);
  const trail = await key('right','enter');
  assert.match(trail.text,/Selected \(9,3\) +Trail/);
  assert.match(trail.text,/X@/);
  wire.resize(34,13);
  assert.match((await click(await read(),'D')).text,/Selected \(14,5\) +East Dock/);
  await close();
});
