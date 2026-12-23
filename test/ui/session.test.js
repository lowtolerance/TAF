import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h, runView, confirm } from '@lowtolerance/taf';
import { runApp } from '@lowtolerance/taf/runtime';
import { TerminalSession, Disconnected } from '@lowtolerance/taf/session';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { makeCaps } from '@lowtolerance/taf/term/caps';
import { checklist } from '../../examples/checklist/app.js';

function host(t, options) {
  const transport = new MemoryTransport({cells:true,capacity:64,...options});
  const session = new TerminalSession(transport);
  t.after(() => session.close());
  return {session, transport};
}
const send = (transport,...keys) => {
  for (const key of keys) transport.send(typeof key === 'object' ? key :
    [...key].length === 1 ? {name:'char',ch:key} : {name:key});
};
const tick = () => new Promise(resolve => setImmediate(resolve));
async function settled(session) {
  for (let i=0; i<64; i++) {
    await tick();
    if (session.reading && !session.queue.length) return;
  }
  assert.fail('Session did not return to input');
}
const last = t => t.take().at(-1);

test('checklist: create, toggle, cancel and confirm a deletion through nested sessions', async t => {
  const {session,transport} = host(t);
  const done = runApp(session,checklist);
  assert.match(last(transport).ch.join(''), /1 \/ 4 complete/);
  send(transport,'down','enter','tab','down','enter');
  await settled(session);
  const dialog = last(transport).ch.join('');
  assert.match(dialog,/Delete the selected task/);
  assert.match(dialog,/2 \/ 4 complete/);
  assert.match(dialog,/Cancel/);
  send(transport,'escape','enter',{name:'tab',shift:true},'enter');
  await settled(session);
  const after = last(transport).ch.join('');
  assert.match(after,/1 \/ 3 complete/);
  assert.doesNotMatch(after,/Tune the receiver/);
  // The menu retained its selection and focus while each child had input.
  send(transport,'down','enter','N','e','w','enter','escape');
  const tasks = await done;
  assert.equal(tasks.length,4);
  assert.deepEqual(tasks.at(-1),{title:'New',done:false});
  assert.equal(session.reading,false);
  assert.equal(session.closed,false);
});

test('independent callers, live resize, backpressure and disconnect inside a modal', async t => {
  const a = host(t,{capacity:1}), b = host(t);
  const first = runApp(a.session,checklist), second = runApp(b.session,checklist);
  send(a.transport,'tab','tab','A','B');
  await settled(a.session);
  a.transport.resize(52,16);
  await settled(a.session);
  assert.equal(last(a.transport).cols,80); // drain accepts the latest pending frame
  const frame = last(a.transport);
  assert.equal(frame.cols,52);
  assert.equal(frame.cursor.visible,true);
  assert.match(frame.ch.join(''),/AB/);
  b.transport.resize(20,8);
  await settled(b.session);
  assert.match(last(b.transport).ch.join(''),/Resize/);
  b.transport.resize(80,24);
  await settled(b.session);
  assert.match(last(b.transport).ch.join(''),/Type a new task/);
  send(b.transport,'tab','down','enter');
  await settled(b.session);
  assert.match(last(b.transport).ch.join(''),/Cancel/);
  b.transport.close();
  await assert.rejects(second,Disconnected);
  assert.equal(b.session.reading,false);
  send(a.transport,'enter','escape');
  assert.equal((await first).at(-1).title,'AB');
});

test('a resize while a child has focus redraws the parent in the new dimensions', async t => {
  const {session,transport} = host(t);
  const sizes = [];
  const done = runApp(session,ui => runView(ui,({exit,cols}) =>
    h('input',{id:'prompt',placeholder:String(cols),onActivate:async ({value}) => {
      if (await confirm(ui,'Save?')) exit(value);
    }}), {onResize:ctx => { sizes.push(ctx.cols); }}));
  transport.resize(70,20);
  send(transport,'a','enter');
  await settled(session);
  transport.resize(40,12);
  await settled(session);
  assert.match(last(transport).ch.join(''),/Save\?/);
  send(transport,'enter'); // default Cancel
  await tick();
  const parent = last(transport);
  assert.equal(parent.cols,40);
  assert.deepEqual(parent.cursor,{visible:true,x:1,y:0});
  assert.equal(parent.ch[0],'a');
  send(transport,'b','enter','tab','enter');
  assert.equal(await done,'ab');
  assert.deepEqual(sizes,[70]);
});

test('byte transports run the same app with incremental Shift+Tab and CP437/UTF-8 output', async t => {
  for (const name of ['ansi','modern']) {
    const caps = makeCaps(name);
    const {session,transport} = host(t,{cells:false,caps});
    const done = runApp(session,ui => runView(ui,({exit}) => h('column',null,
      h('input',{id:'name'}),
      h('button',{id:'ok',onActivate:() => exit('ok')},'Accept'))));
    transport.send(caps.encode('é\x1b['));
    transport.send(caps.encode('Z\r'));
    assert.equal(await done,'ok');
    const bytes = Buffer.concat(transport.take());
    assert.ok(bytes.includes(caps.encode('é')));
    assert.ok(bytes.includes('Accept'));
  }
});

test('handler failures do not leave a reader or prevent the host from reusing the session', async t => {
  const {session,transport} = host(t);
  const first = runApp(session,ui => runView(ui,() => h('button',{
    onActivate:async () => { throw new Error('failed'); },
  },'Fail')));
  send(transport,'enter');
  await assert.rejects(first,/failed/);
  assert.equal(session.reading,false);
  const second = runApp(session,ui => runView(ui,({exit}) => h('button',{onActivate:() => exit(2)},'OK')));
  send(transport,' ');
  assert.equal(await second,2);
});

test('the context dialog withholds approval while its question is clipped', async t => {
  const {session, transport} = host(t,{cols:22,rows:5});
  const result = runApp(session, ui => runView(ui, ({confirm,exit}) =>
    h('button',{onActivate:async () => exit(await confirm('Delete all 17 selected tasks?'))},'Remove')));
  send(transport,'enter','tab','enter');
  await settled(session);
  assert.match(last(transport).ch.join(''),/Resize or Esc/);
  assert.equal(session.reading,true);
  transport.resize(22,7);
  await settled(session);
  const resized = last(transport).ch.join('');
  assert.match(resized,/tasks\?/);
  assert.match(resized,/Cancel/);
  send(transport,'tab','enter');
  assert.equal(await result,true);
});

test('onFocus can invalidate the hint during initial draw and a later remount', async t => {
  const {session, transport} = host(t);
  const hints = () => transport.take().map(frame => frame.ch.slice(0, frame.cols).join('').trimEnd());
  let context, field = 'Name', hint = 'Waiting';
  const done = runApp(session, ui => runView(ui, ctx => {
    context = ctx;
    return h('column', null,
      h('text', null, hint),
      h('input', {id:field, onFocus() {
        hint = 'Enter ' + field;
        ctx.invalidate();
        ctx.invalidate();
      }, onActivate:({value}) => ctx.exit(value)}));
  }));
  try {
    // Allow two turns for the initial focus and its deferred repaint.
    await tick();
    await tick();
    assert.deepEqual(hints(), ['Waiting', 'Enter Name']);
    field = 'City';
    context.invalidate();
    await tick(); // Remount the input.
    await tick(); // Repaint the hint requested by onFocus.
    assert.deepEqual(hints(), ['Enter Name', 'Enter City']);
    assert.equal(session.reading, true);
    send(transport, 'L', 'A', 'enter');
    assert.equal(await done, 'LA');
  } finally {
    context.exit();
    await done;
  }
});

test('a view invalidating every draw yields to input and redraws in another session', async t => {
  const busy = host(t), other = host(t);
  let frames = 0;
  const loop = runApp(busy.session, ui => runView(ui, ctx => {
    // Bound the loop so a regression fails instead of hanging the test runner.
    if (++frames === 8) ctx.exit('starved');
    ctx.invalidate();
    return 'Busy';
  }, {onKey:({key}, ctx) => ctx.exit(key.ch)}));
  const input = runApp(other.session, ui => runView(ui, ctx =>
    h('input', {onActivate:({value}) => ctx.exit(value)})));

  await tick();
  send(other.transport, 'A');
  await tick();
  const frame = last(other.transport);
  send(other.transport, 'enter');
  send(busy.transport, 'q');
  assert.equal(await input, 'A');
  assert.match(frame.ch.join(''), /^A/);
  assert.equal(await loop, 'q');
  assert.ok(frames > 1);
  assert.equal(busy.session.reading, false);
});

test('external invalidations coalesce without consuming input or waking a second reader', async t => {
  const {session, transport} = host(t);
  let context, value = 'waiting', reads = 0;
  const events = [];
  const done = runApp(session, ui => runView({
    ...ui,
    key(...args) { reads++; return ui.key(...args); },
  }, ctx => {
    context = ctx;
    return value;
  }, {maxKeysPerTurn:1,onKey:({key}) => { events.push(key.ch); }}));
  const {invalidate, exit} = context;
  transport.take();
  value = 'incoming';
  for (let i = 0; i < 100; i++) invalidate();
  await tick();
  const frames = transport.take();
  assert.equal(frames.length, 1);
  assert.match(frames[0].ch.join(''), /^incoming/);
  assert.equal(reads, 1);
  assert.equal(session.reading, true);
  assert.deepEqual(events, []);
  // Exercise both orders when input and a redraw arrive in the same turn.
  invalidate();
  send(transport, 'a');
  await settled(session);
  send(transport, 'b');
  invalidate();
  await settled(session);
  assert.deepEqual(events, ['a','b']);
  assert.equal(reads, 3);
  exit('finished');
  assert.equal(await done, 'finished');
  assert.equal(session.reading, false);
  transport.take();
  invalidate();
  await tick();
  assert.deepEqual(transport.take(), []);
});

test('parent invalidation waits for the child and preserves focus and draft text', async t => {
  const {session, transport} = host(t);
  let refresh, status = 'Offline';
  const done = runApp(session, ui => runView(ui, ({invalidate, confirm, exit}) => {
    refresh = invalidate;
    return h('column', null,
      h('text', null, status),
      h('input', {id:'draft', onActivate:async ({value}) => {
        if (await confirm('Send message?')) exit(value);
      }}));
  }, {maxKeysPerTurn:1}));
  send(transport, 'H', 'i', 'enter');
  await settled(session);
  assert.match(last(transport).ch.join(''), /Send message/);
  status = 'Online';
  refresh();
  await tick();
  assert.deepEqual(transport.take(), []);
  send(transport, 'escape');
  await settled(session);
  const parent = last(transport);
  assert.match(parent.ch.join(''), /^Online +Hi/);
  assert.equal(parent.cursor.x, 2);
  send(transport, '!', 'enter', 'tab', 'enter');
  assert.equal(await done, 'Hi!');
});

test('an idle tick uses the host clock and releases its timeout on exit', async t => {
  const transport = new MemoryTransport({cells:true});
  const timers = new Map();
  const clock = {
    setTimeout(fn, ms) { timers.set(fn, ms); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
  };
  const session = new TerminalSession(transport, {clock});
  t.after(() => session.close());
  let ctx, frames = 0;
  const done = runApp(session, ui => runView(ui, context => {
    ctx = context;
    return 'frame ' + ++frames;
  }, {tickMs:250, onKey:assert.fail, onResize:assert.fail}));
  assert.deepEqual([...timers.values()], [250]);
  const [expire] = timers.keys();
  expire();
  await tick();
  assert.match(last(transport).ch.join(''), /^frame 2/);
  assert.deepEqual([...timers.values()], [250]);
  ctx.exit();
  await done;
  assert.equal(timers.size, 0);
  assert.equal(session.reading, false);
  for (const tickMs of [0,-1,1.5,Infinity,2**31,'10',null])
    await assert.rejects(runApp(session, ui => runView(ui, () => 'bad', {tickMs})), /tickMs/);
});

test('a failed external repaint releases input before the app starts its next view', async t => {
  const {session, transport} = host(t);
  let invalidate;
  const done = runApp(session, async ui => {
    await assert.rejects(runView(ui, ctx => {
      if (invalidate) throw new Error('redraw failed');
      invalidate = ctx.invalidate;
      return 'Watching';
    }), /redraw failed/);
    assert.equal(session.reading, false);
    return ui.key();
  });
  invalidate();
  await tick();
  send(transport, 'q');
  assert.deepEqual(await done, {name:'char',ch:'q'});
});

test('a disconnect during external refresh still propagates Disconnected', async t => {
  const {session, transport} = host(t);
  let refresh;
  const done = runApp(session, ui => runView(ui, ctx => {
    refresh = ctx.invalidate;
    return 'Connected';
  }));
  refresh();
  transport.close();
  await assert.rejects(done, Disconnected);
  assert.equal(session.reading, false);
});
