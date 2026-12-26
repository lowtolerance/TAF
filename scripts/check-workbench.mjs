// Short, deterministic isolation test. Uses simulated callers and clocks.
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { runApp } from '@lowtolerance/taf/runtime';
import { TerminalSession, Disconnected } from '@lowtolerance/taf/session';
import { makeCaps } from '@lowtolerance/taf/term/caps';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import workbench from '../examples/workbench/app.js';

function caller(i) {
  const cells = i % 2 === 0;
  const wire = new MemoryTransport({cells,caps:makeCaps(cells ? 'web' : 'ansi'),capacity:i%3 ? 16 : 1});
  const session = new TerminalSession(wire,{diagnostics:true});
  const intervals = new Set();
  let now = 0;
  const clock = {
    now:() => now,
    setInterval(fn) { intervals.add(fn); return fn; },
    clearInterval(fn) { assert.ok(intervals.delete(fn)); },
  };
  const done = runApp(session, ui => workbench(ui,clock));
  done.catch(() => {}); // Inspect rejection at the caller's exit below.
  const send = name => wire.send(cells
    ? name.length === 1 ? {name:'char',ch:name} : {name}
    : wire.caps.encode(({enter:'\r',escape:'\x1b'})[name] ?? name));
  function advance() {
    now = (i+1)*1000;
    for (const fn of intervals) fn();
  }
  return {session,wire,done,send,advance,intervals};
}

const callers = Array.from({length:200},(_,i) => caller(i));
async function settle() {
  for (let turn=0; turn<256; turn++) {
    await tick();
    if (callers.every(({session}) => session.reading && session.queue.length === 0)) return;
  }
  assert.fail('Not all views returned to their single input read');
}

try {
  for (const {send} of callers) {
    send('enter');
    send('r');
    send('a');
  }
  await settle();
  for (const {intervals,advance,wire} of callers) {
    assert.equal(intervals.size,1);
    wire.take();
    wire.resize(40,14);
    advance();
  }
  await settle();
  for (const [i,{session,wire,send}] of callers.entries()) {
    const text = session.screen.ch.join('');
    const seconds = String((i+1)%60).padStart(2,'0');
    assert.match(text,/Build +00:00:00.*Design .*Review +00:00:00/);
    assert.ok(text.includes('00:0'+Math.floor((i+1)/60)+':'+seconds));
    assert.equal(session.diagnostics.overflows,0);
    if (i%3 === 0) assert.ok(session.diagnostics.blockedWrites > 0);
    wire.take();
    send('enter'); // Focus stayed on Design after reordering.
    send('a');
  }
  await settle();
  for (const {session,intervals,send} of callers) {
    assert.equal(intervals.size,0);
    assert.match(session.screen.ch.join(''),/Design .*Resume/);
    send('enter');
  }
  await settle();
  await Promise.all(callers.map(async ({session,wire,send,intervals,done},i) => {
    assert.equal(intervals.size,1);
    if (i%4 < 2) {
      wire.close();
      await assert.rejects(done,Disconnected);
    } else {
      send('escape');
      await done;
      session.close();
    }
    assert.equal(intervals.size,0);
    assert.equal(session.reading,false);
    assert.equal(session.diagnostics.overflows,0);
    assert.deepEqual(wire.eventNames(),[]);
  }));
  console.log('Workbench passed 100 CP437 and 100 cell sessions, 100 exits and 100 disconnects.');
} finally {
  for (const {session} of callers) session.close();
  await Promise.allSettled(callers.map(({done})=>done));
}
