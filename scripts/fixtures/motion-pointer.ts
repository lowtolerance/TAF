import assert from 'node:assert/strict';
import { runApp, type Application } from '@lowtolerance/taf/runtime';
import { TerminalSession } from '@lowtolerance/taf/session';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { runView } from '@lowtolerance/taf';
import { createView, createElement, type PointerInput, type DragPointerInput, type SurfacePointerEvent, Timeline, createTimeline, type TimelineSpec } from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';
import { composeTransition } from '@lowtolerance/taf/ui/transition';

import { createViewDiagnostics } from '@lowtolerance/taf/ui/diagnostics';

let now = 0;
const motionSpec: TimelineSpec = {id:'show',tracks:[{target:'label',transition:'wipe',durationMs:100}]};
const player = createTimeline(motionSpec,{now:()=>now});
const animated = createView({now:()=>now});
const grid = new Screen(4,1);
const reveal = createElement(Timeline,{spec:motionSpec},createElement('text',{id:'label'},'TAF!'));
animated.draw(grid,reveal);
assert.equal(grid.ch.join(''),'    ');
now = 50;
animated.draw(grid,reveal);
assert.equal(grid.ch.join(''),'TA  ');
assert.equal(player.sample()[0].value,0.5);
const previous = new Screen(4,1);
previous.put(0,0,'1234');
const mixed = composeTransition(previous,grid.snapshot(),0.5,{transition:'slide'});
assert.equal(mixed.ch.join(''),'  12');
createElement('surface',{frame:grid, outgoingFrame:mixed});
const handle = animated.motion.get('show')!;
animated.motion.dispose();
assert.equal(await handle.finished,'cancelled');

const pointer = createView({pointer:true});
let clicked = 0;
pointer.draw(new Screen(20,4), createElement('column', {
  id:'dialog', modal:true, onScroll:({deltaRows}) => deltaRows === 1,
}, createElement('button',{onActivate:() => { clicked++; }},'OK')));
const press: PointerInput = {kind:'pointer', action:'press', revision:pointer.revision,
  row:0, col:1, button:0, deltaRows:0, shift:false, ctrl:false, alt:false};
await pointer.dispatchPointer(press);
await pointer.dispatchPointer({...press, action:'release'});
assert.equal(clicked, 1);

const gestures: SurfacePointerEvent[] = [];
pointer.draw(new Screen(10,3), createElement('surface', {
  id:'map', x:2, y:1, frame:grid.snapshot(),
  onPointer:async event => { gestures.push(event); },
}));
const hit = {...press, revision:pointer.revision, col:4, row:1};
await pointer.dispatchPointer(hit);
await pointer.dispatchPointer({...hit, action:'release'});
assert.deepEqual(gestures.map(e => [e.action,e.target,e.col,e.row,e.screenCol,e.screenRow]),
  [['click','map',2,0,4,1]]);

// Run the same external application through both host APIs. The standard
// view must allow keyboard input even when the host has no mouse grant.
const stats = createViewDiagnostics({capacity:2});
const menu: Application<number> = ui => runView<number>(ui, ({exit}) =>
  createElement('menu', {items:['Read','Back'], onActivate:({value}) => exit(value)}),
  {pointer:true, onFrame:stats.onFrame});
for (const cells of [true,false]) {
  const transport = new MemoryTransport({cells});
  const session = new TerminalSession(transport);
  try {
    const result = runApp(session, stats.track(menu));
    if (cells) {
      transport.send({name:'down'});
      transport.send({name:'enter'});
    } else {
      transport.send('\x1b[B\r');
    }
    assert.equal(await result,1);
  } finally { session.close(); }
}

assert.equal(stats.snapshot().completed,2);
assert.equal(stats.snapshot().sampled,2);

export function checkTypes() {
  // @ts-expect-error dispatchPointer requires explicit opt-in
  createView().dispatchPointer(press);
  // @ts-expect-error a wheel report has no button
  pointer.dispatchPointer({...press, action:'wheel', button:0, deltaRows:1});
}

// Opt in explicitly for a manual loop. The legacy reader stays exhaustive.
const motionWire = new MemoryTransport({cells:true});
const motionSession = new TerminalSession(motionWire,{mouse:true});
try {
  await runApp(motionSession, async ui => {
    const reader = ui.openPointer?.({drag:true})!;
    reader.flush(12);
    const {pointerRevision, pointerDrag} = motionWire.take().at(-1)!;
    assert.equal(pointerDrag,true);
    const move: DragPointerInput = {...press,button:0,deltaRows:0,action:'move',revision:pointerRevision!};
    motionWire.send(move);
    const report = await reader.read(1000);
    assert.ok(report?.kind === 'pointer' && report.action === 'move');
    assert.equal(report.revision,12);
    reader.close();
  });
} finally { motionSession.close(); }
