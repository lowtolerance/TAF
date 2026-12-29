import test from 'node:test';
import assert from 'node:assert/strict';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {createInput,openInput,touchKeys} from './input.js';
import {bindMouseLook} from './mouse.js';

function controls() {
  const keys=[], moves=[], actions=[];
  const input=createInput({
    press:(key,down)=>keys.push([key,down]),
    look:(x,y)=>moves.push([x,y]),
    action:name=>actions.push(name),
  });
  return {input,keys,moves,actions,...input};
}
const char=(ch,phase)=>({name:'char',ch,phase});

test('sub-frame taps survive, simultaneous holds stay down, duplicate presses do not repeat',()=>{
  const {handle,tick,keys}=controls();
  handle(char('W','press'));
  handle(char('w','press'));
  for(let i=0;i<2;i++) {
    handle(char('f','press'));
    handle(char('f','release'));
  }
  tick();
  assert.deepEqual(keys,[[119,true],[200,true]]);
  tick(); tick(); tick();
  handle(char('w','release'));
  tick();
  assert.deepEqual(keys.slice(2),[[200,false],[200,true],[200,false],[119,false]]);
});
test('bounded input debt cannot strand buttons, duplicate commands and console input are ignored',()=>{
  const {handle,tick,keys,actions}=controls();
  for(let i=0;i<10001;i++) handle(char(' '));
  for(let i=0;i<10;i++) tick();
  assert.equal(keys.length,8);
  assert.deepEqual(keys.at(-1),[32,false]);
  for(const ch of ['~','`',';','\\','\n']) handle(char(ch));
  handle({...char('q'),ctrl:true});
  for (const phase of ['press','press','release']) handle({name:'f5',phase});
  handle({name:'f9'});
  handle({name:'escape'});
  tick();
  assert.equal(keys.length,8);
  assert.deepEqual(actions,['save','load','leave']);
});
test('relative look is summed before each tick and button ownership survives switching devices',()=>{
  const {handle,tick,keys,moves}=controls();
  handle({name:'mouse',dx:10,dy:4,buttons:1});
  handle({name:'mouse',dx:-5,dy:3,buttons:1});
  handle(char('f','press'));
  tick();
  handle({name:'mouse',dx:NaN,dy:1,buttons:0});
  tick();
  assert.deepEqual(keys,[[200,true]]);
  assert.deepEqual(moves,[[5,7]]);
  handle({name:'mouse',dx:1e9,dy:-1e9,buttons:2});
  tick();
  handle({name:'mouse',dx:2,dy:2,buttons:2});
  handle({name:'blur'});
  tick();
  assert.deepEqual(keys,[[200,true],[32,true],[200,false],[32,false]]);
  assert.deepEqual(moves,[[5,7],[2048,-2048]]);
});
test('two-finger aim and fire, tap, cancellation and invalid slots',()=>{
  const {handle,tick,keys,moves}=controls();
  assert.equal(new Set(touchKeys.map(({key})=>key)).size,9);
  assert.ok(touchKeys.some(t=>t.key==='tab' && t.label==='Scores'));
  const touch=(id,phase,col=1,row=2)=>handle({id,phase,col,row});
  touch(0,'down'); touch(0,'cancel');
  touch(2,'down'); touch(2,'up');
  tick();
  assert.deepEqual(keys,[]);
  touch(1,'down'); touch(0,'down');
  touch(1,'move',3,5);
  tick();
  touch(1,'up',3,5);
  touch(0,'up');
  tick();
  touch(0,'down'); touch(0,'up');
  tick(); tick();
  assert.deepEqual(moves,[[16,48]]);
  assert.deepEqual(keys,[[200,true],[200,false],[200,true],[200,false]]);
});

test('cell owner uses the TAF reader and revisions, retires stale reports and cancels on blur',async t=>{
  const wire=new MemoryTransport({cells:true});
  const session=new TerminalSession(wire,{mouse:true,keyPhases:true});
  t.after(()=>session.close());
  const {input,handle,tick,keys,moves}=controls();
  let listener;
  const reader=openInput(session,input,{touch:{subscribe(fn) {
    listener=fn;
    return ()=>{listener=null;};
  }}});
  assert.throws(()=>openInput(session,input),/already in use/);
  await assert.rejects(session.key(1),/already in use/);
  const {actionRevision,pointerRevision,pointerDrag}=wire.take().at(-1);
  assert.ok(actionRevision && pointerRevision && pointerDrag);
  const key=event=>wire.send({...event,actionRevision});
  const pointer=(action,col)=>wire.send({kind:'pointer',action,col,row:1,button:0,deltaRows:0,
    shift:false,ctrl:false,alt:false,revision:pointerRevision});
  async function consume(count) {
    for(let i=0;i<count;i++) handle(await reader.read(50));
    tick();
  }
  key(char('a','press'));
  pointer('press',3); pointer('move',6); pointer('release',7);
  await consume(4);
  assert.deepEqual(moves,[[32,0]]);
  assert.deepEqual(keys,[[97,true],[200,true]]);
  key({name:'cancel',phase:'cancel'});
  await consume(1);
  assert.deepEqual(keys.slice(2),[[97,false],[200,false]]);
  wire.resize(70,24);
  await consume(1);
  const next=wire.take().at(-1);
  assert.ok(next.actionRevision>actionRevision && next.pointerRevision>pointerRevision);
  key(char('a','press')); pointer('press',2);
  assert.equal(session.queue.length,0);
  listener({id:0,phase:'down',col:1,row:1});
  listener({id:0,phase:'up',col:1,row:1});
  tick();
  assert.deepEqual(keys.at(-1),[200,true]);
  const pending=reader.read();
  reader.close(); reader.close();
  await assert.rejects(pending,{name:'AbortError'});
  assert.equal(listener,null);
  assert.deepEqual(keys.at(-1),[200,false]);
  session.flush();
  assert.equal(wire.take().at(-1).actionRevision,undefined);
  wire.send(char('x'));
  assert.equal((await session.key()).ch,'x');
});
test('byte owner accepts fragmented Kitty keyboard, SGR drag, wheel and focus reset',async t=>{
  const caps={...makeCaps('web'),kittyKeyboard:true};
  const wire=new MemoryTransport({caps,capacity:64});
  const session=new TerminalSession(wire,{mouse:'sgr'});
  t.after(()=>session.close());
  const {input,handle,tick,keys,moves}=controls();
  const reader=openInput(session,input);
  const bytes=()=>Buffer.concat(wire.take()).toString();
  assert.match(bytes(),/1004h.*1002h/s);
  async function send(data,count) {
    for(const b of Buffer.from(data)) wire.send(Buffer.of(b));
    for(let i=0;i<count;i++) handle(await reader.read(50));
    tick();
  }
  await send('\x1b[119u\x1b[119;1:2u\x1b[<4;1;1M\x1b[<32;5;2M\x1b[<0;5;2m',4);
  assert.deepEqual(keys,[[119,true]]);
  assert.deepEqual(moves,[[32,16]]);
  await send('\x1b[119;1:3u\x1b[<64;5;2M',2);
  assert.deepEqual(keys.slice(1),[[119,false],[13,true]]);
  await send('\x1b[O',1);
  assert.deepEqual(keys.at(-1),[13,false]);
  reader.close();
  assert.match(bytes(),/1002l.*1004l/s);
});
test('ungranted ANSI callers have discrete keys and one cancellable pending read',async t=>{
  const wire=new MemoryTransport({caps:makeCaps('ansi')});
  const session=new TerminalSession(wire,{mouse:false});
  t.after(()=>session.close());
  const {input,handle,tick,keys}=controls();
  const reader=openInput(session,input);
  assert.deepEqual(wire.take(),[]);
  const stop=new AbortController();
  const pending=reader.read(undefined,stop.signal);
  stop.abort();
  await assert.rejects(pending,{name:'AbortError'});
  wire.send('f');
  handle(await reader.read());
  tick(); tick();
  assert.deepEqual(keys,[[200,true],[200,false]]);
  reader.close();
  assert.deepEqual(wire.take(),[]);
});
test('browser pointer lock batches motion, sends both click edges and detaches on abort',async()=>{
  const doc=new EventTarget(), win=new EventTarget(), canvas=new EventTarget();
  doc.defaultView=win;
  canvas.ownerDocument=doc;
  let frame;
  win.requestAnimationFrame=fn=>{ frame=fn; return 1; };
  win.cancelAnimationFrame=()=>{ frame=undefined; };
  function lock(value) { doc.pointerLockElement=value; doc.dispatchEvent(new Event('pointerlockchange')); }
  canvas.requestPointerLock=()=>lock(canvas);
  doc.exitPointerLock=()=>lock(null);
  const events=[];
  const life=new AbortController();
  bindMouseLook(canvas,e=>events.push(e),{signal:life.signal});
  canvas.dispatchEvent(new Event('click'));
  const mouse=(type,buttons)=>doc.dispatchEvent(Object.assign(new Event(type),{buttons,movementX:4,movementY:2}));
  mouse('mousemove',0); mouse('mousemove',0);
  frame();
  mouse('mousedown',1); mouse('mouseup',0);
  assert.deepEqual(events.map(e=>[e.dx,e.dy,e.buttons]),[[8,4,0],[0,0,1],[0,0,0]]);
  mouse('mousemove',0);
  life.abort();
  assert.equal(frame,undefined);
  assert.equal(doc.pointerLockElement,null);
  mouse('mousedown',1);
  assert.equal(events.length,4);
});

test('a cancelled pointer press cannot generate a shot and preserves unrelated holds',()=>{
  const {handle,tick,keys}=controls();
  handle(char('w','press'));
  const pointer={kind:'pointer',col:4,row:4,button:0};
  handle({...pointer,action:'press'});
  handle({...pointer,action:'cancel'});
  tick();
  assert.deepEqual(keys,[[119,true]]);
  handle({...pointer,action:'press'});
  tick();
  handle({...pointer,action:'cancel'});
  tick();
  assert.deepEqual(keys,[[119,true],[200,true],[200,false]]);
});
