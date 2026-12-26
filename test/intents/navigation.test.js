import test from 'node:test';
import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {setImmediate as turn} from 'node:timers/promises';
import {createElement as h,runView} from '@lowtolerance/taf';
import {defineIntent,intentsFor} from '@lowtolerance/taf/intents';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {Link} from '@lowtolerance/taf/ui/link';
import {intentHost} from '../../scripts/fixtures/intent-host.mjs';

const caller = {tenant:'club',user:'guest'};
const sender = 'club.menu', reader = 'club.reader';
const view = defineIntent({app:reader,action:'view',version:1,
  input:x=>typeof x?.ref==='string',output:x=>typeof x==='string'});
const routes = ['read','open'].map(name=>({name,path:'/'+name+'/:id',intent:view,
  input:to=>({ref:'data-'+to.params.id})}));

function launch(t,{menu,read,authorize,cells=true}) {
  const fixture = intentHost({
    apps:{[sender]:{app:menu},[reader]:{app:read,actions:['view']}},
    intents:{contracts:[view],routes,authorize},
  });
  const transport = new MemoryTransport({cells,caps:makeCaps(cells ? 'web' : 'ansi'),cols:40,rows:14});
  const session = new TerminalSession(transport,{mouse:cells});
  const catalog = fixture.host.catalog({...caller,signal:session.signal});
  const done = catalog.launch(sender,(app,services)=>runApp(session,app,services));
  t.after(async()=>{
    session.close();
    await done.catch(()=>{});
    fixture.close();
  });
  return {session,transport,done,...fixture};
}

for (const cells of [false,true]) test('signed link restores focus after a visit and a revoked child via '+
  (cells ? 'pointer' : 'CP437 keyboard'),async t=>{
  let nav, focus, denied = 0;
  const deliveries = [], errors = [];
  const {host,session,transport,done,events} = launch(t,{
    cells,
    authorize:q=>q.tenant===caller.tenant && q.user===caller.user && q.source===sender && q.target===reader,
    menu(ui) {
      nav = intentsFor(ui).navigation;
      return runView(ui,ctx=>{
        focus = ctx;
        const link = (id,to)=>h(Link,{id,to,navigation:nav,onError:error=>errors.push(error),
          onUnavailable:()=>denied++},id);
        return h('column',null,
          h('button',{id:'quit',onActivate:()=>ctx.exit()},'Quit'),
          link('Read','/read/PrivateNote'),link('Open','/open/HiddenNote'));
      },{pointer:cells});
    },
    async read(ui) {
      deliveries.push(intentsFor(ui).receive(view));
      ui.screen.clear();
      ui.screen.put(0,0,'Child reader');
      ui.flush();
      await ui.key();
      return 'private-reply';
    },
  });
  const key = name=>transport.send(cells ? {name} : transport.caps.encode(name==='tab' ? '\t' : '\r'));
  async function ready(count) {
    // A busy dispatch may yield to the event loop before the next read.
    for (let i=0;i<64;i++) {
      await turn();
      if (host.active===count && session.reading && !session.queue.length) return;
    }
    assert.fail('Signed app did not resume input');
  }
  async function activate(id) {
    if (cells) {
      const frame = transport.take().at(-1);
      const at = frame.ch.join('').indexOf(id);
      assert.ok(at>=0);
      for (const action of ['press','release'])
        transport.send({kind:'pointer',action,button:0,deltaRows:0,revision:frame.pointerRevision,
          col:at%frame.cols,row:Math.floor(at/frame.cols),shift:false,ctrl:false,alt:false});
    } else {
      key('tab');
      key('enter');
    }
    await ready(2);
    assert.match(session.screen.ch.join(''),/^Child reader/);
  }

  await activate('Read');
  key('enter');
  await ready(1);
  assert.equal(focus.focused,'Read');
  assert.equal(nav.current.path,'/read/privatenote');
  await activate('Open');
  host.revoke({...caller,app:reader});
  await ready(1);
  assert.equal(focus.focused,'Open');
  assert.equal(session.reading,true);
  assert.match(session.screen.ch.join(''),/Quit.+Read.+Open/);
  assert.equal(nav.current.path,'/read/privatenote');
  assert.equal(denied,1);
  assert.deepEqual(errors,[]);
  assert.deepEqual(deliveries,[
    {source:sender,input:{ref:'data-privatenote'}},
    {source:sender,input:{ref:'data-hiddennote'}},
  ]);
  key('tab');
  key('enter');
  await done;
  assert.equal(host.active,0);
  assert.equal(session.reading,false);
  assert.equal(session.queue.length,0);
  assert.equal(getEventListeners(session.signal,'abort').length,0);
  assert.equal(nav.current,null);
  assert.equal(await nav.open('/read/privatenote'),false);
  const audit = events();
  assert.ok(audit.some(e=>e.action==='revoke' && e.app===reader));
  assert.ok(audit.some(e=>e.operation==='send' && e.peer===reader && e.outcome==='denied'));
  assert.doesNotMatch(JSON.stringify(audit),/privatenote|hiddennote|private-reply|data-|\/open\/|\/read\//i);
});

test('both aliases and history recheck the caller before exposing or dispatching a destination',async t=>{
  let deny;
  const visits = [];
  const {done,host} = launch(t,{
    authorize:q=>q.operation!==deny,
    read(ui) {
      visits.push(intentsFor(ui).receive(view).input.ref);
      return 'ok';
    },
    async menu(ui) {
      const nav = intentsFor(ui).navigation;
      assert.equal(nav.register,undefined);
      assert.equal(nav.href('read',{id:'A'}),'/read/a');
      assert.ok(await nav.open('/read/a'));
      assert.ok(await nav.open('/open/b'));
      for (const operation of ['discover','send','receive']) {
        deny = operation;
        assert.equal(nav.current,null);
        assert.equal(nav.href('read',{id:'a'}),null);
        assert.equal(nav.resolve('/open/b'),null);
        assert.equal(await nav.back(),false);
        assert.equal(await nav.open('/open/c'),false);
      }
      deny = undefined;
      assert.equal(nav.current.path,'/open/b');
      assert.ok(await nav.back());
      deny = 'reply';
      assert.equal(await nav.forward(),false);
      assert.equal(nav.current.path,'/read/a');
      deny = undefined;
      assert.ok(await nav.forward());
      assert.equal(nav.current.path,'/open/b');
      assert.equal(await nav.open('/read/%2E%2E'),false);
    },
  });
  await done;
  assert.equal(host.active,0);
  // Reply denial occurs after dispatch, without advancing history.
  assert.deepEqual(visits,['data-a','data-b','data-a','data-b','data-b']);
});
