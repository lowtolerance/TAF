// This file is compiled and executed as an external ESM consumer. Named
// re-exports check both the declarations and the runtime entry points.
export {
  Button, Checkbox, Column, Editor, Form, FormError, Fragment, Input, List,
  Menu, Panel, Progress, Row, Status, Table, Tabs, confirm, createElement,
  createTheme, createAnimationClock, createDispatchBudget, createRegions, createView, draw, normalize, run, runView, themes,
} from '@lowtolerance/taf';
export { Fragment as prodFragment, jsx, jsxs } from '@lowtolerance/taf/jsx-runtime';
export { Fragment as devFragment, jsxDEV } from '@lowtolerance/taf/jsx-dev-runtime';
export { Fragment as nodeFragment, createElement as h, normalize as normalizeTree } from '@lowtolerance/taf/ui/node';
export { draw as drawTree } from '@lowtolerance/taf/ui/draw';
export { createTheme as theme, themes as presets } from '@lowtolerance/taf/ui/theme';
export { confirm as dialog, createView as view, run as start, runView as startView } from '@lowtolerance/taf/ui/view';
export { ART_EXT, decodeArt, parseSauce, makeSauce, renderArt, renderArtText } from '@lowtolerance/taf/term/ansi';
export { PALETTE16, PROFILES, capsForTerm, colorSgr, makeCaps, nearest16, sameColor, sgr } from '@lowtolerance/taf/term/caps';
export { decodeCP437, encodeCP437 } from '@lowtolerance/taf/term/cp437';
export { createKeyDecoder } from '@lowtolerance/taf/term/decoder';
export { parseKeys } from '@lowtolerance/taf/term/input';
export { DOS_TO_ANSI, drawMci, mciWidth, paint, paintFrom, stripMci } from '@lowtolerance/taf/term/mci';
export { Canvas, Painter, VGA } from '@lowtolerance/taf/term/painter';
export {
  BLINK, BOLD, DEFAULT, DIM, ITALIC, REVERSE, Screen, UNDERLINE, hex, isRGB, lerpColor, rgb,
} from '@lowtolerance/taf/term/screen';
export { charWidth, pad, strWidth, truncate } from '@lowtolerance/taf/term/width';
export { Disconnected } from '@lowtolerance/taf/session';
export { stdioTransport } from '@lowtolerance/taf/transport/stdio';
export { attachWebTransport } from '@lowtolerance/taf/transport/web';
export { sshTransport } from '@lowtolerance/taf/transport/ssh';
export { TelnetParser, escapeIAC, telnetTransport } from '@lowtolerance/taf/transport/telnet';

import assert from 'node:assert/strict';
import { runApp } from '@lowtolerance/taf/runtime';
import { TerminalSession, type CellFrame } from '@lowtolerance/taf/session';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import sqlite from '@lowtolerance/taf/sqlite';

import { createView, createElement, type PointerInput, Timeline, createTimeline, type TimelineSpec } from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';
import { composeTransition } from '@lowtolerance/taf/ui/transition';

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

const cells = new MemoryTransport({cells:true});
const session = new TerminalSession(cells);
try {
  const task = runApp(session, async ui => {
    ui.screen.put(0, 0, ui.services.title);
    ui.flush();
    const key = await ui.key();
    return ui.push(child => child.services.choice, {choice:key.name});
  }, {title:'Ready'});
  cells.send({name:'enter'});
  const result: string = await task;
  assert.equal(result, 'enter');
  const [frame]: CellFrame[] = cells.take();
  assert.equal(frame.ch.slice(0, 5).join(''), 'Ready');
} finally {
  session.close();
}

// Compile-only assertions, including negative checks against accidental any.
export async function checkTypes() {
  // @ts-expect-error dispatchPointer requires explicit opt-in
  createView().dispatchPointer(press);
  // @ts-expect-error a wheel report has no button
  pointer.dispatchPointer({...press, action:'wheel', button:0, deltaRows:1});
  const bytes = new MemoryTransport();
  new MemoryTransport({cols:40}).send('hello');
  // @ts-expect-error the runtime requires cells:true for a cell transport
  new MemoryTransport<true>();
  // @ts-expect-error dimensions alone do not select cell mode
  new MemoryTransport<true>({cols:40});
  const terminal = new TerminalSession(bytes);
  bytes.send(Buffer.from('a'));
  await runApp(terminal, sqlite, {database:'albums.db'});
  await runApp(terminal, async ui => {
    const cancel = new AbortController();
    const untimed: string = (await ui.key(undefined, cancel.signal)).name;
    // @ts-expect-error no host controls on an app view
    ui.control(Buffer.alloc(0));
    // @ts-expect-error no inherited grants
    await ui.push(child => child.services.title);
    const key = await ui.key(10);
    // @ts-expect-error a timed read can return null
    return key.name;
  }, {title:'Parent'});
  // @ts-expect-error a byte transport accepts text or bytes
  bytes.send({name:'enter'});
  // @ts-expect-error a cell transport requires a normalized event
  cells.send('a');
}

import { createLiveResource, createLiveApp, watchJsonFile } from '@lowtolerance/taf/runtime';
const label = createLiveResource('initial', {prepare: (raw, signal) => ({text:raw, signal})});
label.stage('next');
assert.equal(label.commit(), true);
assert.equal(label.current.text, 'next');
label.close();
const live = createLiveApp(async ui => ui.cols);
const screen = new TerminalSession(new MemoryTransport({cols:52}));
try {
  const size: number = await runApp(screen, live.app);
  assert.equal(size, 52);
  assert.equal(typeof watchJsonFile, 'function');
} finally { live.close(); screen.close(); }

import { createAppRegistry, type AppView, type Generation } from '@lowtolerance/taf/runtime';
const registry = createAppRegistry();
const generation: Generation<AppView, number, number> = {
  schema:1, start:() => 0, validate:Number.isInteger,
  save:n=>n, restore:raw=>Number(raw),
  async step(ui, n) { return {done:true, value:ui.canCheckpoint ? n : -1}; },
};
const counter = registry.register('counter', generation, {policy:'resume'});
const counterSession = new TerminalSession(new MemoryTransport());
try {
  const result: number = await runApp(counterSession, counter.app);
  assert.equal(result, 0);
} finally { counterSession.close(); registry.close(); }

import { createUpdateManager, readJsonFile, type UpdateReview } from '@lowtolerance/taf/runtime';
const updates = createUpdateManager();
const demo = updates.register('demo', {value:1}, {
  describe:raw => [String(raw.value)],
  prepare:() => generation,
});
const review: UpdateReview = demo.stage({value:2}, demo.inspect().revision);
assert.equal(demo.apply(review.revision).version, 2);
assert.equal(typeof readJsonFile, 'function');
const stateful = updates.registerService('storage', {format:1}, {
  describe:v=>[String(v.format)], compatible:(a,b)=>a.format===b.format, canCommit:()=>true,
  checkpoint:()=>'snapshot-1', release:()=>true, acquire:()=>true,
  healthy:(source,id,recovering)=>source.format===1 && !!id && !recovering,
  commit:(source,id)=>source.format===1 && !!id,
});
const pendingService = stateful.stage({format:1},stateful.inspect().revision);
assert.equal(stateful.apply(pendingService.revision).receipt,'snapshot-1');
assert.equal(stateful.inspect().health,'healthy');
updates.close();

import { createProcessHost, serveWorker } from '@lowtolerance/taf/runtime/process';
const host = createProcessHost<string,number,number>(new URL('./entry.js',import.meta.url), {
  probe:()=>0, validate:value=>typeof value === 'number',
});
assert.equal(typeof serveWorker,'function');
await host.close();
