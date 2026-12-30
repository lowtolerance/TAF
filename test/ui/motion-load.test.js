import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {createElement as h,runView,Timeline} from '@lowtolerance/taf';
import {createReveal} from '@lowtolerance/taf/ui/effects';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {Screen} from '@lowtolerance/taf/term/screen';

test('200 callers keep independent snapshots, budgets and keys while one quarter stall',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let now=0;
  function open(index) {
    const stalled=index%4===0, off=index%4===1, cut=index%4===2;
    const transport=new MemoryTransport({cells:true,cols:80,rows:25,capacity:stalled?1:8});
    const session=new TerminalSession(transport);
    const id=String(index).padStart(3,'0');
    const incoming=new Screen(8,2), prior=new Screen(8,2);
    incoming.put(0,0,'new '+id);
    incoming.put(0,1,'new '+id);
    prior.put(0,0,'old '+id);
    prior.put(0,1,'old '+id);
    let context,seen='',draws=0;
    const done=runApp(session,ui=>runView(ui,ctx=>{
      context=ctx;
      const spec=createReveal({id:'change',targets:['message'],transition:'slideDown'},ctx.motion);
      return h(Timeline,{spec},h('surface',{id:'message',frame:incoming,outgoingFrame:prior,
        continueTransition:true}));
    },{
      now:()=>now,motion:{mode:off?'off':'full',maxCompositeCells:cut?8:16},
      onFrame(){draws++;},
      onKey({key},ctx){
        if (key.name==='escape') ctx.exit(seen);
        else seen+=key.ch;
      },
    }));
    return {session,transport,id,context,done,stalled,off,cut,get draws(){return draws;}};
  }
  const peers=Array.from({length:200},(_,i)=>open(i));
  t.after(async()=>{
    for (const p of peers) p.session.close();
    await Promise.allSettled(peers.map(p=>p.done));
  });
  now=120;
  t.mock.timers.tick(120);
  await turn();
  for (const p of peers) {
    assert.ok(p.session.reading);
    assert.equal(p.draws,p.stalled || p.off ? 1:2);
    assert.equal(p.context.motion.stats().cells,p.off || p.cut ? 0:16);
    const rows=p.transport.take().at(-1).ch;
    const expected=p.stalled?'old ':'new ';
    assert.equal(rows.slice(0,7).join(''),expected+p.id);
    assert.equal(rows.slice(80,87).join(''),(p.off || p.cut ? 'new ':'old ')+p.id);
    for (const ch of p.id) p.transport.send({name:'char',ch});
    p.transport.send({name:'escape'});
  }
  const replies=await Promise.all(peers.map(p=>p.done));
  assert.deepEqual(replies,peers.map(p=>p.id));
  for (const p of peers) {
    assert.equal(p.context.motion.get('change'),undefined);
    assert.equal(p.session.reading,false);
    p.transport.take();
    // Drain synchronously flushes the one retained back buffer for a slow peer.
    const final = p.transport.take();
    assert.equal(final.length,p.stalled?1:0);
    if (p.stalled) assert.equal(final[0].ch.slice(0,7).join(''),'new '+p.id);
  }
  now=5000;
  t.mock.timers.tick(4880);
  await turn();
  for (const p of peers) assert.equal(p.transport.take().length,0);
});

test('due cosmetic paints yield to input and withdraw on exit',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const peers=Array.from({length:8},()=>{
    const tr=new MemoryTransport({cells:true,cols:20,rows:2});
    const session=new TerminalSession(tr);
    let frames=0;
    const spec={id:'intro',tracks:[{target:'label',property:'x',from:0,to:4,durationMs:1000}]};
    const done=runApp(session,ui=>runView(ui,()=>h(Timeline,{spec},h('text',{id:'label'},'live')),{
      motion:{fps:20},onFrame(){frames++;},onKey({key},ctx){ctx.exit(key.name);}
    }));
    return {tr,session,done,get frames(){return frames;}};
  });
  t.after(async()=>{
    for (const p of peers) p.session.close();
    await Promise.allSettled(peers.map(p=>p.done));
  });
  t.mock.timers.tick(100);
  await turn();
  assert.equal(peers.filter(p=>p.frames>1).length,1);
  for (const p of peers) p.tr.send({name:'escape'});
  assert.deepEqual(await Promise.all(peers.map(p=>p.done)),peers.map(()=>'escape'));
  const final=peers.map(p=>p.frames);
  await turn();
  assert.deepEqual(peers.map(p=>p.frames),final);
});
