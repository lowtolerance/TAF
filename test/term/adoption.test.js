import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as turn} from 'node:timers/promises';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {openLocalSession,clientDiagnostics,capabilitiesFor} from '@lowtolerance/taf/term/client';
import {runApp} from '@lowtolerance/taf/runtime';
import {wrap} from '../../examples/studio/inspect.js';

function local(profile='modern') {
  return Object.assign(new MemoryTransport({caps:makeCaps(profile)}),{kind:'stdio',interactive:true});
}

test('shared stdio launch is passive by default, rejects remote use and honors forced profiles',async t=>{
  await assert.rejects(openLocalSession(new MemoryTransport(),{detect:true}),TypeError);
  const w=local('ansi');
  await assert.rejects(openLocalSession(w,{detect:true,plain:true}));
  const s=await openLocalSession(w,{mouse:'legacy'});
  t.after(()=>s.close());
  assert.equal(w.take().length,0);
  await runApp(s,async ui=>{
    const caps=ui.capabilities;
    assert.deepEqual(caps,capabilitiesFor(ui));
    assert.ok(Object.isFrozen(caps));
    assert.equal(caps.encoding,'cp437');
    assert.ok(caps.pointer && !caps.drag);
    assert.equal(caps.maxFPS,5);
    assert.ok(caps.audio.effects);
    w.resize(96,30);
    assert.equal(caps.cols,80);
    assert.equal(ui.capabilities.cols,96);
    await ui.push(child=>{
      assert.equal(child.capabilities.audio.supported,false);
      assert.equal(child.capabilities.client,undefined);
      assert.throws(()=>ui.capabilities,/suspended/);
    });
  },{audio:{supported:true,supports:()=>true}});
});

test('shared launch negotiates graphics once, preserves typeahead and respects mouse none',async t=>{
  const w=local();
  const ready=openLocalSession(w,{detect:true,mouse:'none'});
  await turn();
  const da='\x1b[?62;4c';
  assert.equal(Buffer.concat(w.take()).toString(),'\x1b[c');
  w.send('q'+da);
  await turn();
  w.take();
  w.send('\x1b[6;18;9t\x1b[?1006;2$y'+da);
  const s=await ready;
  t.after(()=>s.close());
  assert.equal(w.listenerCount('data'),1);
  assert.equal((await s.key()).ch,'q');
  const caps=clientDiagnostics(s).effective;
  assert.equal(caps.graphics,'sixel');
  assert.equal(caps.pointer,false);
  assert.equal(caps.drag,false);
});

test('Studio wraps by displayed glyphs for both character sets',()=>{
  assert.deepEqual([...wrap('界ab',2,'cp437')],['?a','b']);
  assert.deepEqual([...wrap('界ab',2,'utf8')],['界','ab']);
});
