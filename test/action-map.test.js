import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as turn} from 'node:timers/promises';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createElement as h,runView} from '@lowtolerance/taf';
import {captureApp,assertCleanCapture} from '@lowtolerance/taf/testing';
import {runApp} from '@lowtolerance/taf/runtime';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {TerminalSession} from '@lowtolerance/taf/session';
import {Screen} from '@lowtolerance/taf/term/screen';
import {actionKeys} from '../src/dev/web/responsive.js';
import {cleanInput,startServer} from '../src/dev/server.js';

const actions={left:['a','left'],fire:['space']};
const draw=()=>h('text',{},'Ready');
test('ANSI, UTF-8, plain and ordinary web input use identical discrete keyboard actions',async()=>{
  for (const [profile,plain] of [['ansi',false],['ansi',true],['modern',false],['web',false]]) {
    const log=[];
    const result=await captureApp(ui=>runView(ui,draw,{
      actions,
      onAction({name,phase},ctx) {
        assert.equal(ctx.actions.held(name),false);
        log.push(name+' '+phase);
      },
      onKey({key},ctx) { log.push(key.name); if (key.name==='escape') ctx.exit(); },
    }),{profile,plain,mouse:false,steps:[{key:'a'},{key:'left'},{key:'space'},{advance:500},{key:'escape'}]});
    assert.deepEqual(log,['left tap','left tap','fire tap','escape']);
    assert.equal(result.exited,true);
    assertCleanCapture(result);
  }
});

test('bindings are bounded and require an explicit cell grant for key phases',async()=>{
  for (const map of [{fire:[]},{fire:['a'],aim:['a']},{fire:['A']},
    {fire:Array.from({length:129},(_,i)=>'key'+i)}])
    await assert.rejects(captureApp(ui=>runView(ui,draw,{actions:map,onAction(){}})),/key|action/i);
  assert.throws(()=>new TerminalSession(new MemoryTransport(),{keyPhases:true}),/cell/);
  const wire=new MemoryTransport({cells:true}), session=new TerminalSession(wire);
  wire.send({name:'left',phase:'release',actionRevision:1});
  assert.equal(session.queue.length,0);
  session.close();
  for (const key of [{name:'left',phase:'press',actionRevision:0},{name:'left',phase:'hold',actionRevision:1},
    {name:'left',phase:'cancel',actionRevision:1}]) assert.equal(cleanInput({type:'keys',keys:[key]}),null);
});

// A dispatch budget can yield between any two queued reports. Wait for
// the reader to request its next event without relying on wall-clock timing.
async function drained(session) {
  for (let i=0;i<64;i++) {
    await turn();
    if (session.reading && !session.queue.length) return;
  }
  assert.fail('Input did not drain');
}

for (const maxKeysPerTurn of [1,16]) test('held aliases, repeats, blur, focus, resize, child handoff and exit share one reader (budget '+maxKeysPerTurn+')',async()=>{
  const wire=new MemoryTransport({cells:true}), session=new TerminalSession(wire,{keyPhases:true});
  let ctx, releases=0;
  const log=[];
  const task=runApp(session,ui=>runView(ui,c=>{
    ctx=c;
    return h('column',{},h('text',{focusable:true,id:'one'},'one'),h('text',{focusable:true,id:'two'},'two'));
  },{
    actions,maxKeysPerTurn,
    onAction({name,phase}) { log.push(name+' '+phase); },
    onKey({key},ctx) {
      if (key.name==='enter') return ui.push(async child=>{
        child.flush();
        const k=await child.key();
        assert.equal(k.name,'escape');
        releases++;
      });
      if (key.name==='escape') ctx.exit();
    },
  }));
  await drained(session);
  let token=wire.take().at(-1).actionRevision;
  const send=(name,phase='press',ch)=>wire.send({name,phase,ch,actionRevision:token});
  assert.ok(token);
  send('left'); send('left'); send('char','press','a'); send('char','press',' ');
  send('left','release');
  await drained(session);
  assert.ok(ctx.actions.held('left') && ctx.actions.held('fire'));
  send('char','release','a'); send('char','release','a'); send('cancel','cancel');
  await drained(session);
  assert.deepEqual(log,['left press','fire press','left release']);
  assert.equal(ctx.actions.held('fire'),false);
  send('left'); wire.send({name:'tab'});
  await drained(session);
  assert.equal(ctx.actions.held('left'),false);
  send('left');
  await drained(session);
  assert.equal(ctx.actions.held('left'),true);
  wire.resize(60,15);
  await drained(session);
  assert.equal(ctx.actions.held('left'),false);
  send('left');
  await drained(session);
  assert.equal(ctx.actions.held('left'),false);
  token=wire.take().at(-1).actionRevision;
  send('left'); wire.send({name:'enter'}); send('left','release');
  await drained(session);
  assert.equal(ctx.actions.held('left'),false);
  assert.equal(wire.take().at(-1).actionRevision,undefined);
  wire.send({name:'escape'});
  await drained(session);
  assert.equal(releases,1);
  const resumed=wire.take().at(-1).actionRevision;
  assert.ok(resumed>token);
  token=resumed;
  send('left'); wire.send({name:'escape'});
  await task;
  assert.equal(ctx.actions.held('left'),false);
  assert.equal(session.reading,false);
  session.close();
});

test('pointer cancellation, stale releases after resize and keyboard equivalent',async()=>{
  const wire=new MemoryTransport({cells:true}), session=new TerminalSession(wire,{mouse:true,keyPhases:true});
  const events=[];
  const task=runApp(session,ui=>runView(ui,()=>h('surface',{
    id:'area',frame:new Screen(12,5),focusable:true,
    onDrag:e=>events.push(e.action),onPointer:()=>events.push('tap'),
  }),{pointer:true,actions,onAction:e=>events.push(e.phase),onKey:(_,ctx)=>ctx.exit()}));
  await turn();
  const revision=wire.take().at(-1).pointerRevision;
  assert.ok(revision);
  const send=(action,col)=>wire.send({kind:'pointer',action,revision,col,row:1,
    shift:false,alt:false,ctrl:false,button:0,deltaRows:0});
  send('press',1); send('move',2); send('cancel',2); send('release',3);
  await turn();
  assert.deepEqual(events,['move']);
  send('press',1); send('move',2);
  await turn();
  wire.resize(70,20);
  await turn();
  send('release',3);
  wire.send({name:'char',ch:' '});
  wire.send({name:'escape'});
  await task;
  assert.deepEqual(events,['move','move','tap']);
  session.close();
});

test('preview keyboard edges and focus cancellation reach the worker through the input queue',async()=>{
  const project=mkdtempSync(join(tmpdir(),'taf-actions-'));
  const entry=join(project,'app.mjs');
  const moduleURL=new URL('../src/index.js',import.meta.url).href;
  writeFileSync(entry,`
    import {createElement as h,runView} from ${JSON.stringify(moduleURL)};
    export default ui=>runView(ui,ctx=>h('text',{},ctx.actions.held('left')?'Moving':'Ready'),{
      actions:{left:['left']},onAction(){}
    });`);
  let server;
  const abort=new AbortController();
  const timer=setTimeout(()=>abort.abort(),20000);
  try {
    server=await startServer({project,apps:[{entry,exportName:'default',icon:'app'}],watch:false,port:0});
    const stream=await fetch(server.url+'/events?app=0&cols=40&rows=12',{signal:abort.signal});
    assert.equal(stream.status,200);
    const reader=stream.body.pipeThrough(new TextDecoderStream()).getReader();
    let pending='';
    async function next() {
      while (!pending.includes('\n\n')) {
        const {done,value}=await reader.read();
        assert.equal(done,false);
        pending+=value;
      }
      const i=pending.indexOf('\n\n'), row=pending.slice(0,i);
      pending=pending.slice(i+2);
      const message=JSON.parse(row.slice(6));
      assert.notEqual(message.type,'failure',message.message);
      return message;
    }
    const {id,generation}=await next(), frame=await next();
    assert.ok(frame.actionRevision);
    const outgoing=[];
    const keys=actionKeys(()=>frame,data=>outgoing.push(data));
    const e={code:'ArrowLeft'};
    keys.down(e,{name:'left'}); keys.up(e); keys.down(e,{name:'left'}); keys.cancel(); keys.up(e);
    assert.equal(outgoing.length,4);
    const expected=['Moving','Ready','Moving','Ready'];
    for (const data of outgoing) {
      const response=await fetch(server.url+'/input',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({id,generation,...data}),signal:abort.signal});
      assert.equal(response.status,204);
      assert.equal((await next()).ch.join('').trim(),expected.shift());
    }
  } finally {
    clearTimeout(timer);
    abort.abort();
    await server?.close();
    rmSync(project,{recursive:true,force:true});
  }
});
