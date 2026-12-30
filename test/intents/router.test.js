import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {defineIntent,intentsFor,openItem,viewDocument} from '@lowtolerance/taf/intents';
import {intentHost} from '../../scripts/fixtures/intent-host.mjs';

const source = 'studio.writer', target = 'studio.reader';
const caller = {tenant:'club',user:'guest'};
const item = openItem(target), view = viewDocument(target,['text/plain']);
const routes = [{name:'watch',path:'/watch/:id',intent:item,input:to=>to.params.id}];
const deny = /denied|unavailable/i;
const all = ()=>true;
function setup(t,{writer,reader,apps={},contracts=[item,view],authorize,options={},resources,limits}={}) {
  const fixture = intentHost({apps:{
    [source]:{app:writer,actions:['open']},
    [target]:{app:reader,actions:['open','view-document']},...apps,
  },intents:{contracts,authorize:all,...options},authorize,resources,limits});
  t.after(fixture.close);
  function run(actor=caller) {
    const transport = new MemoryTransport({cells:true});
    const session = new TerminalSession(transport);
    t.after(()=>session.close());
    return fixture.host.catalog(actor).launch(source,(app,s)=>runApp(session,app,s));
  }
  return {...fixture,run};
}

test('signed discovery and calls require the exact host action, two grants and both caller policies',async t=>{
  const seen = [], wrong = openItem('studio.unsupported'), ungranted = openItem('studio.legacy');
  let block,entries = 0;
  const {run,events} = setup(t,{
    contracts:[item,wrong,ungranted],
    apps:{[wrong.app]:{app:assert.fail},[ungranted.app]:{app:assert.fail,actions:['open'],grants:[]}},
    authorize:d=>!(d.app===target && d.action===block),
    options:{authorize:d=>{ seen.push(d); return d.operation!==block && d.user===caller.user; }},
    writer:async ui=>{
      assert.throws(()=>intentsFor({...ui}),deny);
      const port = intentsFor(ui);
      assert.equal(port.incoming,null);
      assert.deepEqual(port.discover(),[{app:target,label:target,action:'open',version:1,accepts:[],requiresDocument:false}]);
      await assert.rejects(port.invoke(wrong,'page'),deny);
      await assert.rejects(port.invoke(ungranted,'page'),deny);
      assert.throws(()=>port.receive(item),deny);
      for (block of ['launch','grant','service','send','receive']) {
        assert.deepEqual(port.discover(),[]);
        await assert.rejects(port.invoke(item,'page'),deny);
      }
      block = undefined;
      return port.invoke(item,'private-page');
    },
    reader:ui=>{
      entries++;
      const port = intentsFor(ui);
      assert.deepEqual(port.incoming,{app:target,action:'open',version:1});
      assert.deepEqual(port.receive(openItem(target)),{source,input:'private-page'});
      return 'opened';
    },
  });
  assert.equal(await run(),'opened');
  assert.equal(entries,1);
  assert.ok(seen.every(q=>q.source===source && q.target===target && q.user===caller.user &&
    q.tenant===caller.tenant && q.sourcePublisher==='fixture.studio' && q.targetDigest.length===64));
  assert.ok(events().some(e=>e.app===target && e.peer===source && e.operation==='reply'));
  assert.doesNotMatch(JSON.stringify(events()),/private-page/);
});

test('host validators, strict JSON, action versions and message sizes survive untrusted arguments and replies',async t=>{
  let accessed = 0,received = 0;
  const getter = {get text(){ accessed++; return 'hidden'; }};
  const object = defineIntent({app:target,action:'open',version:2,
    input:v=>typeof v?.text==='string',output:v=>typeof v?.text==='string'});
  const impostor = defineIntent({...object,input:all,output:all});
  const {run,host} = setup(t,{contracts:[object],resources:{limits:{maxBytes:48}},
    writer:async ui=>{
      const p=intentsFor(ui);
      await assert.rejects(p.invoke(item,'slug'),deny);
      await assert.rejects(p.invoke({...object},{text:'forged'}),deny);
      for (const bad of [getter,new Proxy({text:'x'},{}),{user:'admin'},{text:'x'.repeat(48)},undefined])
        await assert.rejects(p.invoke(impostor,bad),deny);
      for (const text of ['long','throws','getter','invalid'])
        await assert.rejects(p.invoke(impostor,{text}),e=>deny.test(e.message) && !e.message.includes('hidden'));
      const payload = {text:'same'};
      const result = await p.invoke(object,payload);
      assert.deepEqual(payload,{text:'same'});
      return result;
    },
    reader:ui=>{
      received++;
      const port = intentsFor(ui);
      const {input}=port.receive(object);
      if (input.text==='throws') throw Error('hidden');
      if (input.text==='long') return {text:'x'.repeat(50)};
      if (input.text==='getter') return getter;
      if (input.text==='invalid') return 'hidden';
      input.text='changed';
      assert.equal(port.receive(object).input.text,'same');
      return input;
    },
  });
  assert.deepEqual(await run(),{text:'changed'});
  assert.equal(accessed,0);
  assert.equal(received,5);
  assert.equal(host.active,0);
});

test('a host-enforced spectator delay covers direct calls, both route aliases, and history replay',async t=>{
  let now=0,allowed=true;
  const opened = [];
  const {run,events} = setup(t,{
    options:{routes:[...routes,{...routes[0],name:'alias',path:'/arena/:id'}],
      authorizeInput:(decision,input)=>decision.user==='guest' && allowed &&
        (input==='lobby' || (input==='private-match' && now>=120000))},
    writer:async ui=>{
      const p=intentsFor(ui), n=p.navigation;
      assert.equal(n.register,undefined);
      now=119999;
      assert.equal(await n.open('/arena/private-match'),false);
      await assert.rejects(p.invoke(item,'private-match'),deny);
      now++;
      assert.equal(await n.open('/watch/PRIVATE-MATCH'),true);
      assert.equal(await n.open('/arena/lobby'),true);
      allowed=false;
      assert.equal(await n.back(),false);
      assert.equal(n.current.path,'/arena/lobby');
      allowed=true;
      assert.equal(await n.back(),true);
    },
    reader:ui=>{opened.push(intentsFor(ui).receive(item).input);return 'opened';},
  });
  await run();
  assert.deepEqual(opened,['private-match','lobby','private-match']);
  assert.doesNotMatch(JSON.stringify(events()),/private-match|lobby/);
});

test('document grants bind the specific action, issuer, receipt, revision and child lifetime',async t=>{
  let revision=1,oldDoc,entered=0,permission=true;
  const other = defineIntent({...view,version:2});
  const {run,bindings,events} = setup(t,{
    contracts:[view,other],
    options:{authorize:d=>permission || d.operation!=='read',
      exchange:{read:(scope,ref)=>ref==='draft' && scope.target===target && scope.source===source
        ? {type:'text/plain',revision,data:'confidential'} : undefined}},
    writer:async ui=>{
      const p=intentsFor(ui);
      const ticket=p.share(view,'draft');
      assert.equal(ticket.data,undefined);
      await assert.rejects(p.invoke(other,null,ticket),deny);
      await assert.rejects(p.invoke(view,null,{...ticket}),deny);
      await assert.rejects(p.invoke(view,null),deny);
      assert.equal(await p.invoke(view,null,ticket),'opened');
      assert.throws(()=>oldDoc.read(),deny);
      await assert.rejects(p.invoke(view,null,ticket),deny);
      const stale=p.share(view,'draft');
      revision++;
      await assert.rejects(p.invoke(view,null,stale),deny);
      const withdrawn=p.share(view,'draft');
      withdrawn.revoke();
      await assert.rejects(p.invoke(view,null,withdrawn),deny);
      const changed=p.share(view,'draft');
      bindings.get(target).app=assert.fail;
      await assert.rejects(p.invoke(view,null,changed),deny);
    },
    reader:ui=>{
      entered++;
      const req=intentsFor(ui).receive(view);
      oldDoc=req.document;
      assert.equal(oldDoc.read(),'confidential');
      permission=false;
      assert.throws(()=>oldDoc.read(),deny);
      permission=true;
      return 'opened';
    },
  });
  await run();
  assert.equal(entered,1);
  assert.doesNotMatch(JSON.stringify(events()),/confidential|draft/);
});

test('ports and tickets cannot move between callers or survive the sender',async t=>{
  const ready=Promise.withResolvers(),done=Promise.withResolvers();
  let port,ticket,count=0;
  const {run}=setup(t,{
    options:{exchange:{read:s=>({type:'text/plain',data:s.user,revision:1})}},
    writer:async ui=>{
      if (++count===1) {
        port=intentsFor(ui);
        ticket=port.share(view,'draft');
        ready.resolve();
        await done.promise;
      } else {
        await assert.rejects(intentsFor(ui).invoke(view,null,ticket),deny);
      }
    },reader:assert.fail,
  });
  const first=run();
  await ready.promise;
  try { await run({...caller,user:'another'}); }
  finally { done.resolve(); await first; }
  assert.throws(()=>port.discover(),deny);
  await assert.rejects(port.invoke(item,'example'),deny);
});

test('a live intent is revoked on refresh when the per-item grant changes',async t=>{
  const ready=Promise.withResolvers();
  let allowed=true;
  const {run,host}=setup(t,{
    options:{authorizeInput:()=>allowed},
    writer:async ui=>{
      await assert.rejects(intentsFor(ui).invoke(item,'lobby'),deny);
      assert.equal(ui.signal.aborted,false);
      return 'back';
    },
    reader:ui=>{ready.resolve();return ui.key();},
  });
  const result=run();
  await ready.promise;
  assert.equal(host.active,2);
  allowed=false;
  host.refresh();
  assert.equal(await result,'back');
  assert.equal(host.active,0);
});

test('reply checks active policy and rereads signed trust even before the next refresh',async t=>{
  for (const mode of ['deny','withdraw','throw','promise']) {
    let allowed=true;
    const {run,withdraw,host}=setup(t,{
      options:{authorize:d=>{
        if (allowed || d.operation!=='reply') return true;
        if (mode==='throw') throw Error('secret');
        if (mode==='promise') return Promise.reject(Error('secret'));
        return false;
      }},
      writer:async ui=>{await assert.rejects(intentsFor(ui).invoke(item,'a'),deny);},
      reader:()=>{ if (mode==='withdraw') withdraw(); else allowed=false; return 'opened'; },
    });
    await run();
    assert.equal(host.active,0);
  }
});

test('concurrent requests, recursive calls and nested depth fail closed without disturbing the parent',async t=>{
  const next=openItem('studio.third'),back=openItem(source);
  const {run}=setup(t,{contracts:[item,back,next],options:{maxDepth:2},
    apps:{[next.app]:{actions:['open'],app:assert.fail}},
    writer:async ui=>{
      const p=intentsFor(ui);
      await assert.rejects(p.invoke(back,'x'),deny);
      const pending=p.invoke(item,'a');
      await assert.rejects(p.invoke(item,'b'),deny);
      assert.equal(await pending,'opened');
    },
    reader:async ui=>{
      const p=intentsFor(ui);
      assert.deepEqual(p.discover(),[]);
      await assert.rejects(p.invoke(back,'x'),deny);
      await assert.rejects(p.invoke(next,'x'),deny);
      return 'opened';
    },
  });
  await run();
});

test('calls share the W7 budget with other services and sessions cannot synthesize ports',async t=>{
  const {run}=setup(t,{
    resources:{limits:{maxCalls:2}},
    apps:{[source]:{grants:['intents','data'],app:async ui=>{
      const p=intentsFor(ui);
      ui.services.data.read();
      await assert.rejects(p.invoke(item,'../bad'),deny);
      await assert.rejects(p.invoke(item,'ok'),deny);
    }}},reader:assert.fail,
  });
  await run();
  assert.throws(()=>intentsFor({services:{intents:{}}}),deny);
});

test('invalid contracts, ambiguous routes, handler collisions and async authority fail closed',async t=>{
  for (const app of ['App','a.','a/b','app.a?b']) assert.throws(()=>openItem(app));
  for (const version of [0,65536,1.1,'1']) assert.throws(()=>defineIntent({...item,version}));
  assert.throws(()=>viewDocument(target,[]));
  const base={writer:()=>{},reader:assert.fail};
  for (const options of [{contracts:[item,item]},{routes:[...routes,...routes]},
    {routes:[{...routes[0],intent:view}]},{contracts:[]},{maxDepth:17},{authorize:false}])
    assert.throws(()=>setup(t,{...base,options}));
  assert.throws(()=>setup(t,{...base,resources:{operations:[{service:'intents',operation:'read',handle:all}]}}));
  const {run}=setup(t,{reader:assert.fail,options:{authorize:async()=>true},
    writer:async ui=>{await assert.rejects(intentsFor(ui).invoke(item,'a'),deny);}});
  await run();
});

test('discover hides unusable document actions without a provider or access at either end',async t=>{
  let blocked,reads=0;
  for (const enabled of [false,true]) {
    const {run}=setup(t,{contracts:[view],
      authorize:q=>q.action!=='service' || q.operation!==blocked,
      options:{exchange:enabled ? {read(){reads++;}} : undefined},
      writer:ui=>{
        const p=intentsFor(ui);
        blocked=undefined;
        assert.equal(p.discover().length,enabled ? 1 : 0);
        for (blocked of ['share','read']) {
          assert.deepEqual(p.discover(),[]);
          assert.throws(()=>p.share(view,'draft'),deny);
        }
      },reader:assert.fail,
    });
    await run();
  }
  assert.equal(reads,0);
});

test('a denied per-item share and withdrawn signing key stop document access before the next poll',async t=>{
  for (const mode of ['policy','withdraw']) {
    let blocked=false,entered=false,denied=false;
    const {withdraw,run}=setup(t,{contracts:[view],
      options:{authorizeInput:(q,v)=>v===null && !(blocked && q.operation==='share'),
        exchange:{read:()=>({revision:1,type:'text/plain',data:'notes'})}},
      writer:async ui=>{
        const p=intentsFor(ui);
        const result=p.invoke(view,null,p.share(view,'draft'));
        if (mode==='withdraw') await assert.rejects(result,deny);
        else assert.equal(await result,'cancelled');
      },
      reader:ui=>{
        entered=true;
        const {document}=intentsFor(ui).receive(view);
        if (mode==='withdraw') withdraw();
        else blocked=true;
        assert.throws(()=>document.read(),deny);
        denied=true;
        return 'cancelled';
      },
    });
    await run();
    assert.ok(entered && denied);
  }
});
