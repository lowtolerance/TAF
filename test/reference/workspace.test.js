import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as turn } from 'node:timers/promises';
import { createElement as h, createView } from '@lowtolerance/taf';
import { runApp } from '@lowtolerance/taf/runtime';
import { TerminalSession } from '@lowtolerance/taf/session';
import { makeCaps } from '@lowtolerance/taf/term/caps';
import { Screen } from '@lowtolerance/taf/term/screen';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import workspace, { Workspace } from '../../packages/kit/example/workspace.js';

function desk(t,{audio,mode}={}) {
  let now=0, items;
  const screen = new Screen();
  const view = createView({now:()=>now,pointer:true,motion:{mode},onSemantics:value=>{ items=value; }});
  t.after(()=>view.dispose());
  function draw(cols=screen.cols,rows=screen.rows) {
    if (cols!==screen.cols || rows!==screen.rows) screen.resize(cols,rows);
    screen.clear();
    const ctx = {cols,rows,focused:view.focused,drag:view.drag,focus:view.focus,motion:view.motion};
    view.draw(screen,h(Workspace,{ctx,audio}));
    return screen.ch.join('');
  }
  async function key(name,extra={}) {
    await view.dispatch({name,...extra});
    return draw();
  }
  async function pointer(action,x,revision=view.revision) {
    await view.dispatchPointer({kind:'pointer',action,col:x,row:8,revision,
      button:0,deltaRows:0,alt:false,ctrl:false,shift:false});
    return draw();
  }
  return {view,screen,draw,key,pointer,read:()=>items,tick(ms){ now+=ms; return draw(); }};
}

test('Liner Notes reflows in both axes without resetting a draft, caret, history, focus or proof dialog',async t=>{
  const {view,draw,key,read,screen} = desk(t);
  const compact = draw(40,14);
  assert.match(compact,/LINER NOTES.*F2 Proof.*F3 Next.*Pause.*Quit.*Draft/);
  assert.doesNotMatch(compact,/Crate|Sleeve/);
  assert.equal(view.focused,'draft');
  await key('paste',{text:'Paper moon'});
  await key('left');
  const {x,y} = screen.cursor;
  assert.match(draw(32,10),/Resize to 40x14/);
  assert.equal(view.focused,undefined);
  const standard = draw(80,25);
  assert.equal(view.focused,'draft');
  assert.match(standard,/Draft.*Sleeve/);
  assert.doesNotMatch(standard,/Crate/);
  for (const [cols,rows] of [[132,43],[160,50],[240,80]]) {
    const text = draw(cols,rows);
    assert.match(text,/Crate.*Draft.*Sleeve.*Paper moon/);
    assert.equal(view.focused,'draft');
    assert.equal(draw(),text);
    assert.ok(read().some(item=>item.role==='list' && item.value==='Dune Fence'));
    assert.doesNotMatch(JSON.stringify(read()),/Paper moon/);
  }
  await key('f2');
  assert.equal(view.focused,'back');
  assert.match(draw(40,14),/Esc Back to draft/);
  assert.ok(read().find(item=>item.modal));
  assert.doesNotMatch(JSON.stringify(read()),/Paper moon|Draft width/);
  await key('escape');
  assert.equal(view.focused,'draft');
  assert.equal(screen.cursor.x,x);
  assert.equal(screen.cursor.y,y);
  assert.match(await key('char',{ch:'!'}),/Paper moo!n/);
  draw(80,25);
  assert.match(await key('z',{ctrl:true}),/Paper moon/);
  assert.match(await key('f3'),/Pocket Cinema/);
  await key('f3');
  assert.match(await key('f3'),/Paper moon/);
  assert.equal(draw(80,14).includes('Sleeve'),false);
});

test('drag and arrow changes trigger sleeve breakpoints in a fixed terminal and preserve the preferred split',async t=>{
  const {view,draw,key,pointer,read} = desk(t);
  const art = () => read().some(item=>item.label.includes('Vinyl record'));
  assert.equal(draw().indexOf('╬')%80,40);
  assert.ok(art());
  await pointer('press',40);
  await pointer('move',54);
  assert.equal((await pointer('release',54)).indexOf('╬')%80,54);
  assert.equal(view.focused,'divider');
  assert.equal(art(),false);
  assert.equal((await key('left',{shift:true})).indexOf('╬')%80,49);
  assert.ok(art());
  await pointer('press',49);
  await pointer('move',36);
  assert.ok(view.drag);
  await key('escape');
  assert.equal(view.drag,undefined);
  assert.equal((await pointer('release',36)).indexOf('╬')%80,49);
  const stale = view.revision;
  await pointer('press',49);
  await pointer('move',36);
  await key('resize');
  draw(40,14);
  assert.equal(view.drag,undefined);
  assert.equal(view.focused,'draft');
  await pointer('release',36,stale);
  assert.equal(draw(80,25).indexOf('╬')%80,49);
});

test('one running meter and optional voice survive reflow and modal resize, then release on exit',async t=>{
  const events = [];
  const audio = {play(id,{channel}) {
    events.push([id,channel]);
    return {active:true,stop:()=>events.push('stop')};
  }};
  const {view,draw,key,tick} = desk(t,{audio});
  draw();
  const meter = view.motion.get('meter');
  tick(750);
  draw(40,14);
  await key('f2');
  draw(132,43);
  tick(250);
  assert.deepEqual(events,[['hat','effects']]);
  await key('escape');
  draw(240,80);
  assert.equal(view.motion.get('meter'),meter);
  assert.equal(meter.positionMs,1000);
  assert.equal(events.length,1);
  view.dispose();
  assert.equal(events[1],'stop');
  const still = desk(t,{audio,mode:'reduced'});
  assert.match(still.draw(40,14),/Still/);
  still.tick(1000);
  assert.equal(events.length,2);
});

test('a mid-frame edit cannot silence the 4 fps meter for every subsequent loop', t=>{
  const hits = [];
  const {draw,tick,view} = desk(t,{audio:{play(id) {
    hits.push(id);
    return {active:true,stop(){}};
  }}});
  draw(75,21);
  tick(175); // Input redraw shifts every 250 ms sample off the marker.
  for (let i=0;i<20;i++) tick(250);
  assert.deepEqual(hits,['hat','hat','hat']);
  tick(2200); // 7375 ms is past the frame containing the 7000 ms marker.
  assert.equal(hits.length,3);
  assert.equal(view.motion.inspect()[0].audio.dropped,1);
});

test('plain CP437 host omits draft text and offers keyboard access to every record', async t=>{
  const caps = makeCaps('ansi');
  const wire = new MemoryTransport({caps,cols:40,rows:14});
  const session = new TerminalSession(wire,{plain:true});
  t.after(()=>session.close());
  const done = runApp(session,workspace);
  const read = () => caps.decode(Buffer.concat(wire.take()));
  assert.match(read(),/LINER NOTES[\s\S]+Notes for Dune Fence/);
  wire.send(caps.encode('MANGO'));
  wire.resize(80,25);
  wire.send(caps.encode('\x1bOR'));
  for (let i=0;i<64 && (!session.reading || session.queue.length);i++) await turn();
  const next = read();
  assert.match(next,/Pocket Cinema/);
  assert.doesNotMatch(next,/\x1b|MANGO|movie house/);
  session.post({name:'escape'});
  await done;
  assert.equal(session.reading,false);
});
