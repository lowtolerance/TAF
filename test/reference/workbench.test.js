import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement as h, createView } from '@lowtolerance/taf';
import { runApp } from '@lowtolerance/taf/runtime';
import { Disconnected, TerminalSession } from '@lowtolerance/taf/session';
import { makeCaps } from '@lowtolerance/taf/term/caps';
import { Screen } from '@lowtolerance/taf/term/screen';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { renderPlain } from '@lowtolerance/taf/ui/semantics';
import workbench, { Workbench } from '../../examples/workbench/app.js';

function clockFixture() {
  const active = new Set();
  let now = 0, started = 0;
  return {
    now:() => now,
    get active() { return active.size; },
    get started() { return started; },
    setInterval(fn, ms) {
      assert.equal(ms,1000);
      started++;
      active.add(fn);
      return fn;
    },
    clearInterval(fn) { assert.ok(active.delete(fn)); },
    advance(ms) {
      now += ms;
      // Simulate a delayed event loop with just one callback per interval.
      for (const fn of active) fn();
    },
  };
}

test('Workbench keeps independent keyed timers and focus across reorder, resize and removal', async t => {
  const clock = clockFixture(), view = createView({pointer:true});
  t.after(() => view.dispose());
  const screen = new Screen(80,25);
  function draw(cols = screen.cols, rows = screen.rows) {
    if (cols !== screen.cols || rows !== screen.rows) screen.resize(cols,rows);
    screen.clear();
    view.draw(screen,h(Workbench,{cols,rows,clock,exit() {}}));
    return screen.ch.join('');
  }
  async function key(name) {
    await view.dispatch(name.length === 1 ? {name:'char',ch:name} : {name});
    return draw();
  }
  async function click(label) {
    const at = screen.ch.join('').indexOf(label);
    assert.ok(at >= 0);
    for (const action of ['press','release']) {
      assert.ok(await view.dispatchPointer({kind:'pointer', action, revision:view.revision,
        row:Math.floor(at/screen.cols), col:at%screen.cols, button:0, deltaRows:0,
        ctrl:false, alt:false, shift:false}));
      draw();
    }
  }

  draw();
  assert.equal(view.focused,'Design-run');
  const timers = () => view.inspect().components.filter(c => c.name === 'Timer');
  assert.deepEqual(timers()[0].hooks,['useContext','useRef','useState','useState','useEffect']);
  await key('enter');
  clock.advance(4500);
  assert.match(await key('r'),/Build +00:00:00.*Design +00:00:04/);
  assert.equal(view.focused,'Design-run');
  await key('right');
  assert.equal(view.focused,'Design-reset');
  await key('left');
  await key('enter');
  assert.equal(clock.active,0);
  clock.advance(2000);
  assert.match(draw(40,14),/Design +00:00:04 \[ Resume \]/);
  await key('enter');
  assert.match(draw(26,9),/40x14/);
  clock.advance(1500);
  assert.match(draw(40,16),/Design +00:00:06/);
  assert.equal(clock.started,2);

  await click('Add Review');
  await click('Start'); // Build is the first idle timer after reversing.
  assert.equal(view.focused,'Build-run');
  await click('Start');
  assert.equal(view.focused,'Review-run');
  clock.advance(2000);
  assert.match(draw(),/Build +00:00:02.*Design +00:00:08.*Review +00:00:02/);
  assert.equal(clock.active,3);
  assert.equal(timers().length,3);
  await key('a');
  assert.equal(clock.active,2);
  assert.equal(timers().length,2);
  assert.match(await key('a'),/Review +00:00:00/);
  assert.equal(clock.started,4);
  assert.match(renderPlain(view.describe()),/Start Review/);
  await click('Reset');
  assert.match(draw(),/Build +00:00:00.*Design +00:00:08/);
  assert.equal(clock.active,1);
  view.dispose();
  assert.equal(clock.active,0);
});

test('Workbench refreshes an idle session from state and clears every interval on exit or disconnect', async t => {
  for (const cells of [true,false]) {
    const clock = clockFixture(), caps = makeCaps('ansi');
    const transport = new MemoryTransport({cells,caps});
    const session = new TerminalSession(transport);
    t.after(() => session.close());
    const done = runApp(session,ui => workbench(ui,clock));
    const initial = transport.take();
    if (!cells) {
      const bytes = Buffer.concat(initial);
      assert.ok(bytes.includes(caps.encode('╔')));
      assert.ok(bytes.includes('WORKBENCH'));
    }
    transport.send(cells ? {name:'enter'} : caps.encode('\r'));
    for (let i = 0; i < 32 && !(session.reading && clock.active); i++)
      await new Promise(resolve => setImmediate(resolve));
    assert.equal(clock.active,1);
    transport.take();
    clock.advance(61000);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(session.reading,true);
    if (cells) {
      assert.match(transport.take().at(-1).ch.join(''),/Design +00:01:01/);
      transport.send({name:'escape'});
      await done;
    } else {
      transport.close();
      await assert.rejects(done,Disconnected);
    }
    assert.equal(clock.active,0);
  }
});
