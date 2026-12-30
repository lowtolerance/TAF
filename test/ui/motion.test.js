import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {createElement as h, createView, draw, runView, Timeline} from '@lowtolerance/taf';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {Screen} from '@lowtolerance/taf/term/screen';

const move = {target:'name',property:'x',from:-4,to:0,atMs:120,durationMs:160};
const spec = {id:'open',tracks:[
  {target:'pane',transition:'wipe',durationMs:240}, move,
], markers:[{name:'ready',atMs:280}]};
const pane = (x=0) => h('row',{id:'pane',w:12,h:1,x},
  h('text',{id:'name',w:8},'abcdefgh'), 'END');
const tree = (revision, onMarker, x) => h(Timeline,{spec,revision,onMarker},pane(x));
function render(view, s, value) {
  s.clear();
  view.draw(s,value);
  return s.ch.join('');
}

test('JSX and imperative tracks share exact samples, survive updates and stop with the owner', async () => {
  let ms = 0;
  const now = () => ms, a = createView({now}), b = createView({now});
  const s = new Screen(12,1), cues = [];
  const player = b.motion.play(spec,{onMarker:n => cues.push(n)});
  for (const [time,expected] of [[0,''],[120,'efgh'],[240,'bcdefgh END'],[280,'abcdefghEND']]) {
    ms = time;
    const left = render(a,s,tree(0,n => cues.push(n)));
    assert.equal(left,render(b,s,pane()));
    assert.equal(left.trim(),expected);
    assert.equal(a.nextUpdateIn(),b.nextUpdateIn());
  }
  assert.deepEqual(cues,['ready','ready']);
  assert.equal(await player.finished,'finished');
  assert.equal(a.nextUpdateIn(),undefined);
  assert.equal(render(a,s,tree(1)).trim(),'');
  const replaced = a.motion.get('open');
  render(a,s,tree(2));
  assert.equal(await replaced.finished,'cancelled');
  const last = a.motion.get('open');
  render(a,s,'gone');
  assert.equal(await last.finished,'cancelled');
  assert.equal(a.motion.get('open'),undefined);
  assert.equal(a.nextUpdateIn(),undefined);
  s.clear();
  draw(s,tree(1));
  assert.equal(s.ch.join(''),'abcdefghEND ');
});

test('revision and subtree ownership, conflicts, interruption and budget failures are deterministic', async () => {
  const view = createView({now:()=>0,motion:{maxTracks:2}}), s = new Screen(12,1);
  for (const motion of [{fps:61},{maxTracks:0},{maxTracks:65},{mode:'bad'}])
    assert.throws(()=>createView({motion}),RangeError);
  assert.throws(()=>view.draw(s,[h(Timeline,{spec},'x'),pane()]),/subtree/);
  const first = view.motion.play(spec);
  assert.throws(()=>view.motion.play({id:'other',tracks:[move]}),/budget/);
  assert.equal(view.motion.get('open'),first);
  assert.equal(first.status,'playing');
  const replacement = view.motion.play({id:'open',tracks:[move]});
  assert.equal(await first.finished,'cancelled');
  assert.throws(()=>view.motion.play({id:'other',tracks:[move]}),/Conflicting/);
  assert.equal(replacement.status,'playing');
  assert.equal(view.motion.remove('open'),true);
  assert.equal(await replacement.finished,'cancelled');
  view.draw(s,tree(1));
  assert.throws(()=>view.motion.play(spec),/JSX/);
  assert.throws(()=>view.draw(s,[tree(1),h(Timeline,{spec},'duplicate')]),/Duplicate timeline/);
  view.motion.dispose();
  view.motion.dispose();
  assert.throws(()=>view.motion.play(spec),/disposed/);
});

test('fully clipped and manually paused timelines sleep, reduced and off use static content', async () => {
  let t = 0;
  const view = createView({now:()=>t,motion:{fps:10}}), s = new Screen(12,1);
  render(view,s,tree(1));
  assert.equal(view.nextUpdateIn(),100);
  t=120;
  render(view,s,tree(1,null,20));
  assert.equal(view.nextUpdateIn(),undefined);
  t=5120;
  assert.equal(render(view,s,tree(1)).trim(),'efgh');
  const p = view.motion.get('open');
  p.pause();
  render(view,s,tree(1));
  assert.equal(view.nextUpdateIn(),undefined);
  view.motion.setMode('reduced');
  assert.equal(await p.finished,'finished');
  assert.equal(render(view,s,tree(1)).trim(),'abcdefghEND');
  assert.equal(view.nextUpdateIn(),undefined);
  view.motion.setMode('full');
  assert.equal(render(view,s,tree(1)).trim(),'abcdefghEND');
  view.motion.setMode('off');
  assert.equal(render(view,s,h('text',{w:3},'long')).trim(),'lon');
  assert.equal(view.nextUpdateIn(),undefined);
  view.motion.setMode('full');
  // The wrapper was unmounted. Even the same id now starts a new lifetime.
  assert.equal(render(view,s,tree(1)).trim(),'');
});

function fixture(t, options = {}) {
  t.mock.timers.enable({apis:['setTimeout']});
  const tr = new MemoryTransport({cells:true,cols:12,rows:1,...options});
  const session = new TerminalSession(tr,{diagnostics:true});
  t.after(()=>session.close());
  let time = 0;
  return {session,tr,now:()=>time,async advance(ms) {
    time += ms;
    t.mock.timers.tick(ms);
    await turn();
  }};
}

test('a shared wake preserves the reader and idle timeout, keys interrupt, exit disposes work', async t => {
  const {session,tr,now,advance} = fixture(t);
  let count=0, renders=0, ctx;
  const done=runApp(session,ui=>runView({...ui,key(...args){count++;return ui.key(...args);}},
    c=>{ctx=c;renders++;return tree(0);},{
      now,tickMs:180,onKey({key},c){if (key.name==='escape') c.exit('skip');},
    }));
  const p = ctx.motion.get('open');
  await advance(60);
  await advance(60);
  assert.equal(p.positionMs,120);
  assert.deepEqual([count,renders],[1,1]);
  await advance(60);
  assert.deepEqual([count,renders],[2,2]);
  tr.send({name:'escape'});
  assert.equal(await done,'skip');
  assert.equal(await p.finished,'cancelled');
  assert.equal(session.reading,false);
  tr.take();
  await advance(5000);
  assert.deepEqual(tr.take(),[]);
});

test('a pushed child freezes the parent timeline and quiet time delays decorative wakes', async t => {
  const {session,tr,now,advance} = fixture(t);
  let ctx;
  const done=runApp(session,ui=>runView(ui,c=>{ctx=c;return tree(0);},{
    now,quietMs:50,
    async onKey({key},c) {
      if (key.name==='enter') await ui.push(async child=>{await child.key();});
      else if (key.name==='escape') c.exit();
    },
  }));
  const p = ctx.motion.get('open');
  await advance(100);
  tr.send({name:'enter'});
  await turn();
  await advance(1000);
  assert.equal(p.positionMs,100);
  tr.send({name:'space'});
  await turn();
  assert.equal(p.positionMs,100);
  tr.send({name:'char',ch:'x'});
  await turn();
  await advance(80);
  assert.equal(p.positionMs,100);
  await advance(20);
  assert.equal(p.positionMs,150);
  tr.send({name:'escape'});
  await done;
});

test('blocked output sleeps until drain and presents the current phase without queuing stale frames', async t => {
  const {session,tr,advance,now}=fixture(t,{capacity:1});
  let ctx, frames=0;
  const done=runApp(session,ui=>runView(ui,c=>{ctx=c;return tree(0);},{now,onFrame:()=>frames++}));
  const p = ctx.motion.get('open');
  await advance(50);
  await advance(400);
  assert.equal(frames,1);
  assert.equal(session.diagnostics.deferredFlushes,0);
  assert.equal(tr.take().length,1);
  await turn();
  assert.equal(await p.finished,'finished');
  assert.equal(tr.take()[0].ch.join(''),'abcdefghEND ');
  assert.equal(frames,2);
  ctx.exit();
  await done;
});

test('classic transport and cell area limit cadence, with clean release on disconnect', async t => {
  for (const [options,fps] of [[{caps:makeCaps('ansi')},5],[{cells:true,cols:160,rows:50},5]]) {
    const tr = new MemoryTransport(options), session = new TerminalSession(tr);
    t.after(()=>session.close());
    let ctx;
    const done=runApp(session,ui=>runView(ui,c=>{ctx=c;return tree(0);},{motion:{fps:60}}));
    assert.equal(ctx.motion.fps,fps);
    const p=ctx.motion.get('open');
    tr.close();
    await assert.rejects(done,/disconnect/i);
    assert.equal(await p.finished,'cancelled');
    assert.equal(session.reading,false);
  }
});

test('a looping decoration yields during a burst and never consumes or duplicates a key', async t => {
  const tr = new MemoryTransport({cells:true,capacity:256,cols:16,rows:2});
  const session = new TerminalSession(tr,{diagnostics:true});
  t.after(()=>session.close());
  const burst='abcdefghijklmnopqrstuvwxyz012345'.repeat(4);
  const loop = {...spec,loop:true};
  let seen='', ms=0, frames=0, whenYielded, ctx;
  const done=runApp(session,ui=>runView(ui,c=>{
    ctx=c;
    return [h(Timeline,{spec:loop},pane()),h('text',{y:1},String(seen.length))];
  },{
    now:()=>ms, coalesceFrames:true, maxKeysPerTurn:8, maxTurnMs:1000,
    onFrame:({coalesced})=>{if (!coalesced) frames++;},
    onKey:({key},c)=>{
      if (key.name==='escape') return c.exit();
      seen+=key.ch;
      ms+=5;
    },
  }));
  const p=ctx.motion.get('open');
  setImmediate(()=>{whenYielded=seen.length;});
  for(const ch of burst) tr.send({name:'char',ch});
  tr.send({name:'escape'});
  await done;
  assert.equal(whenYielded,8);
  assert.equal(seen,burst);
  assert.equal(session.diagnostics.overflows,0);
  assert.equal(frames,17);
  assert.equal(await p.finished,'cancelled');
});

test('markers survive a pause between draws, stale owners cannot deliver queued cues', () => {
  let ms=0;
  const cues=[], view=createView({now:()=>ms}), s=new Screen(12,1);
  const ping={...spec,markers:[{name:'ping',atMs:50}]};
  const start=()=>view.motion.play(ping,{onMarker:name=>cues.push(name)});
  const player=start();
  render(view,s,pane());
  ms=60;
  player.pause();
  render(view,s,pane());
  assert.deepEqual(cues,['ping']);
  const next=start();
  ms=120;
  next.pause();
  start();
  render(view,s,pane());
  assert.deepEqual(cues,['ping']);
  view.motion.dispose();
});

test('one thousand mount, supersede and unmount cycles release handles and deadlines', async () => {
  const s=new Screen(12,1), view=createView({now:()=>0});
  const handles=[];
  for (let i=0;i<1000;i++) {
    render(view,s,tree(i*2));
    handles.push(view.motion.get('open').finished);
    render(view,s,tree(i*2+1));
    handles.push(view.motion.get('open').finished);
    render(view,s,null);
    assert.equal(view.motion.get('open'),undefined);
    assert.equal(view.nextUpdateIn(),undefined);
  }
  assert.ok((await Promise.all(handles)).every(status=>status==='cancelled'));
});

test('queued keys need no animation timers and idle input remains cancellable', async t => {
  const tr = new MemoryTransport({cells:true});
  const session = new TerminalSession(tr);
  t.after(()=>session.close());
  const timer = t.mock.method(globalThis,'setTimeout');
  const drained = Promise.withResolvers();
  for (const ch of 'abc') tr.send({name:'char',ch});
  let ctx, seen = '';
  const frames = [];
  const done = runApp(session,ui=>runView(ui,c=>{
    ctx = c;
    return tree(0);
  },{
    now:()=>0, maxKeysPerTurn:8, coalesceFrames:true,
    onKey:({key})=>{ seen += key.ch; },
    onFrame:()=>{
      frames.push([seen,timer.mock.callCount()]);
      if (seen === 'abc') drained.resolve();
    },
  }));
  await drained.promise;
  assert.deepEqual(frames,[['',0],['a',0],['ab',0],['abc',0]]);
  assert.equal(timer.mock.callCount(),1);
  assert.equal(session.reading,true);
  ctx.exit();
  await done;
  assert.equal(session.reading,false);
  assert.equal(session.queue.length,0);
});

test('a burst advances every motion sample, marker and focused edit between flushes', async t => {
  const tr = new MemoryTransport({cells:true,cols:16,rows:2});
  const session = new TerminalSession(tr);
  t.after(()=>session.close());
  const spec = {id:'progress',tracks:[
    {target:'dot',property:'x',from:0,to:8,durationMs:80},
  ],markers:[{name:'early',atMs:20},{name:'late',atMs:70}]};
  const samples = [], frames = [], cues = [];
  let now = 0, value = '';
  const done = runApp(session,ui=>runView(ui,()=>[
    h(Timeline,{spec,onMarker:name=>cues.push([name,value])},
      h('text',{id:'dot',w:1,h:1},'*')),
    h('input',{id:'field',y:1,h:1,value,onChange:e=>{value=e.value; now+=10;}}),
  ],{
    now:()=>now, coalesceFrames:true, maxKeysPerTurn:4, maxTurnMs:1000,
    onFrame:({coalesced})=>{
      samples.push([ui.screen.ch.indexOf('*'),ui.screen.cursor.x]);
      if (!coalesced) {
        const [frame] = tr.take();
        frames.push([frame.ch.indexOf('*'),frame.ch.slice(16).join('').trim()]);
      }
    },
    onKey:({key},ctx)=>{ if (key.name==='escape') ctx.exit(); },
  }));
  for (const ch of 'abcdefgh') tr.send({name:'char',ch});
  tr.send({name:'escape'});
  await done;
  assert.deepEqual(samples,Array.from({length:9},(_,i)=>[i,i]));
  assert.deepEqual(frames,[[0,''],[4,'abcd'],[8,'abcdefgh']]);
  assert.deepEqual(cues,[['early','ab'],['late','abcdefg']]);
});

test('a retained JSX owner checks every new subtree and rebinds cues without restarting', () => {
  let ms = 0;
  const view = createView({now:()=>ms,motion:{maxTracks:2}}), screen = new Screen(12,1), log = [];
  render(view,screen,tree(0,()=>log.push('old')));
  const player = view.motion.get('open');
  ms = 120;
  assert.throws(()=>view.draw(screen,tree(0,42)),/callback/);
  assert.throws(()=>view.draw(screen,h(Timeline,{spec,revision:0},'gone')),/subtree/);
  const over = {...spec,tracks:[...spec.tracks,move]};
  assert.throws(()=>view.draw(screen,h(Timeline,{spec:over,revision:0},pane())),/budget/);
  render(view,screen,tree(0,()=>log.push('new')));
  assert.equal(view.motion.get('open'),player);
  ms = 280;
  render(view,screen,tree(0,()=>log.push('new')));
  assert.deepEqual(log,['new']);
  view.dispose();
});
