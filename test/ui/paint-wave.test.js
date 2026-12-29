import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {createElement as h, runView, Timeline} from '@lowtolerance/taf';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';

test('a wave of cosmetic timers yields to input and resumes every idle view', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const peers = [];
  t.after(async () => {
    for (const p of peers) p.session.close();
    await Promise.allSettled(peers.map(p => p.done));
  });
  for (let i=0; i<24; i++) {
    const wire = new MemoryTransport({cells:true, cols:40, rows:14});
    const session = new TerminalSession(wire);
    const peer = {session, wire, frames:0, seen:''};
    const spec = {id:'pulse', loop:true, tracks:[{target:'label', property:'fg',
      durationMs:900, from:2, to:14}]};
    peer.done = runApp(session, ui => runView(ui, () =>
      h(Timeline, {spec}, h('text', {id:'label'}, 'ready')), {
        onFrame() { peer.frames++; },
        onKey({key}) { peer.seen += key.ch; }
      }));
    peers.push(peer);
  }
  t.mock.timers.tick(200);
  await turn();
  const waiting = peers.filter(p => p.frames === 1);
  assert.ok(waiting.length > 1 && waiting.length < peers.length);
  const last = waiting.at(-1);
  last.wire.send({name:'char', ch:'z'});
  await turn();
  assert.equal(last.seen, 'z');
  for (let i=0; i<peers.length; i++) await turn();
  for (const peer of peers) assert.equal(peer.frames, 2);
});
