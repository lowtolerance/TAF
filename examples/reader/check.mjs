import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {runApp} from '@lowtolerance/taf/runtime';
import reader from './app.js';

test('read a post by menu and by shortcut, then leave the app',async()=>{
  const terminal = new MemoryTransport({cells:true,cols:32,rows:12});
  const session = new TerminalSession(terminal);
  const done = runApp(session,reader);
  // Reading resumes after the handler, redraw and any fairness yield.
  async function read() {
    for (let i=0; i<64 && (!session.reading || session.queue.length); i++) await turn();
    assert.ok(session.reading && !session.queue.length,'App did not return to input');
    const frame = terminal.take().at(-1);
    assert.ok(frame,'Expected an updated screen');
    return frame.ch.join('');
  }
  try {
    assert.match(await read(),/Print swap/);
    terminal.send({name:'enter'});
    assert.match(await read(),/Apple harvest/);
    terminal.send({name:'char',ch:'p'});
    assert.doesNotMatch(await read(),/Community board/);
    terminal.send({name:'char',ch:'n'});
    assert.match(await read(),/Radio workshop/);
    terminal.resize(20,8);
    assert.match(await read(),/Resize/);
    terminal.send({name:'char',ch:'n'});
    assert.match(await read(),/Resize/);
    terminal.send({name:'char',ch:'q',ctrl:true});
    assert.match(await read(),/Resize/);
    terminal.resize(32,12);
    const restored = await read();
    assert.match(restored,/Radio workshop/);
    assert.doesNotMatch(restored,/Community board/);
    terminal.send({name:'char',ch:'q'});
    assert.equal(await done,2);
    assert.equal(session.reading,false);
  } finally {
    session.close();
    await done.catch(()=>{});
  }
});
