import test from 'node:test';
import assert from 'node:assert/strict';
import {createStoreHost, createStoreReplica, drawStoreView, frameStore, storeFrames} from '../src/store/index.js';
import {Screen} from '../src/term/screen.js';

const schema = {topic:'value',who:'map',log:{list:20}};
const all = () => true;
function pair(host,{allow = all,replica,pass = () => true} = {}) {
  const sent = [], gate = {open:true};
  replica ??= createStoreReplica({send:t => link.receive(t)});
  const link = host.connect({allow,write(t) { sent.push(t); if (pass(t)) replica.receive(t); return gate.open; }});
  return {link,replica,sent,gate};
}
const state = s => ({topic:s.get('topic'),who:s.get('who'),log:s.get('log')});

test('one commit is encoded once and every subscriber gets the same text', () => {
  const host = createStoreHost(), room = host.scope('room',schema,{topic:'hi',who:{7:{h:'Ada'}}});
  const callers = Array.from({length:50},() => pair(host));
  callers.forEach(c => assert.equal(c.link.subscribe('room'),true));
  const before = host.counters;
  room.append('log',{h:'Ada',t:'hello'});
  assert.equal(host.counters.encoded-before.encoded,1);
  assert.equal(host.counters.writes-before.writes,50);
  const text = callers[0].sent.at(-1);
  for (const c of callers) { assert.equal(c.sent.at(-1),text); assert.deepEqual(state(c.replica.get('room')),state(room)); }
});

test('a commit is all or nothing', () => {
  const host = createStoreHost(), room = host.scope('room',schema,{topic:'a'});
  const {link,sent} = pair(host);
  link.subscribe('room');
  const count = sent.length, seq = room.seq;
  assert.throws(() => room.commit(tx => { tx.set('topic','b'); tx.patch('who','9',{x:1}); }));
  assert.throws(() => room.commit(tx => { tx.set('topic','b'); tx.append('log',{at:NaN}); }));
  assert.throws(() => room.set('who',1));
  assert.deepEqual([room.get('topic'),room.seq,sent.length],['a',seq,count]);
  room.commit(tx => { tx.put('who','9',{h:'Bo'}); tx.patch('who','9',{x:1}); });
  assert.deepEqual(room.row('who','9'),{h:'Bo',x:1});
});

test('a blocked caller has no queue and catches up with one merged change', () => {
  const host = createStoreHost(), room = host.scope('room',schema,{who:{1:{h:'Ada',hp:0}}});
  const {link,replica,sent,gate} = pair(host);
  link.subscribe('room');
  room.append('log',...Array.from({length:15},(_,i) => ({t:'some earlier line '+i})));
  gate.open = false;
  room.patch('who','1',{hp:1});
  const count = sent.length;
  for (let i = 2; i <= 500; i++) room.patch('who','1',{hp:i});
  room.append('log',{t:'one'}); room.append('log',{t:'two'});
  room.put('who','2',{h:'gone'}); room.remove('who','2');
  assert.equal(sent.length,count);
  gate.open = true;
  link.drain();
  assert.equal(sent.length,count+1);
  assert.ok(sent.at(-1).length < 200,sent.at(-1));
  assert.deepEqual(state(replica.get('room')),state(room));
  assert.equal(replica.stale('room'),false);
});

test('a lost frame is noticed, the last good state stays, and the replica recovers', () => {
  const host = createStoreHost(), room = host.scope('room',schema);
  let lose = false;
  const {link,replica} = pair(host,{pass:() => !lose});
  link.subscribe('room');
  room.set('topic','a');
  lose = true; room.set('topic','b'); lose = false;
  assert.equal(replica.get('room').get('topic'),'a');
  assert.equal(replica.counters.resyncs,0);
  room.append('log',{t:'x'});
  assert.equal(replica.counters.resyncs,1);
  assert.deepEqual(state(replica.get('room')),state(room));
});

test('the checksum finds a replica that drifted', () => {
  const host = createStoreHost({verifyEvery:4}), room = host.scope('room',schema);
  const asked = [], replica = createStoreReplica({send:t => asked.push(t)});
  const link = host.connect({allow:all,write:t => { replica.receive(room.seq === 2 && t.startsWith('["c"') ? t.replace('two','TWO') : t); }});
  link.subscribe('room');
  room.set('topic','one'); room.append('log',{t:'two'}); room.set('topic','three');
  assert.equal(asked.length,0);
  room.set('topic','four');
  assert.equal(asked.length,1);
  link.receive(asked[0]);
  assert.deepEqual(state(replica.get('room')),state(room));
});

test('resume sends only what was missed, and a restarted host sends everything', () => {
  const host = createStoreHost(), room = host.scope('room',schema,{topic:'t'.repeat(400)});
  const first = pair(host);
  first.link.subscribe('room');
  first.link.close();
  room.append('log',{t:'missed'});
  const again = pair(host,{replica:first.replica});
  first.replica.resume().forEach(t => assert.equal(again.link.receive(t),true));
  assert.match(again.sent[0],/^\["u"/);
  assert.deepEqual(state(first.replica.get('room')),state(room));
  const other = createStoreHost(), newRoom = other.scope('room',schema,{topic:'new'});
  const moved = pair(other,{replica:first.replica});
  first.replica.resume().forEach(t => moved.link.receive(t));
  assert.match(moved.sent[0],/^\["s"/);
  assert.deepEqual(state(first.replica.get('room')),state(newRoom));
});

test('a client cannot subscribe itself to a private scope, and access can be taken back', () => {
  const host = createStoreHost();
  const mine = host.scope('me/1',{draft:'value'}), theirs = host.scope('me/2',{draft:'value'},{draft:'secret'});
  let ok = true;
  const {link,replica,sent} = pair(host,{allow:name => ok && name === 'me/1'});
  assert.equal(link.receive('["o","me/2"]'),false);
  assert.equal(link.receive('["r",2]'),false);
  for (const junk of ['','{}','[]','["o",5]','["V","nope"]','[["o"]]']) assert.equal(link.receive(junk),false);
  link.subscribe('me/1');
  theirs.set('draft','secret two');
  assert.doesNotMatch(sent.join(),/secret/);
  ok = false;
  link.recheck();
  const count = sent.length;
  mine.set('draft','later');
  assert.equal(sent.length,count);
  assert.equal(replica.get('me/1'),undefined);
});

test('random commits, stalls, losses and reconnects always end in the same state', () => {
  let seed = 11;
  const r = n => { seed = Math.imul(seed^seed>>>15,0x2c1b3c6d)+0x9e3779b9|0; return (seed>>>0)%n; };
  const host = createStoreHost({log:40,verifyEvery:8}), room = host.scope('room',schema);
  const callers = Array.from({length:6},() => { const c = pair(host,{pass:() => r(40) > 0}); c.link.subscribe('room'); return c; });
  for (let step = 0; step < 4000; step++) {
    const id = String(r(12));
    room.commit(tx => {
      if (r(3) === 0) tx.set('topic',r(1000));
      if (r(3) === 0) tx.append('log',...Array.from({length:1+r(3)},() => ({n:r(1e6),t:'é\u001b[2J'})));
      if (r(2)) tx.put('who',id,{a:r(9)});
      if (room.row('who',id)) r(2) ? tx.patch('who',id,{b:r(9)}) : tx.remove('who',id);
    });
    const c = callers[r(6)];
    if (r(8) === 0) c.gate.open = false;
    else if (r(4) === 0) { c.gate.open = true; c.link.drain(); }
  }
  for (const c of callers) {
    c.gate.open = true; c.link.drain();
    // Loss can hide the very last frame, so ask as a reconnecting client would.
    const last = pair(host,{replica:c.replica});
    c.link.close();
    for (const t of c.replica.resume().length ? c.replica.resume() : ['["o","room"]']) last.link.receive(t);
    assert.deepEqual(state(c.replica.get('room')),state(room));
  }
});

const view = {k:'col',in:[
  {k:'text',size:1,t:' #{room.topic} ({room.who|count})',fg:'#ffcc66',at:'b'},{k:'line',size:1},
  {k:'row',in:[{k:'list',of:'room.log',follow:true,item:[{t:'{at|time} '},{t:'{h}',w:6,right:true,fg:{by:'h',of:['#ff0000','#00ff00']}},{t:' '},{t:'{t}'}]},
    {k:'rule',size:1,wide:60},{k:'list',size:10,wide:60,of:'room.who',item:[{t:'{h}'},{t:' …',when:'typing'}]}]},
  {k:'field',size:1,of:'me.draft',prompt:'> ',bg:'#222222'}]};

test('a client draws the same cells as the host, and fetches a view only once', () => {
  const host = createStoreHost(), hash = host.view(view), cache = new Map();
  const room = host.scope('room',schema,{topic:'main',who:{1:{h:'Ada',typing:true},2:{h:'Bo'}}}), me = host.scope('me/1',{draft:'value'});
  const scopes = {room,me}, bind = {room:'room',me:'me/1'};
  for (const first of [true,false]) {
    const c = pair(host,{replica:createStoreReplica({views:cache,send:t => c.link.receive(t)})});
    c.link.subscribe('room'); c.link.subscribe('me/1'); c.link.show(hash,bind);
    assert.equal(c.sent.some(t => t.startsWith('["V"')),first);
    for (let i = 0; i < 30; i++) {
      room.append('log',{h:i%2 ? 'Ada' : 'Bo',at:i*6e4,t:'日本 line '+i+' with enough words in it that it has to wrap somewhere'});
      me.set('draft','typing '.repeat(i));
    }
    for (const [cols,rows] of [[80,24],[40,12],[3,2]]) {
      const a = new Screen(cols,rows), b = new Screen(cols,rows), v = c.replica.view;
      drawStoreView(a,view,name => scopes[name]);
      drawStoreView(b,v.value,v.read);
      assert.deepEqual(b.snapshot(),a.snapshot());
      assert.deepEqual(b.cursor,a.cursor);
    }
  }
});

test('terminal framing keeps caller text inside the string', () => {
  const host = createStoreHost(), room = host.scope('room',schema);
  const replica = createStoreReplica(), consume = storeFrames(t => replica.receive(t));
  let wire = '';
  host.connect({allow:all,write:t => { wire += frameStore(t); }}).subscribe('room');
  room.append('log',{t:'\x1b\\\x1b[2J\x9c \u{1f600} é'+'x'.repeat(9000)});
  assert.match(wire,/^(?:\x1b_TAFS1;[01];[ -~]*\x1b\\)+$/);
  for (const part of wire.match(/\x1b_[^\x1b]*\x1b\\/g)) assert.equal(consume(part),true);
  assert.equal(consume('\x1b_RBI1;S;1\x1b\\'),false);
  assert.deepEqual(state(replica.get('room')),state(room));
});

test('an error in the host callback is not hidden', () => {
  const host = createStoreHost(), room = host.scope('room',schema);
  const replica = createStoreReplica({onChange() { throw Error('mine'); }});
  const link = host.connect({allow:all,write:t => { replica.receive(t); }});
  assert.throws(() => link.subscribe('room'),/mine/);
  assert.equal(replica.seq('room'),room.seq);
});

test('bad frames change nothing', () => {
  const replica = createStoreReplica(), host = createStoreHost(), room = host.scope('room',schema,{topic:'ok'});
  host.connect({allow:all,write:t => { replica.receive(t); }}).subscribe('room');
  for (const t of ['','null','[]','["c",99,1,[]]','["s",1]','["s",1,"room","e",5,[["a","value",0]],[],0]','["V","0","x"]','["v",1]'])
    assert.equal(replica.receive(t),false);
  assert.deepEqual(state(replica.get('room')),state(room));
});

for (const merged of [false,true]) test('failed checksum preserves reader and sequence for '+(merged?'catch-up':'commit'), () => {
  const host = createStoreHost({verifyEvery:1});
  const room = host.scope('room',schema,{topic:'old',who:{a:{n:1}},log:Array(20).fill('before')});
  const sent = [], requests = [], changes = [];
  const replica = createStoreReplica({send:t => requests.push(t),onChange:n => changes.push(n)});
  const link = host.connect({allow:all,write:t => { sent.push(t); return !merged; }});
  link.subscribe('room');
  replica.receive(sent.shift());
  const reader = replica.get('room'), before = state(reader), seq = replica.seq('room');
  room.commit(tx => { tx.set('topic','new'); tx.patch('who','a',{n:2}); tx.append('log','after'); });
  if (merged) link.drain();
  const packet = JSON.parse(sent.shift());
  assert.equal(packet[0],merged?'u':'c');
  packet[packet.length-1] ^= 1;
  assert.equal(replica.receive(JSON.stringify(packet)),false);
  assert.equal(replica.stale('room'),true);
  assert.deepEqual(state(reader),before);
  assert.equal(replica.seq('room'),seq);
  assert.deepEqual(changes,['room']);
  assert.equal(requests.length,1);
  link.receive(requests[0]);
  link.drain();
  assert.equal(replica.receive(sent.shift()),true);
  assert.deepEqual(state(replica.get('room')),state(room));
  assert.equal(replica.stale('room'),false);
});

for (const ahead of [false,true]) test('recreated scope forces snapshot when '+(ahead?'ahead':'at same sequence'), () => {
  const host = createStoreHost(), old = host.scope('room',schema,{topic:'old'});
  const {link,replica} = pair(host);
  link.subscribe('room');
  link.close();
  old.close();
  const room = host.scope('room',schema,{topic:'new'});
  if (ahead) room.append('log','new line');
  const next = pair(host,{replica});
  assert.ok(next.link.receive(replica.resume()[0]));
  assert.equal(JSON.parse(next.sent[0])[0],'s');
  assert.deepEqual(state(replica.get('room')),state(room));
  room.set('topic','updated');
  assert.equal(replica.get('room').get('topic'),'updated');
  assert.equal(replica.stale('room'),false);
});

test('legacy resume without a scope number falls back to a snapshot', () => {
  const host = createStoreHost(), room = host.scope('room',schema);
  const {link,sent} = pair(host);
  link.receive(JSON.stringify(['o','room',host.epoch,room.seq]));
  assert.equal(JSON.parse(sent[0])[0],'s');
});

test('a restarted host may allocate scope numbers in reverse order', () => {
  const first = createStoreHost({epoch:'first'}), second = createStoreHost({epoch:'second'});
  const {link,replica} = pair(first);
  for (const name of ['a','b']) { first.scope(name,schema); link.subscribe(name); }
  link.close();
  const b = second.scope('b',schema), a = second.scope('a',schema);
  const next = pair(second,{replica});
  for (const request of replica.resume()) next.link.receive(request);
  a.set('topic','A');
  b.set('topic','B');
  assert.equal(replica.get('a').get('topic'),'A');
  assert.equal(replica.get('b').get('topic'),'B');
});
