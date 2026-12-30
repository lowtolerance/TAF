import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as turn} from 'node:timers/promises';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import spectator from '../../examples/spectator/app.js';

test('mail keeps the draft during a live PiP update and fullscreen round trip',async t=>{
  t.mock.timers.enable({apis:['setInterval']});
  const terminal = new MemoryTransport({cols:40,rows:16,cells:true});
  const session = new TerminalSession(terminal);
  const done = runApp(session,spectator);
  let frame;
  async function read(name) {
    if (name) terminal.send(name.length===1?{name:'char',ch:name}:{name});
    await turn();
    await turn();
    for (const update of terminal.take()) frame=update.ch.join('');
    return frame;
  }
  try {
    const first = await read();
    assert.match(first,/Lee is racing/);
    assert.doesNotMatch(first,/Race \/ PiP/);
    assert.match(await read('p'),/Race \/ PiP/);
    await read('e');
    await read('p');
    assert.match(await read('f'),/pf/);
    t.mock.timers.tick(500);
    const live = await read();
    assert.match(live,/Lee \.>/);
    assert.match(live,/editing/);
    await read('escape');
    const full = await read('f');
    assert.match(full,/Circuit \/ Full view/);
    assert.doesNotMatch(full,/pf/);
    assert.match(await read('p'),/pf/);
    assert.doesNotMatch(await read('escape'),/Race \/ PiP/);
    await read('q');
    await done;
    t.mock.timers.tick(5000);
    await turn();
    assert.equal(session.reading,false);
    assert.deepEqual(terminal.take(),[]);
  } finally {
    session.close();
    await done.catch(()=>{});
  }
});
