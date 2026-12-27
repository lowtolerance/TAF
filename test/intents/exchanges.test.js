import {test} from 'node:test';
import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {setImmediate as turn} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {createElement as h,createSurface,Surface,runView} from '@lowtolerance/taf';
import {intentsFor,openItem,pasteClipboard,viewDocument} from '@lowtolerance/taf/intents';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {intentHost} from '../../scripts/fixtures/intent-host.mjs';

const caller = {tenant:'demo',user:'pat'};
const menu = 'nightline.menu', deck = 'office.deck';
const text = ['text/plain'], view = viewDocument(deck,text,2), paste = pasteClipboard(deck,text,2);
const item = openItem(deck);
const revision = '52a516c5-18d5-42d8-ac4a-57afd30cb53a';
const deny = /denied|unavailable/i;

// Local interoperability probe only. CI needs no downstream checkout.
const format = process.env.TAF_NIGHTLINE_DECK
  ? await import(pathToFileURL(process.env.TAF_NIGHTLINE_DECK).href) : undefined;

// Disposable, synthetic Nightline and Office bindings. Only the operator
// fixture handles signing, the conference ACL and the selected revision.
function setup(t,{parent,child,intents={},resources}) {
  const fixture = intentHost({
    apps:{
      [menu]:{app:parent},
      [deck]:{app:child,actions:['open','view-document','paste-clipboard'],
        grants:resources ? ['intents','preview'] : ['intents']},
    },
    intents:{contracts:[item,view,paste],
      authorize:q=>q.source===menu && q.target===deck && q.user===caller.user,...intents},
    resources,
  });
  t.after(fixture.close);
  function start(actor=caller,cells=true) {
    const transport = new MemoryTransport({cells,caps:makeCaps(cells ? 'web' : 'ansi'),cols:40,rows:14});
    const session = new TerminalSession(transport);
    const done = fixture.host.catalog({...actor,signal:session.signal}).launch(menu,(app,s)=>runApp(session,app,s));
    t.after(async()=>{session.close();await done.catch(()=>{});});
    return {done,session,transport};
  }
  return {...fixture,start};
}

for (const cells of [false,true]) test('Nightline to Office surface and back on '+(cells ? 'cells' : 'CP437')+
    (format ? ' with downstream Deck format' : ''),async t=>{
  const preview = format ? viewDocument(deck,[format.DECK],2) : view;
  // The host exports the consented slide body only. Presenter notes
  // must never reach the recipient, including in the raw selection.
  const original = format?.pack([{body:'Deck text',notes:'private-canary',layout:'auto',build:false}]);
  let parent,active;
  const replies = [], pending = [], reads = [];
  const {host,events,start} = setup(t,{
    intents:{contracts:[preview,paste],exchange:{maxHandles:1,read(scope,ref) {
      assert.equal(scope.target,deck);
      assert.equal(scope.source,menu);
      assert.equal(scope.tenant,caller.tenant);
      assert.equal(scope.version,2);
      if (ref!=='selection') return;
      reads.push(scope.action);
      if (format && scope.action===preview.action) {
        const {body} = format.unpack(original).slides[0];
        return {type:format.DECK,revision,data:format.singleSlide(body)};
      }
      return {type:'text/plain',revision,data:scope.action==='paste-clipboard' ? 'Clip text' : 'Deck text'};
    }}},
    resources:{limits:{maxPending:1,maxPendingTotal:1},operations:[{
      service:'preview',operation:'measure',handle({signal,tenant,user,app}) {
        pending.push({signal,tenant,user,app});
        return new Promise(resolve=>signal.addEventListener('abort',()=>resolve(null),{once:true}));
      },
    }]},
    parent(ui) {
      const port = intentsFor(ui);
      return runView(ui,ctx=>{
        parent=ctx;
        const present = async contract=>{
          try { replies.push(await port.present(contract,'selection')); }
          catch { replies.push('denied'); }
        };
        return h('column',null,
          h('button',{id:'exit',onActivate:()=>ctx.exit()},'Exit'),
          h('button',{id:'paste',onActivate:()=>present(paste)},'Paste'),
          h('button',{id:'view',onActivate:()=>present(preview)},'Preview'));
      });
    },
    async child(ui) {
      const port = intentsFor(ui);
      const {document} = port.receive(port.incoming.action===paste.action ? paste : preview);
      active=document;
      const frame = createSurface(20,1), selection = document.read();
      assert.doesNotMatch(selection,/private-canary/);
      const data = format && document.type===format.DECK ? format.unpack(selection).slides[0].body : selection;
      frame.put(0,0,data);
      const work = ui.services.preview;
      // One best-effort lookup may run alongside the child. The host
      // cancels it at the same boundary as the child's reader.
      void work.call('measure',null).catch(()=>{});
      await assert.rejects(work.call('measure',null),deny);
      return runView(ui,ctx=>h('column',null,
        h(Surface,{frame,describe:()=>data,pointerEvents:'none'}),
        h('button',{id:'back',onActivate:()=>ctx.exit('opened')},'Back')));
    },
  });
  const {session,transport,done} = start(caller,cells);
  const key = name=>transport.send(cells ? {name} : transport.caps.encode(name==='tab' ? '\t' : '\r'));
  async function ready(count) {
    for (let i=0;i<64;i++) {
      await turn();
      if (host.active===count && session.reading && !session.queue.length) return;
    }
    assert.fail('Expected one input owner in the active view');
  }
  for (const [i,label] of ['Clip text','Deck text'].entries()) {
    await ready(1);
    key('tab');
    key('enter');
    await ready(2);
    assert.ok(session.screen.ch.join('').includes(label));
    assert.equal(active.revision,revision);
    const {signal,...scope} = pending[i];
    assert.deepEqual(scope,{...caller,app:deck});
    assert.equal(signal.aborted,false);
    if (i) host.revoke({...caller,app:deck});
    else key('enter');
    await ready(1);
    assert.equal(signal.aborted,true);
    assert.throws(()=>active.read(),deny);
    assert.equal(parent.focused,i ? 'view' : 'paste');
    assert.match(session.screen.ch.join(''),/Exit.+Paste.+Preview/);
  }
  key('tab');
  key('enter');
  await done;
  assert.deepEqual(replies,['opened','denied']);
  assert.equal(pending.length,2);
  assert.deepEqual([...new Set(reads)],[paste.action,view.action]);
  assert.equal(host.active,0);
  assert.equal(session.reading,false);
  assert.equal(session.queue.length,0);
  assert.equal(getEventListeners(session.signal,'abort').length,0);
  assert.equal(events().filter(e=>e.reason==='PENDING_LIMIT').length,2);
  assert.doesNotMatch(JSON.stringify(events()),/Clip text|Deck text|selection|52a516c5|private-canary/);
});

test('present rejects stale data, removed ACLs, over-budget data and invalid refs without leaking capacity',async t=>{
  let selected,allowed=true,mode,reads=0,entries=0;
  const {start} = setup(t,{
    intents:{exchange:{maxHandles:1,maxBytes:32,read(scope) {
      reads++;
      return allowed && scope.tenant===caller.tenant ? selected : undefined;
    }},authorizeInput:q=>mode!=='policy' || q.operation!=='share'},
    async parent(ui) {
      const port = intentsFor(ui);
      for (const ref of ['../notes','D:\\data','https://example.org/a','draft?key=private',undefined])
        await assert.rejects(port.present(view,ref),deny);
      await assert.rejects(port.present(item,'draft'),deny);
      await assert.rejects(port.present(pasteClipboard(deck,text,3),'draft'),deny);
      mode='policy';
      await assert.rejects(port.present(view,'draft'),deny);
      assert.equal(reads,0);
      mode='oversize';
      selected={type:'text/plain',revision,data:'x'.repeat(33)};
      await assert.rejects(port.present(view,'draft'),deny);
      for (mode of ['withdraw','revision','substitute','acl','ok']) {
        selected={type:'text/plain',revision,data:'first'};
        allowed=true;
        const ticket=port.share(paste,'draft');
        await assert.rejects(port.invoke(view,null,ticket),deny);
        ticket.revoke();
        await assert.rejects(port.invoke(paste,null,ticket),deny);
        const result=port.present(view,'draft');
        if (mode==='ok') assert.equal(await result,'opened');
        else await assert.rejects(result,deny);
      }
    },
    child(ui) {
      entries++;
      const {document}=intentsFor(ui).receive(view);
      assert.equal(document.read(),'first');
      if (mode==='withdraw') selected=undefined;
      if (mode==='revision') selected.revision=2;
      if (mode==='substitute') selected.data='replacement';
      if (mode==='acl') allowed=false;
      return 'opened';
    },
  });
  await start().done;
  assert.equal(entries,5);
});

test('concurrent tenants cannot exchange tickets or retain authority after explicit revocation',async t=>{
  let ticket,count=0;
  const ready=Promise.withResolvers(),release=Promise.withResolvers();
  const {start,host} = setup(t,{
    intents:{exchange:{read:scope=>scope.tenant===caller.tenant ? {type:'text/plain',revision,data:'note'} : undefined}},
    async parent(ui) {
      const port=intentsFor(ui);
      if (++count===1) {
        ticket=port.share(paste,'draft');
        const result=port.invoke(paste,null,ticket);
        await assert.rejects(port.present(paste,'draft'),deny);
        await assert.rejects(result,deny);
      } else {
        await assert.rejects(port.invoke(paste,null,ticket),deny);
        await assert.rejects(port.present(paste,'draft'),deny);
      }
    },
    async child(ui) {
      const {document}=intentsFor(ui).receive(paste);
      assert.equal(document.read(),'note');
      ready.resolve();
      await release.promise;
      ticket.revoke();
      return 'opened';
    },
  });
  const first=start();
  await Promise.race([ready.promise,first.done.then(()=>assert.fail('Child never entered'))]);
  try { await start({...caller,tenant:'other'}).done; }
  finally { release.resolve(); await first.done; }
  assert.equal(host.active,0);
});

test('operator HTTPS aliases are exact and still require live item authorization',async t=>{
  let allowed=true;
  const visits=[];
  const publicURL='https://demo.example.org/open';
  const route={name:'index',path:'/index',intent:item,publicURL,input:()=>'topic'};
  const {start,events}=setup(t,{
    intents:{routes:[route],authorizeInput:()=>allowed},
    async parent(ui) {
      const port=intentsFor(ui);
      for (const url of [publicURL+'?draft=1',publicURL+'#name',publicURL+'/x',
        'https://demo.example.org/a/../open','https://user@demo.example.org/open',
        'https://other.example.org/open','file:///tmp/doc',new URL(publicURL)])
        assert.equal(await port.openURL(url),false);
      assert.equal(await port.openURL(publicURL),true);
      allowed=false;
      assert.equal(await port.openURL(publicURL),false);
      assert.equal(port.navigation.current.path,'/index');
    },
    child(ui) { visits.push(intentsFor(ui).receive(item).input); return 'opened'; },
  });
  await start().done;
  assert.deepEqual(visits,['topic']);
  assert.doesNotMatch(JSON.stringify(events()),/topic|example.org|draft=1/);
  for (const changes of [{path:'/index/:id'},{publicURL:'https://host/%2f'},
    {publicURL:'http://host/open'},{publicURL:publicURL+'#'},{publicURL:publicURL+'?id=1'},
    {publicURL:'https://user:pass@host/open'}])
    assert.throws(()=>setup(t,{parent:assert.fail,child:assert.fail,intents:{routes:[{...route,...changes}]}}),
      /Invalid intent configuration/);
});
