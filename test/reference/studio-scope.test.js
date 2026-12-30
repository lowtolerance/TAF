import assert from 'node:assert/strict';
import test from 'node:test';
import {runApp,scopeApplication} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';

test('revoking a mounted application releases its child reader without cancelling its siblings',async t=>{
  const wire=new MemoryTransport({cells:true});
  const session=new TerminalSession(wire);
  t.after(()=>session.close());
  const first=new AbortController(), second=new AbortController();
  const original=ui=>ui.push(child=>child.key());
  const wrapped=scopeApplication(scopeApplication(original,first.signal),second.signal);
  assert.throws(()=>scopeApplication(original,{}),TypeError);
  const parent=runApp(session,async ui=>{
    await assert.rejects(ui.push(wrapped),{name:'AbortError'});
    await assert.rejects(ui.push(wrapped),{name:'AbortError'});
    assert.equal(session.reading,false);
    return ui.push(original);
  });
  assert.equal(session.reading,true);
  first.abort();
  wire.send({name:'enter'});
  assert.deepEqual(await parent,{name:'enter'});
  assert.equal(session.reading,false);
  assert.equal(second.signal.aborted,false);
  assert.equal(session.closed,false);
});
