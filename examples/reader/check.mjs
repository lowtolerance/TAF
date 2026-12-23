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
  const read = ()=>terminal.take().at(-1).ch.join('');
  try {
    assert.match(read(),/Print swap/);
    terminal.send({name:'enter'});
    await turn();
    assert.match(read(),/Apple harvest/);
    terminal.send({name:'char',ch:'p'});
    await turn();
    assert.doesNotMatch(read(),/Community board/);
    terminal.send({name:'char',ch:'n'});
    await turn();
    assert.match(read(),/Radio workshop/);
    terminal.send({name:'char',ch:'q'});
    assert.equal(await done,2);
    assert.equal(session.reading,false);
  } finally {
    session.close();
    await done.catch(()=>{});
  }
});
