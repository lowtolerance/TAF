import {openLocalSession} from '@lowtolerance/taf/term/client';
import { TerminalSession, Disconnected } from '@lowtolerance/taf/session';
import { runApp } from '@lowtolerance/taf/runtime';
import { stdioTransport } from '@lowtolerance/taf/transport/stdio';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';

const { atlas } = process.argv.includes('--jsx')
  ? await import('./atlas-jsx/pilot.js')
  : await import('./signal-atlas.js');

if (process.argv.includes('--check')) {
  const { default: assert } = await import('node:assert/strict');
  const transport = new MemoryTransport({ cells: true });
  const session = new TerminalSession(transport);
  try {
    const result = runApp(session, atlas);
    for (const key of ['down', 'enter', 'enter', 'q']) {
      transport.send(key === 'q' ? { name: 'char', ch: key } : { name: key });
    }
    assert.deepEqual(await result, [1]);
    console.log('Signal Atlas saved the second station and returned successfully.');
  } finally {
    session.close();
  }
} else {
  const terminal = stdioTransport();
  try {
    await runApp(await openLocalSession(terminal,{detect:process.argv.slice(2).includes('--detect')}), atlas);
  } catch (err) {
    if (!(err instanceof Disconnected)) throw err;
  } finally {
    terminal.close();
  }
}
