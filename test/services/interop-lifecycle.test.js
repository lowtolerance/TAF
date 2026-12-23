import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {createHub} from '@lowtolerance/taf/interop';
import {createInvocation} from '@lowtolerance/taf/host';

const topic = 'arena.public.v1';
const source = {user:'player',app:'arena',grants:['presence','offer','share'],publish:[topic]};
const reader = {user:'friend',app:'board',grants:['watch','join','spectate'],subscribe:[topic]};

function pair(t,policy={}) {
  const hub = createHub({canSee:()=>true,canView:()=>true,now:()=>0,...policy});
  const game = hub.open(source), board = hub.open(reader);
  t.after(()=>{board.close(); game.close();});
  return {hub,game,board};
}

test('stopping and reusing a watch callback does not transfer a pending wake or old disposer',async t=>{
  const {game,board} = pair(t);
  const revisions = [];
  const record = rev=>revisions.push(rev);
  const stop = board.watch(record);
  game.enter();
  stop();
  board.watch(record);
  await turn();
  assert.deepEqual(revisions,[]);
  stop();
  game.leave();
  await turn();
  assert.deepEqual(revisions,[board.revision]);
});

test('a stalled presence watcher catches up once after rejection without delaying peers',async t=>{
  let allowed = true;
  const {hub,game,board} = pair(t,{canSee:()=>allowed});
  const peer = hub.open({...reader,user:'peer'});
  t.after(()=>peer.close());
  const gate = Promise.withResolvers(), revisions = [];
  let fast = 0;
  peer.watch(()=>fast++);
  board.watch(revision=>{
    revisions.push(revision);
    if (revisions.length===1) return gate.promise;
  });
  for (let i=0;i<1000;i++) {
    game.enter();
    await Promise.resolve();
  }
  assert.equal(fast,1000);
  assert.deepEqual(revisions,[1]);
  allowed=false;
  hub.sweep();
  gate.reject(Error('watch failed'));
  await turn();
  assert.equal(hub.stats().failures,1);
  assert.deepEqual(revisions,[1,1001]);
  assert.deepEqual(board.snapshot(),[]);
  allowed=true;
  hub.sweep();
  await turn();
  assert.deepEqual(revisions,[1,1001,1002]);
});

test('unsubscribing or closing a port discards changes during an async presence callback',async t=>{
  const {game,board} = pair(t);
  const revisions = [];
  let gate = Promise.withResolvers();
  const record = revision=>{ revisions.push(revision); return gate.promise; };
  const stop = board.watch(record);
  game.enter();
  await turn();
  game.leave();
  stop();
  board.watch(record);
  gate.resolve();
  await turn();
  assert.deepEqual(revisions,[1]);
  gate = Promise.withResolvers();
  game.enter();
  await turn();
  game.leave();
  board.close();
  gate.resolve();
  await turn();
  assert.deepEqual(revisions,[1,3]);
});

test('retired listeners and 1,000 superseded broadcasts release queue slots before drain',async t=>{
  const {hub,game,board} = pair(t);
  game.enter();
  const inbox = [], receive = e=>inbox.push(e);
  const unsubscribe = board.subscribe(topic,receive);
  for (let i=0;i<64;i++) game.notify(topic,'old');
  unsubscribe();
  board.subscribe(topic,receive);
  assert.equal(hub.stats().queued,0);
  game.notify(topic,'before');
  for (let i=0;i<1000;i++) game.shareView(topic,'game '+i);
  game.notify(topic,'after');
  assert.equal(hub.stats().queued,3);
  await turn();
  assert.deepEqual(inbox.map(e=>e.text),['before','game 999','after']);
  assert.ok(board.openView(inbox[1].view.token,'pip'));
  assert.equal(hub.stats().dropped,0);
});

test('a policy sweep retires queued notices and offers even in the middle of delivery',async t=>{
  let allowed = true;
  const {hub,game,board} = pair(t,{canSee:()=>allowed});
  game.enter();
  const seen = [];
  board.subscribe(topic,e=>{
    seen.push(e.text);
    if (e.text!=='first') return;
    game.notify(topic,'next batch');
    allowed=false;
    hub.sweep();
    allowed=true;
    game.notify(topic,'restored');
  });
  game.notify(topic,'first');
  game.notify(topic,'old');
  game.shareView(topic,'old view');
  await turn();
  assert.deepEqual(seen,['first']);
  await turn();
  assert.deepEqual(seen,['first','restored']);
  assert.equal(hub.stats().queued,0);
});

test('admission, event and invalidation callbacks receive only their public arguments',async t=>{
  const {game,board} = pair(t);
  const receivers = [];
  let token;
  game.enter(function(){receivers.push(this); return true;});
  assert.equal(board.join(board.snapshot()[0].invite),'joined');
  board.subscribe(topic,function(event){receivers.push(this); token=event.view.token;});
  const feed=game.shareView(topic,'Open');
  await turn();
  const view=board.openView(token,'full',function(){receivers.push(this);});
  feed.update(['A']);
  await turn();
  assert.equal(view.read().revision,1);
  assert.equal(receivers.length,3);
  assert.ok(receivers.every(receiver=>receiver===undefined));
});

test('only bounded indexed data reaches a frame, without invoking accessors or iterators',async t=>{
  const {game,board} = pair(t);
  let token, calls=0;
  game.enter();
  board.subscribe(topic,e=>{token=e.view.token;});
  const feed=game.shareView(topic,'Open');
  await turn();
  const view=board.openView(token,'pip');
  const lines=['safe'];
  lines[Symbol.iterator]=function*(){calls++; yield 'unexpected';};
  assert.equal(feed.update(lines),true);
  const dynamic=Object.defineProperty([],0,{get(){calls++; return 'dynamic';}});
  assert.throws(()=>feed.update(dynamic),TypeError);
  assert.throws(()=>feed.update(Array(2)),TypeError);
  assert.equal(calls,0);
  assert.deepEqual(view.read(),{mode:'pip',revision:1,lines:['safe']});
});

test('200 subscribers stay bounded through pressure, failed handlers and a permission change',async()=>{
  const denied = new Set();
  const hub = createHub({now:()=>0,canSee:user=>!denied.has(user)});
  const game = hub.open(source), gate = Promise.withResolvers();
  const clients = Array.from({length:200},(_,id)=>{
    const port = hub.open({...reader,user:'u'+id,grants:[]});
    const inbox = [];
    port.subscribe(topic,event=>{
      inbox.push(event.text);
      if (id===0) return gate.promise;
      if (id===1) throw Error('sync failure');
      if (id===2) return Promise.reject(Error('async failure'));
    });
    return {port,inbox};
  });
  try {
    for (let i=0;i<80;i++) game.notify(topic,String(i));
    assert.equal(hub.stats().queued,200*64);
    assert.equal(hub.stats().dropped,200*16);
    for (let i=100;i<200;i++) denied.add('u'+i);
    hub.sweep();
    denied.clear();
    assert.equal(hub.stats().queued,100*64);
    await turn();
    assert.equal(hub.stats().queued,64);
    assert.equal(hub.stats().failures,128);
    game.notify(topic,'fresh');
    await turn();
    const first = Array.from({length:64},(_,i)=>String(i));
    for (const [i,c] of clients.entries()) {
      const expected = i>=100 ? ['fresh'] : i===0 ? first : [...first,'fresh'];
      assert.deepEqual(c.inbox,expected);
    }
    assert.equal(hub.stats().dropped,200*16+1);
    assert.equal(hub.stats().failures,130);
    gate.resolve();
    await turn();
    assert.equal(hub.stats().queued,0);
  } finally {
    gate.resolve();
    for (const c of clients) c.port.close();
    game.close();
  }
  assert.deepEqual(hub.stats(),{ports:0,leases:0,subscriptions:0,queued:0,dropped:3201,failures:130});
});

test('retiring an invocation cancels dirty repaints and queued notices across 100 reconnects',async()=>{
  const hub = createHub({canSee:()=>true,canView:()=>true,now:()=>0});
  const game = hub.open(source);
  game.enter();
  const feedOptions = {interop:{hub,grants:reader.grants,subscribe:[topic]}};
  let wakes=0, notices=0;
  for (let generation=1;generation<=100;generation++) {
    const invocation = createInvocation({tenant:'local',user:reader.user,app:reader.app,generation},feedOptions);
    const port = invocation.services.interop;
    const gate = Promise.withResolvers();
    let token;
    port.subscribe(topic,e=>{notices++; token=e.view?.token;});
    const feed = game.shareView(topic,'Race');
    await turn();
    const view = port.openView(token,'pip',()=>{wakes++; return gate.promise;});
    feed.update(['First']);
    await turn();
    feed.update(['Superseded']);
    game.notify(topic,'Pending');
    invocation.dispose();
    invocation.dispose();
    gate.resolve();
    await turn();
    assert.equal(view.read(),undefined);
    assert.equal(view.setMode('full'),false);
    assert.throws(()=>port.snapshot(),/Closed/);
    assert.deepEqual(hub.stats(),{ports:1,leases:1,subscriptions:0,queued:0,dropped:0,failures:0});
  }
  game.close();
  await turn();
  assert.equal(hub.stats().ports,0);
  assert.equal(wakes,100);
  assert.equal(notices,100);
});
