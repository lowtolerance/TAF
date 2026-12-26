import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {createAnimationClock, createElement as h, runView} from '@lowtolerance/taf';
import {runApp} from '@lowtolerance/taf/runtime';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {TerminalSession} from '@lowtolerance/taf/session';

test('cosmetic time excludes overlapping quiet periods and remains caller-local', () => {
  let now = 0;
  const clock = createAnimationClock({now:()=>now});
  const other = createAnimationClock({now:()=>now});
  now = 100;
  clock.input();
  now = 400;
  clock.input();
  now = 800;
  assert.equal(clock.remaining(),100);
  assert.equal(clock.time(),100);
  assert.equal(other.time(),800);
  now = 950;
  assert.equal(clock.time(),150);
  assert.equal(clock.remaining(),0);
  assert.throws(()=>createAnimationClock({quietMs:-1}),RangeError);
});

test('scroll, external refresh, resize and input share one reader and preserve idle ticks', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const transport = new MemoryTransport({cells:true,capacity:64});
  const session = new TerminalSession(transport);
  t.after(()=>session.close());
  let now=0, ctx, reads=0, renders=0;
  const advance = ms => { now+=ms; t.mock.timers.tick(ms); };
  const row = () => transport.take().at(-1).ch.slice(0,6).join('');
  const done = runApp(session, ui=>runView({
    get screen(){return ui.screen;}, flush:ui.flush,
    key(...args){reads++;return ui.key(...args);},
  }, current=>{
    ctx=current;
    renders++;
    return h('list',{id:'list',w:6,h:2,items:['abcdef','123456']});
  },{tickMs:1200,quietMs:500,now:()=>now,onKey:({key})=>ctx.exit(key.ch)}));
  assert.equal(row(),'> abcd');
  advance(1000); await turn();
  assert.equal(row(),'> bcde');
  assert.equal(renders,1);
  ctx.invalidate(); await turn();
  assert.equal(reads,1);
  advance(200); await turn();
  assert.equal(reads,2);
  assert.equal(renders,3);
  advance(1000);
  ctx.invalidate();
  transport.send({name:'down'});
  transport.resize(100,30);
  await turn();
  const frame=transport.take().at(-1);
  assert.equal(frame.cols,100);
  assert.equal(frame.ch.slice(100,106).join(''),'> 1234');
  assert.equal(reads,4);
  const phase=ctx.animationMs;
  advance(300); ctx.invalidate(); await turn();
  assert.equal(ctx.animationMs,phase);
  advance(250); await turn();
  assert.equal(ctx.animationMs,phase+50);
  transport.send({name:'char',ch:'q'});
  assert.equal(await done,'q');
  assert.equal(session.reading,false);
  transport.take();
  advance(5000); await turn();
  assert.equal(transport.take().length,0);
});

test('128 queued keys yield to another caller and preserve exactly ordered dispatch', async t => {
  const a = new MemoryTransport({cells:true,capacity:256});
  const b = new MemoryTransport({cells:true});
  const first = new TerminalSession(a,{diagnostics:true}), second = new TerminalSession(b);
  t.after(()=>{first.close(); second.close();});
  const sample = [], burst = '0123456789abcdef'.repeat(8);
  let seen = '', otherAt;
  const other = runApp(second,ui=>runView(ui,()=> 'other',{
    onKey:(_,ctx)=>{otherAt=seen.length;ctx.exit();}
  }));
  const work = runApp(first,ui=>runView(ui,()=>String(seen.length),{
    maxKeysPerTurn:8,now:()=>0,coalesceFrames:true,onFrame:s=>sample.push(s),
    onKey:({key},ctx)=>{
      if (key.name==='escape') ctx.exit();
      else seen+=key.ch;
    }
  }));
  setImmediate(()=>b.send({name:'enter'}));
  for (const ch of burst) a.send({name:'char',ch});
  a.send({name:'escape'});
  await Promise.all([work,other]);
  assert.equal(otherAt,8);
  assert.equal(seen,burst);
  assert.equal(sample.filter(s=>s.yieldDue).length,16);
  assert.equal(sample.filter(s=>s.coalesced).length,112);
  assert.equal(first.diagnostics.queueHighWater,128);
  assert.equal(first.diagnostics.overflows,0);
  assert.equal(first.diagnostics.inputSamples,16);
  assert.equal(second.diagnostics,undefined);
});

test('a ready key wins over a simultaneous invalidation', async t=>{
  const tr = new MemoryTransport({cells:true}), session = new TerminalSession(tr);
  t.after(()=>session.close());
  let ctx, renders=0;
  const done=runApp(session,ui=>runView(ui,c=>{ctx=c;renders++;return 'ok';},
    {onKey:()=>ctx.exit()}));
  ctx.invalidate();
  tr.send({name:'enter'});
  await done;
  assert.equal(renders,1);
});

test('diagnostics track blocked output, drain, overflow and no input content', async ()=>{
  const tr=new MemoryTransport({cells:true,capacity:1});
  const session=new TerminalSession(tr,{maxKeys:1,diagnostics:true});
  session.flush();
  tr.send({name:'char',ch:'Ω'});
  await session.key();
  session.flush();
  tr.take();
  assert.equal(session.diagnostics.blockedWrites,2);
  assert.equal(session.diagnostics.deferredFlushes,1);
  assert.equal(session.diagnostics.inputSamples,1);
  tr.send({name:'char',ch:'Ω'});
  tr.send({name:'char',ch:'Ω'});
  assert.equal(session.closed,true);
  assert.equal(session.diagnostics.overflows,1);
  assert.ok(Object.values(session.diagnostics).every(Number.isFinite));
});

test('elapsed budget and retained regions handle stale text, clipping and restore',async ()=>{
  const {createRegions,createDispatchBudget}=await import('@lowtolerance/taf');
  const {Screen}=await import('@lowtolerance/taf/term/screen');
  let now=0;
  const budget=createDispatchBudget({now:()=>now,maxTurnMs:4});
  budget.begin();
  assert.equal(budget.spent(),false);
  now=4;
  assert.equal(budget.spent(),true);
  assert.throws(()=>createDispatchBudget({maxKeysPerTurn:0}),RangeError);
  let builds=0, value='abcde';
  const screen=new Screen(8,2);
  const regions=createRegions((cols,rows)=>({
    art:{x:0,y:0,w:3,h:rows,build:()=>{builds++;return h('text',null,'A界');}},
    field:{x:3,y:0,w:cols-3,h:1,build:()=>h('text',null,value)}
  }));
  assert.equal(regions.render(screen),2);
  assert.equal(regions.render(screen),0);
  value='Z';
  regions.invalidate('field'); regions.invalidate('field');
  assert.equal(regions.render(screen),1);
  assert.equal(builds,1);
  assert.deepEqual(screen.ch.slice(0,8),['A','界','','Z',' ',' ',' ',' ']);
  screen.restore(screen.snapshot());
  assert.equal(regions.render(screen),2);
  screen.resize(9,2);
  assert.equal(regions.render(screen),2);
  assert.throws(()=>regions.invalidate('missing'),RangeError);
  const r={x:0,y:0,w:1,h:1,build:()=>''};
  assert.throws(()=>createRegions(()=>({a:r,b:r})).render(screen),/Overlapping/);
});

test('required updates run during a byte burst even while decorative time is paused', async t => {
  const transport = new MemoryTransport({capacity:256});
  const session = new TerminalSession(transport);
  t.after(()=>session.close());
  const burst = 'abcdefgh'.repeat(16);
  let now=0, seen='', context, required=false, presentedAt;
  const done = runApp(session, ui=>runView(ui, ctx=>{
    context=ctx;
    return (required ? 'updated ' : 'initial ')+seen.length;
  }, {
    now:()=>now, maxTurnMs:8, maxKeysPerTurn:64, quietMs:500, coalesceFrames:true,
    onKey:({key},ctx)=>{
      if (key.name==='enter') return ctx.exit();
      seen+=key.ch;
      now+=2;
    },
    onFrame:({coalesced})=>{
      if (required && !coalesced) presentedAt ??= seen.length;
    }
  }));
  setImmediate(()=>{required=true; context.invalidate();});
  transport.send(Buffer.from(burst+'\r\n'));
  await done;
  assert.equal(seen,burst);
  assert.equal(presentedAt,8);
  assert.equal(context.animationMs,0);
  assert.equal(session.queue.length,0);
});

test('a custom host hint cannot bypass cancellation of a pending read', async t => {
  const tr = new MemoryTransport({cells:true});
  const session = new TerminalSession(tr);
  t.after(()=>session.close());
  let ctx;
  const done = runApp(session,ui=>runView({
    screen:ui.screen, flush:ui.flush, inputPending:true, key:ui.key,
  },c=>{ ctx=c; return 'idle'; }));
  assert.equal(session.reading,true);
  ctx.exit('closed');
  assert.equal(await done,'closed');
  assert.equal(session.reading,false);
});

test('a render invalidation with no incoming key still repaints and releases its reader', async t => {
  const tr = new MemoryTransport({cells:true});
  const session = new TerminalSession(tr);
  t.after(()=>session.close());
  let renders=0;
  await runApp(session,ui=>runView(ui,ctx=>{
    if (++renders === 1) ctx.invalidate();
    else ctx.exit();
    return String(renders);
  }));
  assert.deepEqual(tr.take().map(f=>f.ch[0]),['1','2']);
  assert.equal(session.reading,false);
});

test('only an opted-in, repeated tree can skip intermediate mounts during input bursts',async t => {
  for (const reuseTree of [undefined,true]) {
    const wire = new MemoryTransport({cells:true,capacity:64});
    const session = new TerminalSession(wire);
    t.after(()=>session.close());
    let renders = 0, mounts = 0, keys = 0;
    const panel = label => h(() => {
      mounts++;
      return h('text',{},label);
    });
    let tree = panel('before');
    const done = runApp(session,ui=>runView(ui,()=>{ renders++; return tree; },{
      coalesceFrames:true,reuseTree,now:()=>0,maxKeysPerTurn:8,
      onKey({key},ctx) {
        if (key.name === 'escape') return ctx.exit(keys);
        if (++keys === 4) tree = panel('after');
      },
    }));
    for (let i=0;i<16;i++) wire.send({name:'right'});
    wire.send({name:'escape'});
    assert.equal(await done,16);
    assert.equal(renders,17);
    assert.equal(mounts,reuseTree ? 4 : renders); // initial, replacement and two yields
    assert.deepEqual(wire.take().map(f=>f.ch.join('').trim()),['before','after','after']);
  }
});
