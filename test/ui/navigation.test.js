import test from 'node:test';
import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {setImmediate as turn} from 'node:timers/promises';
import {createElement as h,runView} from '@lowtolerance/taf';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {Link} from '@lowtolerance/taf/ui/link';
import {canonicalPath,createNavigation} from '@lowtolerance/taf/ui/routes';

const door = {name:'door',path:'/doors/:id'};

test('static routes take precedence and invalidate shadowed history',async()=>{
  const visits = [];
  const nav = createNavigation({authorize:()=>true,dispatch:to=>{ visits.push(to); }});
  nav.register(door);
  const to = nav.href('door',{id:'Index'});
  assert.equal(to,'/doors/index');
  assert.equal(nav.href('door',Object.create({id:'Index'})),null);
  assert.equal(nav.href('door',{get id(){ throw Error('Unexpected getter'); }}),null);
  assert.ok(await nav.open(to));
  assert.ok(Object.isFrozen(visits[0].params));
  assert.ok(Object.isFrozen(visits[0]));
  const remove = nav.register({name:'list',path:'/doors/index'});
  assert.equal(nav.current,null);
  assert.equal(nav.href('door',{id:'index'}),null);
  assert.ok(await nav.open(to));
  assert.equal(nav.current.name,'list');
  assert.equal(await nav.back(),false);
  remove();
  assert.equal(nav.current,null);
  assert.ok(await nav.back());
  nav.register({name:'list',path:'/doors/index'});
  assert.equal(await nav.forward(),false);
  assert.deepEqual(visits.map(v=>v.name),['door','list','door']);
  for (const path of ['/doors/%2e%2e','/a\\b','/a\0','/A#part','/a.b','/😀','/'+'x'.repeat(65),
    '/a'.repeat(257)]) assert.equal(canonicalPath(path),null);
  for (const path of ['//:id','/doors/:id/sub','/doors/:','/DOORS','/a//b'])
    assert.throws(()=>nav.register({name:'bad',path}),TypeError);
});

test('aliases and their history are authorized separately for each caller',async()=>{
  const visits = [];
  function caller(user) {
    const nav = createNavigation({
      authorize:to=>user==='member' || to.params.id==='public',
      dispatch:to=>{ visits.push([user,to.params.id]); },
    });
    nav.register(door);
    nav.register({name:'alias',path:'/play/:id'});
    return nav;
  }
  const member = caller('member'), guest = caller('guest');
  assert.ok(await member.open('/doors/private'));
  assert.ok(await guest.open('/doors/public'));
  assert.equal(await guest.open('/play/private'),false);
  assert.equal(await guest.back(),false);
  assert.equal(guest.current.path,'/doors/public');
  assert.equal(member.current.path,'/doors/private');
  assert.deepEqual(visits,[['member','private'],['guest','public']]);
});

test('route replacement during authorization or dispatch cannot commit stale history',async()=>{
  for (const stage of ['authorize','dispatch']) {
    const entered = Promise.withResolvers(), finish = Promise.withResolvers();
    let dispatched = 0;
    function wait(phase) {
      if (stage!==phase) return true;
      entered.resolve();
      return finish.promise;
    }
    const nav = createNavigation({authorize:()=>wait('authorize'),dispatch:()=>{
      dispatched++;
      return wait('dispatch');
    }});
    const remove = nav.register(door);
    const pending = nav.open('/doors/arcade');
    await entered.promise;
    assert.equal(await nav.open('/doors/arcade'),false);
    remove();
    nav.register(door);
    remove();
    finish.resolve(true);
    assert.equal(await pending,false);
    assert.equal(nav.current,null);
    assert.equal(dispatched,stage==='authorize' ? 0 : 1);
    assert.ok(await nav.open('/doors/arcade'));
  }
});

test('end a caller while permission is pending, discard late replies and release listeners',async()=>{
  const controller = new AbortController(), {signal} = controller;
  const pending = Promise.withResolvers();
  let answer = true, calls = 0;
  const nav = createNavigation({signal,authorize:()=>answer,dispatch:()=>{ calls++; }});
  nav.register(door);
  assert.ok(await nav.open('/doors/one'));
  for (const value of [false,undefined,'false',1]) {
    answer = value;
    assert.equal(await nav.open('/doors/two'),false);
  }
  assert.equal(nav.current.path,'/doors/one');
  assert.equal(getEventListeners(signal,'abort').length,0);
  answer = pending.promise;
  const attempt = nav.open('/doors/two');
  controller.abort();
  assert.equal(await attempt,false);
  pending.reject(Error('late policy failure'));
  await turn();
  assert.equal(calls,1);
  assert.equal(nav.current,null);
  assert.equal(nav.href('door',{id:'two'}),null);
  assert.equal(nav.resolve('/doors/two'),null);
  assert.equal(await nav.open('/doors/two'),false);
  assert.equal(await nav.back(),false);
  assert.throws(()=>nav.register({name:'home',path:'/'}),{name:'AbortError'});
  assert.equal(getEventListeners(signal,'abort').length,0);
});

for (const cells of [false,true]) test('Link hands off input and restores focus by '+
  (cells ? 'pointer on cells' : 'keyboard on CP437'),async t=>{
  const caps = makeCaps(cells ? 'web' : 'ansi');
  const transport = new MemoryTransport({cols:40,rows:14,caps,cells});
  const session = new TerminalSession(transport,{mouse:cells});
  const decisions = Promise.withResolvers(), visits = [], errors = [];
  let nav, focus, denied = 0, allowed = true, requested = false;
  const done = runApp(session,ui=>{
    nav = createNavigation({signal:ui.signal,
      authorize() {
        requested = true;
        return allowed && decisions.promise;
      },
      async dispatch(to) {
        visits.push(to.path);
        await ui.push(async child=>{
          child.screen.clear();
          child.screen.put(0,0,'Inside arcade');
          child.flush();
          assert.equal((await child.key()).name,'enter');
        });
      }});
    nav.register(door);
    return runView(ui,ctx=>{
      focus = ctx;
      return h('column',null,
        h('button',{id:'quit',onActivate:()=>ctx.exit()},'Quit'),
        h(Link,{id:'arcade',to:'/doors/Arcade',navigation:nav,onError:error=>errors.push(error),
          onUnavailable:()=>denied++},'Café'));
    },{pointer:cells,maxKeysPerTurn:1});
  });
  t.after(async()=>{ session.close(); await done.catch(()=>{}); });
  // A busy view may yield after a key or pointer event before resuming input.
  async function ready(check = ()=>session.reading && !session.queue.length) {
    for (let i=0;i<64;i++) {
      await turn();
      if (check()) return;
    }
    assert.fail('Navigation did not reach the expected input state');
  }
  const key = name=>transport.send(cells ? {name} : caps.encode(name==='tab' ? '\t' : '\r'));
  const frame = transport.take().at(-1);
  if (cells) {
    const at = frame.ch.join('').indexOf('Café');
    assert.ok(at>=0);
    const send = (action,row)=>transport.send({kind:'pointer',action,row,col:at%frame.cols,
      revision:frame.pointerRevision,button:0,deltaRows:0,shift:false,alt:false,ctrl:false});
    const row = Math.floor(at/frame.cols);
    send('press',row);
    send('release',0); // release on a different control cancels
    await ready();
    assert.equal(requested,false);
    send('press',row);
    send('release',row);
  } else {
    assert.ok(frame.includes(caps.encode('Café')));
    key('tab');
    key('enter');
  }
  await ready(()=>requested);
  assert.equal(focus.focused,'arcade');
  assert.equal(session.reading,false);
  assert.equal(visits.length,0);
  decisions.resolve(true);
  await ready();
  assert.equal(nav.current,null);
  assert.match(session.screen.ch.join(''),/^Inside arcade/);
  key('enter');
  await ready();
  assert.equal(focus.focused,'arcade');
  assert.equal(nav.current.path,'/doors/arcade');
  assert.match(session.screen.ch.join(''),/Café/);
  allowed = false;
  key('enter');
  await ready();
  assert.equal(denied,1);
  assert.deepEqual(errors,[]);
  assert.deepEqual(visits,['/doors/arcade']);
  key('tab');
  key('enter');
  await done;
  assert.equal(nav.current,null);
  assert.equal(session.reading,false);
});
