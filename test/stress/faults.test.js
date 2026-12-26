import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {runView,createElement as h,Timeline} from '@lowtolerance/taf';
import {createInvocation} from '@lowtolerance/taf/host';
import {createHub} from '@lowtolerance/taf/interop';
import {createSettings} from '@lowtolerance/taf/settings';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession,Disconnected} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';

const spec = {id:'loading',loop:true,tracks:[{target:'line',property:'x',from:0,to:6,durationMs:300}]};

test('simultaneous blocked writers, reader overflow and connection loss release all callers',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const batch = [];
  try {
    for (let i=0;i<48;i++) {
      const tr = new MemoryTransport({cells:true,capacity:1});
      const session = new TerminalSession(tr,{maxKeys:4,diagnostics:true});
      const c = {tr,session,seen:''};
      batch.push(c);
      c.done = runApp(session,ui=>runView(ui,({motion})=>{
        c.motion=motion;
        return h(Timeline,{spec},h('text',{id:'line'},'Seen '+c.seen));
      },{
        onKey({key},{exit}) {
          if (key.name==='escape') exit();
          else c.seen+=key.ch;
        },
      })).catch(e=>{c.error=e;});
      assert.equal(session.reading,true);
      tr.send({name:'char',ch:'a'});
      if (i%4===0) tr.close();
      if (i%4===1) for(let j=0;j<6;j++) tr.send({name:'char',ch:'b'});
    }
    await turn();
    // Recover one quarter. Leave the rest to expire on the blocked-write deadline.
    for (let i=3;i<batch.length;i+=4) {
      const {tr,session}=batch[i];
      tr.take();
      assert.match(tr.take().at(-1).ch.join(''),/Seen a/);
      assert.ok(session.diagnostics.deferredFlushes>0);
      tr.send({name:'escape'});
    }
    await turn();
    t.mock.timers.tick(5001);
    await Promise.all(batch.map(c=>c.done));
    for (const [i,{tr,session,motion,error,seen}] of batch.entries()) {
      assert.equal(session.reading,false);
      assert.equal(session.queue.length,0);
      assert.equal(session.diagnostics.overflows,Number(i%4===1));
      assert.equal(motion.get('loading'),undefined);
      if (i%4===3) {
        assert.equal(error,undefined);
        assert.equal(seen,'a');
      } else assert.ok(error instanceof Disconnected);
      session.close();
      assert.deepEqual(tr.eventNames(),[]);
      tr.take();
    }
    t.mock.timers.tick(10000);
    for (const c of batch) assert.equal(c.tr.take().length,0);
  } finally {
    for (const c of batch) c.session.close();
    await Promise.allSettled(batch.map(c=>c.done));
  }
});

test('revoked app generations drop pending events, cancel voices and reject stale writes',async()=>{
  const hub = createHub({canSee:()=>true}), topic = 'test.message.v1';
  const sender = hub.open({tenant:'lab',user:'sender',app:'lab.feed',publish:[topic]});
  const preferences = createSettings();
  let voices = 0, stale = 0, delivered = 0;
  const adapter = {start(){voices++;},stop(){voices--;throw Error('backend gone');}};
  const receiver = hub.open({tenant:'lab',user:'healthy',app:'lab.other',subscribe:[topic]});
  receiver.subscribe(topic,()=>{delivered++;});
  for(let generation=1;generation<=20;generation++) {
    const batch = Array.from({length:32},(_,i)=>{
      const scope = createInvocation({tenant:'lab',app:'lab.reader',user:'user'+i,generation},
        {interop:{hub,subscribe:[topic]},preferences,
          audio:{adapter,assets:['enter'],consent:true,granted:true,effects:true}});
      scope.services.interop.subscribe(topic,()=>{stale++;});
      scope.services.audio.play('enter');
      return scope;
    });
    assert.equal(voices,32);
    sender.notify(topic,'Update');
    for (const c of batch) {
      c.dispose();
      c.dispose();
      assert.throws(()=>c.services.preferences.update(1,()=>generation),/abort/i);
    }
    await turn();
    assert.equal(voices,0);
    assert.equal(stale,0);
    assert.equal(delivered,generation);
    assert.equal(hub.stats().ports,2);
    assert.equal(hub.stats().queued,0);
  }
  sender.close();
  receiver.close();
  const {ports,leases,subscriptions,queued} = hub.stats();
  assert.deepEqual([ports,leases,subscriptions,queued],[0,0,0,0]);
});
