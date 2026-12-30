import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setImmediate as turn} from 'node:timers/promises';
import {debugSession,formatDebug} from '@lowtolerance/taf/dev';
import {createAudio} from '@lowtolerance/taf/audio';
import {createHub} from '@lowtolerance/taf/interop';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {createElement as h,runView,Timeline} from '@lowtolerance/taf';
import {startServer} from '../../src/dev/server.js';

function caller(t,options={},settings={}) {
  const wire = new MemoryTransport({cells:true,cols:32,rows:8,...options});
  const session = new TerminalSession(wire,settings);
  t.after(()=>session.close());
  return {wire,session};
}

test('debug reports are opt-in, local, bounded and detached from app lifetime',async t=>{
  const {session} = caller(t);
  for (const options of [{capacity:0},{capacity:257},{capacity:1.2},{generation:-1},{budgetMs:NaN}])
    assert.throws(()=>debugSession(session,options),RangeError);
  assert.throws(()=>debugSession({}),/session/);
  const d = debugSession(session,{capacity:3,generation:12});
  assert.throws(()=>debugSession(session),/already attached/);
  assert.throws(()=>d.step(-1),RangeError);
  assert.throws(()=>d.log('warn','arbitrary text'),TypeError);
  assert.throws(()=>d.log('info','GOOD',NaN),TypeError);
  d.step(7);
  d.log('info','OPEN');
  d.log('warn','RETRY',2);
  d.settle();
  const report = d.snapshot();
  assert.equal(report.dropped,2);
  assert.deepEqual(report.events.map(e=>[e.seq,e.step,e.name ?? e.phase]),[[3,7,'OPEN'],[4,7,'RETRY'],[5,7,'settled']]);
  assert.match(formatDebug(report),/log warn RETRY 2/);
  report.events[0].name='renamed';
  report.frame.cols = 9999;
  assert.equal(d.snapshot().events[0].name,'OPEN');
  d.close();
  const final = d.snapshot();
  assert.equal(final.frame.cols,32);
  d.close();
  const next = debugSession(session);
  session.flush();
  session.close();
  assert.equal(next.snapshot().closed,true);
  assert.equal(next.snapshot().frames,1);
  assert.deepEqual(d.snapshot(),final);
  assert.throws(()=>debugSession(session),/open/);
  next.close();
});

test('counts style-only edits, coalesced flushes, input pressure and wire bytes',async t=>{
  const {wire,session} = caller(t,{capacity:1},{maxKeys:1});
  const d = debugSession(session);
  session.flush();
  session.screen.put(1,2,'X');
  session.flush();
  session.screen.put(1,2,'X',{fg:3});
  session.flush();
  assert.equal(d.snapshot().frames,1);
  wire.take();
  const second = d.snapshot();
  assert.deepEqual(second.events.filter(e=>e.kind==='frame').map(e=>e.changedCells),[256,1]);
  assert.equal(second.transport.cells,512);
  assert.equal(second.transport.deferredFlushes,2);
  assert.equal(second.transport.blockedWrites,2);
  wire.take();
  session.screen.put(1,2,'X',{fg:2});
  session.flush();
  assert.equal(d.snapshot().frame.changedCells,1);
  wire.take();
  session.flush();
  assert.equal(d.snapshot().frame.changedCells,0);
  wire.send({name:'enter'});
  wire.send({name:'enter'});
  const overflow = d.snapshot();
  assert.equal(overflow.transport.queueHighWater,1);
  assert.equal(overflow.transport.overflows,1);
  assert.equal(overflow.closed,true);
  d.close();
  const bytes = caller(t,{cells:false,caps:makeCaps('ansi')});
  const other = debugSession(bytes.session);
  bytes.session.screen.put(1,1,'hidden-label');
  bytes.session.flush();
  const report = other.snapshot();
  assert.equal(report.transport.bytes,Buffer.concat(bytes.wire.take()).length);
  assert.ok(report.transport.bytes>0 && report.transport.cells===0);
  assert.doesNotMatch(JSON.stringify(report),/hidden-label/);
  other.close();
});

test('service events use granted per-app handles and never retain payloads, assets or failure text',async t=>{
  const {session} = caller(t);
  const hub = createHub({canSee:()=>true});
  const topic = 'private.broadcast.v1';
  const port = hub.open({app:'privateApp',user:'privateUser',publish:[topic],subscribe:[topic],grants:['watch','presence']});
  const other = hub.open({app:'other',user:'privateUser',publish:[topic]});
  let end;
  const audio = createAudio({granted:true,consent:true,effects:true,assets:['private-voice'],
    adapter:{start(_,id,ended){end=ended;},pause(){},resume(){},stop(){}}});
  const d = debugSession(session);
  await runApp(session,async ui=>{
    const p = ui.services.interop;
    const off = p.watch(()=>{});
    p.enter();
    const unsub = p.subscribe(topic,async ()=>{throw Error('private failure');});
    assert.equal(d.snapshot().subscriptions,2);
    other.publish(topic,'private message');
    p.publish(topic,'private echo');
    await turn();
    unsub(); unsub();
    off(); off();
    const v = audio.play('private-voice');
    v.pause(); v.resume(); end(); end();
    audio.play('private-voice');
    audio.mute();
    audio.play('private-voice');
    p.subscribe(topic,()=>{});
    p.close();
  },{interop:port,audio});
  other.close();
  audio.dispose();
  const report = d.snapshot();
  const phases = kind=>report.events.filter(e=>e.kind===kind).map(e=>e.phase);
  assert.equal(report.subscriptions,0);
  assert.equal(report.depth,0);
  assert.deepEqual(phases('subscription'),['watch','subscribe','unsubscribe','unwatch','subscribe','unsubscribe']);
  assert.deepEqual(phases('event'),['publish','presence','deliver','deliver','failure','failure']);
  assert.deepEqual(phases('audio'),['start','pause','resume','end','start','mute','stop','drop']);
  assert.doesNotMatch(JSON.stringify(report),/private/i);
  d.close();
});

test('ambiguous grants are suppressed and app faults have no error payload',async t=>{
  const a = caller(t), b = caller(t);
  const first = debugSession(a.session), second = debugSession(b.session);
  const audio = createAudio();
  await runApp(a.session,async ()=>{
    await assert.rejects(runApp(b.session,async ()=>{
      audio.mute();
      throw Error('private failure');
    },{audio}),/private failure/);
    audio.mute(false);
  },{audio});
  audio.mute();
  const events = d=>d.snapshot().events.filter(e=>['audio','fault'].includes(e.kind)).map(e=>e.phase);
  assert.deepEqual(events(first),['unmute']);
  assert.deepEqual(events(second),['application']);
  assert.doesNotMatch(JSON.stringify(second.snapshot()),/private/);
  first.close();
  second.close();
});

test('an ordinary caller also prevents attribution of a shared grant, in either order',async t=>{
  const a = caller(t), b = caller(t);
  const first = debugSession(a.session);
  const audio = createAudio();
  const shared = async ()=>{ audio.mute(); };
  await runApp(b.session,()=>runApp(a.session,shared,{audio}),{audio});
  await runApp(a.session,async ()=>{
    await runApp(b.session,shared,{audio});
    audio.mute(false);
  },{audio});
  assert.deepEqual(first.snapshot().events.filter(e=>e.kind==='audio').map(e=>e.phase),['unmute']);
  first.close();
});

test('motion totals include tracks beyond the component detail limit',async t=>{
  const {session} = caller(t);
  const d = debugSession(session);
  let exit;
  const done = runApp(session,ui=>runView(ui,ctx=>{
    exit = ctx.exit;
    return h('stack',null,Array.from({length:33},(_,i)=>{
      const id = 'item'+i;
      const spec = {id:'motion'+i,loop:true,tracks:[{target:id,property:'x',from:0,to:1,durationMs:1000}]};
      return h(Timeline,{spec},h('text',{id},'item'));
    }));
  },{now:()=>0}));
  const count = d.snapshot().motion.timelines;
  exit?.();
  await done;
  assert.equal(count,33);
  d.close();
});

test('frame budget and animation samples follow committed frames without asset identifiers',async t=>{
  const {session} = caller(t);
  const d = debugSession(session,{budgetMs:0.001});
  const spec = {id:'private',loop:true,tracks:[{target:'privateTarget',property:'x',from:0,to:10,durationMs:1000}]};
  let exit;
  const done = runApp(session,ui=>runView(ui,ctx=>{
    exit = ctx.exit;
    return h(Timeline,{spec},h('text',{id:'privateTarget'},'private label'));
  },{now:()=>0}));
  const report = d.snapshot();
  assert.equal(report.motion.timelines,1);
  assert.equal(report.motion.playing,1);
  assert.equal(report.frame.misses,1);
  assert.ok(report.frame.overBudget);
  assert.doesNotMatch(JSON.stringify(report),/private/);
  exit();
  await done;
  d.close();
});

test('browser debugging only accepts an explicit loopback grant',async t=>{
  const options = {apps:[],watch:false,port:0};
  await assert.rejects(startServer({...options,debug:1}),/boolean/);
  await assert.rejects(startServer({...options,host:'0.0.0.0',debug:true}),/loopback/);
  for (const debug of [false,true]) {
    const server = await startServer({...options,debug,allowedHost:'preview.invalid'});
    t.after(()=>server.close());
    const url = server.url+'/config';
    assert.equal((await (await fetch(url)).json()).debug,debug || undefined);
    if (debug) assert.equal((await fetch(url,{headers:{origin:'https://preview.invalid'}})).status,403);
  }
});
