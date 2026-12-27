import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {createRoom} from '../scripts/w8/room.mjs';

const viewers = Array.from({length:17},(_,i)=>'v'+i);
const caller = (user,tenant='bbs') => {
  const controller = new AbortController();
  return {user,tenant,signal:controller.signal,abort:()=>controller.abort()};
};

function setup() {
  let time = 0;
  const room = createRoom({owner:'a',guest:'b',tenant:'bbs',spectators:viewers,now:()=>time});
  const first = caller('a');
  const a = room.connect(first);
  const b = room.connect(caller('b'));
  return {room,first,a,b,advance(ms) { time+=ms; room.sweep(); }};
}

test('two keyboard clients replay in order, with isolated snapshots',()=>{
  function run() {
    const {room,a,b} = setup();
    const trace = [];
    for (let i=0;i<200;i++) {
      const [current,other] = i%2 ? [b,a] : [a,b];
      const state = current.read();
      const {next,revision} = state;
      state.value = 999;
      assert.equal(other.input(other.read().next,revision,'+'),false);
      assert.equal(current.input(next+1,revision,'+'),false);
      assert.equal(current.input(next,revision-1,'+'),false);
      assert.equal(current.input(next,revision,'x'),false);
      assert.equal(current.input(next,revision,i%4 ? '+' : '-'),true);
      assert.equal(current.input(next,revision+1,'+'),false);
      trace.push(other.read());
    }
    assert.equal(trace[0].moves,0);
    assert.equal(trace.at(-1).value,100);
    assert.equal(trace.at(-1).revision,202);
    b.end();
    assert.ok(a.read());
    a.end();
    assert.equal(b.read(),undefined);
    assert.equal(room.stats().players,0);
    return trace;
  }
  assert.deepEqual(run(),run());
});

test('resume binds tenant, identity and single-use token, preserving sequence',()=>{
  const {room,first,a,b,advance} = setup();
  a.input(1,a.read().revision,'+');
  assert.equal(room.connect(caller('a'),a.token),undefined);
  first.abort();
  assert.equal(b.read().ready,false);
  assert.equal(b.input(1,b.read().revision,'+'),false);
  assert.equal(room.connect(caller('a')),undefined);
  assert.equal(room.connect(caller('a','elsewhere'),a.token),undefined);
  assert.equal(room.connect(caller('x'),a.token),undefined);
  advance(29999);
  const next = room.connect(caller('a'),a.token);
  assert.equal(next.read().next,2);
  assert.equal(a.read(),undefined);
  assert.equal(b.input(1,b.read().revision,'+'),true);
  assert.equal(a.input(2,next.read().revision,'+'),false);
  assert.equal(next.input(1,next.read().revision,'+'),false);
  next.disconnect();
  assert.equal(room.connect(caller('a'),a.token),undefined);
  advance(30000);
  assert.equal(room.connect(caller('a'),next.token),undefined);
  assert.equal(room.stats().closed,true);
});

test('public lines wait 120 seconds from sampling, including late viewers',async()=>{
  const {room,a,b,advance} = setup();
  const viewer = room.spectate(caller('v0'));
  await tick();
  assert.equal(viewer.input,undefined);
  assert.ok(a.input(1,a.read().revision,'+'));
  for (let i=1;i<=120;i++) {
    advance(1000);
    const frame = viewer.read();
    assert.deepEqual(frame.lines,[i<120 ? 'Waiting for delayed view' : 'Shared total 0']);
    assert.ok(room.stats().frames <= 120);
  }
  assert.ok(b.input(1,b.read().revision,'+'));
  const late = room.spectate(caller('v1'));
  await tick();
  advance(999);
  assert.deepEqual(late.read().lines,['Shared total 0']);
  advance(1);
  for (const v of [late,viewer]) {
    assert.deepEqual(v.read().lines,['Shared total 1']);
    assert.deepEqual(Object.keys(v.read()).sort(),['lines','mode','revision']);
  }
  room.revoke('v0');
  assert.equal(viewer.read(),undefined);
  assert.equal(room.spectate(caller('v0')),undefined);
  room.revoke('b');
  assert.equal(late.read(),undefined);
  assert.deepEqual(room.stats(),{closed:true,players:0,viewers:0,frames:0});
});

test('spectators are bounded, revocable before delivery, and expire without reads',async()=>{
  const {room,advance} = setup();
  assert.equal(room.spectate(caller('v0','other')),undefined);
  assert.equal(room.spectate(caller('a')),undefined);
  const users = viewers.map(user=>caller(user));
  const handles = users.map(user=>room.spectate(user));
  assert.equal(handles[16],undefined);
  room.revoke('v0');
  users[1].abort();
  assert.equal(room.stats().viewers,14);
  await tick();
  assert.equal(handles[0].read(),undefined);
  advance(20000);
  assert.ok(handles[2].read());
  advance(10000);
  assert.equal(room.stats().viewers,1);
  assert.equal(handles[3].read(),undefined);
  room.close();
});

test('declarative spectator redraw discards revoked public lines on classic and web clients',async()=>{
  const {createElement:h,SpectatorView,runView}=await import('@lowtolerance/taf');
  const {captureApp,assertCleanCapture}=await import('@lowtolerance/taf/testing');
  for (const profile of ['ansi','modern','web']) {
    const {room,advance}=setup();
    const view=room.spectate(caller('v0'));
    await tick();
    for (let i=0;i<6;i++) { advance(20000); view.read(); }
    const app=ui=>runView(ui,()=>h(SpectatorView,{view,w:40,h:6}),
      {onKey(){ room.revoke('v0'); }});
    const show=async steps=>{
      const result=await captureApp(app,{profile,cols:40,rows:14,steps});
      assertCleanCapture(result);
      return result.text;
    };
    assert.match(await show([]),/Shared total 0/);
    const after=await show([{key:'r'}]);
    assert.match(after,/View unavailable/);
    assert.doesNotMatch(after,/Shared total/);
    room.close();
  }
});
