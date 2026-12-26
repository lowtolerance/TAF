import test from 'node:test';
import assert from 'node:assert/strict';
import { runApp } from '@lowtolerance/taf/runtime';
import { TerminalSession } from '@lowtolerance/taf/session';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import guide from './app.js';

function visit(t,cols,rows,mouse) {
  const wire = new MemoryTransport({cells:true,cols,rows});
  const session = new TerminalSession(wire,{mouse});
  const result = runApp(session,guide);
  t.after(async () => {
    session.close();
    await result.catch(() => {});
  });
  const key = name => wire.send(name.length === 1 ? {name:'char',ch:name} : {name});
  const pointer = (action,col,revision) => wire.send({kind:'pointer',action,col,row:6,
    revision,button:0,ctrl:false,alt:false,shift:false,deltaRows:0});
  return {wire,result,key,pointer};
}

test('two guide sessions keep independent pages and keyboard/drag sizes', {timeout:5000}, async t => {
  const left = visit(t,40,16,false), right = visit(t,80,25,true);
  const frame = right.wire.take().at(-1);
  assert.ok(frame.pointerDrag);
  assert.equal(left.wire.take().at(-1).pointerRevision,undefined);
  for (const key of ['down','right','right','enter','tab','left','q']) left.key(key);
  for (const [action,col] of [['press',24],['move',27],['release',31]])
    right.pointer(action,col,frame.pointerRevision);
  right.key('q');
  assert.deepEqual(await left.result,{page:'hello',size:18});
  assert.deepEqual(await right.result,{page:'welcome',size:31});
  assert.ok(left.wire.take().some(f => f.ch.join('').includes('Counter.jsx')));
  assert.ok(right.wire.take().some(f => f.ch.join('').includes('Index 31  /  48 Page')));
});

test('cancel a drag and invoke the view menu with the keyboard', {timeout:5000}, async t => {
  const {wire,key,pointer,result} = visit(t,132,43,true);
  const {pointerRevision} = wire.take().at(-1);
  pointer('press',24,pointerRevision);
  pointer('move',31,pointerRevision);
  key('escape');
  pointer('release',31,pointerRevision);
  for (const keyName of ['f10','right','n','q']) key(keyName);
  assert.deepEqual(await result,{page:'welcome',size:14});
  const frames = wire.take();
  assert.ok(frames.some(f => f.ch.join('').includes('Esc cancels')));
  assert.ok(frames.some(f => f.ch.join('').includes('Narrow index') && !f.pointerDrag));
  assert.ok(frames.some(f => f.ch.join('').includes('Index 14  /  117 Page') && f.pointerDrag));
});
