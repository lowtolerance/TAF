import assert from 'node:assert/strict';
import { createLiveResource, runApp } from '@lowtolerance/taf/runtime';
import { TerminalSession } from '@lowtolerance/taf/session';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';

const retired: string[] = [];
const resource = createLiveResource('old', {
  prepare: (label, signal) => ({label, signal}),
  dispose(value) {
    assert.ok(value.signal.aborted);
    retired.push(value.label);
  },
});
const lease = resource.acquire();
try {
  resource.stage('new');
  assert.equal(resource.current.label, 'old');
  assert.ok(resource.commit());
  assert.equal(resource.current.label, 'new');
  assert.equal(lease.value.label, 'old');
  assert.equal(lease.value.signal.aborted, false);
  assert.deepEqual(retired, []);
} finally {
  lease.release();
  lease.release();
  resource.close();
}
assert.deepEqual(retired, ['old','new']);

const session = new TerminalSession(new MemoryTransport({cells:true}));
try {
  await runApp(session, async ui => {
    assert.equal(ui.canCheckpoint, true);
    session.post({name:'enter'});
    assert.equal(ui.canCheckpoint, false);
    assert.equal((await ui.key()).name, 'enter');
    await ui.push(async child => {
      assert.equal(ui.canCheckpoint, false);
      assert.equal(child.canCheckpoint, true);
    });
    assert.equal(ui.canCheckpoint, true);
  });
} finally { session.close(); }
