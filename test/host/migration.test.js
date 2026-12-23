import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { createAppRegistry, runApp } from '@lowtolerance/taf/runtime';
import { TerminalSession } from '@lowtolerance/taf/session';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';

function generation(schema) {
  return {
    schema, start:() => ({keys:[]}), save:state => state.keys,
    validate:s => Array.isArray(s.keys),
    restore(keys, from) { return {keys, from}; },
    async step(ui, state) {
      const key = await ui.key();
      if (key.name==='enter') return {done:true, value:{...state, schema, id:ui.services.id}};
      state.keys.push(key.name);
      return {checkpoint:true};
    },
  };
}

test('one live application migrates after typeahead, with the same session and grants',async t=>{
  const events=[], retired=[];
  const registry=createAppRegistry({onEvent:e=>events.push(e)});
  const app=registry.register('list',generation(1),{policy:'resume',dispose:g=>retired.push(g.schema)});
  const wire=new MemoryTransport({cells:true}), session=new TerminalSession(wire);
  t.after(()=>{session.close();registry.close();});
  const task=runApp(session,app.app,{id:23});
  app.stage(generation(2));
  assert.deepEqual(registry.inspect(),[{name:'list',active:1,version:1,pending:true}]);
  app.commit();
  wire.send({name:'up'}); wire.send({name:'left'});
  await turn();
  assert.deepEqual(retired,[1]);
  wire.send({name:'right'}); wire.send({name:'enter'});
  assert.deepEqual(await task,{keys:['up','left','right'],schema:2,from:1,id:23});
  assert.equal(app.active,0);
  assert.deepEqual(events.map(e=>e.type),['published','migrated']);
  assert.equal(session.queue.length,0);
});

test('masked child, pending reads and disconnect never hand off the suspended parent',async t=>{
  const registry=createAppRegistry();
  const wire=new MemoryTransport({cells:true}), session=new TerminalSession(wire);
  t.after(()=>{session.close();registry.close();});
  const app=registry.register('menu',generation(1),{policy:'resume'});
  const task=runApp(session,async ui=>{
    const handle=app.open(ui,{signal:ui.signal,canMigrate:()=>ui.canCheckpoint});
    app.stage(generation(2)); app.commit();
    await ui.push(async child=>{
      assert.equal(handle.checkpoint(ui),false);
      await child.key();
    });
    const key=ui.key();
    assert.equal(handle.checkpoint(ui),false);
    await key;
    assert.equal(handle.checkpoint(ui),true);
    await ui.key();
  });
  wire.send({name:'enter'});
  await turn();
  wire.send({name:'up'});
  await turn();
  assert.equal(app.active,1);
  session.close();
  await assert.rejects(task);
  assert.equal(app.active,0);
});

test('failed restore keeps old state, reports once per generation and cleans both scopes',()=>{
  const errors=[], released=[];
  const registry=createAppRegistry({maxBytes:64});
  const app=registry.register('list',generation(1),{policy:'resume',onError:e=>errors.push(e)});
  const a=app.open(null,{canMigrate:()=>true});
  const b=app.open(null,{canMigrate:()=>true});
  a.state.keys.push('left');
  const original=a.signal;
  app.stage({...generation(2), restore(keys,from,ctx,signal) {
    signal.addEventListener('abort',()=>released.push(from));
    keys.push('down');
    if (!ctx) throw Error('incompatible');
    return {keys};
  }});
  app.commit();
  assert.equal(a.checkpoint(false),false);
  assert.equal(a.checkpoint(true),false);
  assert.deepEqual(a.state.keys,['left']);
  assert.equal(errors.length,1);
  assert.equal(original.aborted,false);
  assert.deepEqual(released,[1]);
  assert.equal(b.checkpoint(true),true);
  assert.deepEqual(b.state.keys,['down']);
  app.stage(generation(3)); app.commit();
  assert.equal(a.checkpoint(),true);
  assert.equal(original.aborted,true);
  assert.equal(a.state.from,1);
  assert.equal(b.version,2);
  registry.close();
  assert.equal(b.checkpoint(),false);
  a.close(); b.close(); b.close();
  assert.deepEqual(released,[1,1]);
  assert.equal(app.active,0);
});

test('invalid exports, oversized UTF-8, rejected validation and drain policy fail closed',()=>{
  for (const data of [()=>{}, {get x(){throw Error('accessor');}}, new Date(), '🚀'.repeat(8),
    [Symbol()], {secret:undefined}, Infinity, Promise.resolve(null)]) {
    let restored=false;
    const registry=createAppRegistry({maxBytes:16});
    const app=registry.register('test',{...generation(1),save:()=>data},{policy:'resume'});
    const a=app.open(null,{canMigrate:()=>true});
    app.stage({...generation(2),restore(){restored=true;return {keys:[]};}});app.commit();
    assert.equal(a.checkpoint(),false);
    assert.equal(restored,false);
    assert.equal(a.version,1);
    a.close(); registry.close();
  }
  const registry=createAppRegistry();
  for (const policy of ['drain','resume']) {
    const app=registry.register(policy,generation(1),{policy});
    const a=app.open(null,{canMigrate:()=>true});
    app.stage({...generation(2),validate:()=>false});app.commit();
    assert.equal(a.checkpoint(),false);
    assert.equal(a.version,1);
    app.stage(generation(3));app.commit();
    assert.equal(a.checkpoint(),policy==='resume');
    a.close();
  }
  registry.close();
});

test('a raw transfer owns the session until release and the next checkpoint',async t=>{
  const registry=createAppRegistry();
  const session=new TerminalSession(new MemoryTransport());
  t.after(()=>{session.close();registry.close();});
  const app=registry.register('menu',generation(1),{policy:'resume'});
  await runApp(session,async ui=>{
    const handle=app.open(ui,{canMigrate:()=>ui.canCheckpoint});
    app.stage(generation(2));app.commit();
    const stream=session.openRaw(()=>{});
    try { assert.equal(handle.checkpoint(ui),false); }
    finally { await stream.close(); }
    assert.equal(handle.checkpoint(ui),true);
    handle.close();
  });
});
