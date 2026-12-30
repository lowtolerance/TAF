import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {createElement as h,runView} from '@lowtolerance/taf';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {capsForTerm} from '@lowtolerance/taf/term/caps';
import {detectClient,capabilitiesFor} from '@lowtolerance/taf/term/client';
import {TerminalSession} from '@lowtolerance/taf/session';
import {runApp} from '@lowtolerance/taf/runtime';

const da='\x1b[?62;4c', keys='\x1b[?0u\x1b[?1004;2$y';
const pixels='\x1b[?1006;2$y\x1b[?1016;2$y\x1b[6;16;8t';
const grants={keyboard:true,mouse:true,pixelMouse:true};
const take=t=>Buffer.concat(t.take()).toString();
function send(t,s) { for(const b of Buffer.from(s)) t.send(Buffer.of(b)); }
async function setup(t,allow=grants,reply=keys+pixels) {
  const wire=new MemoryTransport({caps:capsForTerm('xterm-kitty'),capacity:64});
  const ready=detectClient(wire,{allow,timeoutMs:2000});
  await turn(); take(wire); send(wire,da);
  await turn(); assert.match(take(wire),/1016\$p/);
  send(wire,reply+da);
  const caps=await ready;
  const session=new TerminalSession(wire);
  t.after(()=>session.close());
  return {wire,caps,session};
}

test('keyboard and pixel tracking need independent grants, resettable modes and geometry',async t=>{
  for(const [allow,reply] of [[{},keys+pixels],[grants,'\x1b[?0u\x1b[?1016;2$y'],
    [grants,keys.replace(';2$',';1$')+pixels.replace(';2$y\x1b[6',';4$y\x1b[6')]]) {
    const {wire,caps,session}=await setup(t,allow,reply);
    assert.equal(caps.kittyKeyboard,undefined);
    assert.equal(caps.pixelMouse,undefined);
    assert.equal(capabilitiesFor(session).keyPhases,false);
    wire.send('\x1b[A');
    assert.equal((await session.key()).name,'up');
    assert.equal(take(wire),'');
  }
});

test('action owner receives split CSI-u edges, arrows, repeat suppression and blur cancellation',async t=>{
  const {wire,session}=await setup(t);
  const events=[];
  let state;
  const done=runApp(session,ui=>runView(ui,c=>{
    state=c;
    return h('text',{},'Ready');
  },{actions:{jump:['space'],left:['left']},
    onAction({name,phase}) { events.push(name+phase); },
    onKey({key},c) { if(key.name==='escape') c.exit(); },
  }));
  await turn();
  assert.match(take(wire),/\?1004h\x1b\[>31u/);
  send(wire,'\x1b[32u\x1b[32;1:2u\x1b[D');
  await turn();
  assert.ok(state.actions.held('jump') && state.actions.held('left'));
  send(wire,'\x1b[1;1:3D\x1b[O');
  await turn();
  assert.equal(state.actions.held('jump'),false);
  assert.deepEqual(events,['jumppress','leftpress','leftrelease']);
  send(wire,'\x1b[27u');
  await done;
  assert.match(take(wire),/\x1b\[<u\x1b\[\?1004l/);
  send(wire,'\x1b[27;1:3ux');
  assert.deepEqual(await session.key(),{name:'char',ch:'x'});
});

test('pixel pointer maps boundaries, modifiers, drag, wheel and release through the existing grid',async t=>{
  const {wire,session}=await setup(t);
  await runApp(session,async ui=>{
    const p=ui.openPointer({drag:true});
    p.flush(42);
    assert.match(take(wire),/1006h.*1016h.*1002h/);
    send(wire,'\x1b[<4;8;16M\x1b[<32;9;17M\x1b[<0;9;17m\x1b[<65;640;400M');
    for(const [action,x,y] of [['press',0,0],['move',1,1],['release',1,1],['wheel',79,24]]) {
      const event=await p.read(100);
      assert.deepEqual([event.action,event.col,event.row,event.revision],[action,x,y,42]);
      if(action==='press') assert.ok(event.shift);
    }
    send(wire,'\x1b[<0;641;400M');
    assert.equal(await p.read(1),null);
    p.close();
    assert.match(take(wire),/1002l.*1016l.*1006l/);
  });
});

test('resize retires old keyboard fragments and changed modifiers still release bindings',async t=>{
  const {wire,session}=await setup(t);
  let state;
  const done=runApp(session,ui=>runView(ui,c=>{
    state=c;
    return h('text',{},'Ready');
  },{actions:{fire:['a']},onAction(){},onKey({key},ctx){if(key.name==='escape')ctx.exit();}}));
  await turn();
  send(wire,'\x1b[97u');
  await turn();
  assert.ok(state.actions.held('fire'));
  send(wire,'\x1b[97;2:3u');
  await turn();
  assert.equal(state.actions.held('fire'),false);
  send(wire,'\x1b[97');
  wire.resize(90,30);
  await turn();
  send(wire,'u');
  await turn();
  assert.equal(state.actions.held('fire'),false);
  send(wire,'\x1b[27u');
  await done;
});

test('CP437 and plain hosts keep the discrete path with conflicting hints',async t=>{
  for(const plain of [true,false]){
    const caps=capsForTerm(plain?'xterm-kitty':'SyncTERM');
    Object.assign(caps,{kittyKeyboard:true,pixelMouse:true,cellWidth:8,cellHeight:16});
    const wire=new MemoryTransport({caps});
    const session=new TerminalSession(wire,{plain});
    t.after(()=>session.close());
    assert.equal(capabilitiesFor(session).keyPhases,false);
    wire.send('\x1b[D');
    assert.equal((await session.key()).name,'left');
    assert.equal(take(wire),'');
  }
});

test('Kitty flags 31 preserve modifiers, base layout, composition and report boundaries',async t=>{
  const {wire,session}=await setup(t);
  const events=[],keys=[];
  const done=runApp(session,ui=>runView(ui,()=>h('text',{},'Ready'),{
    actions:{move:['w']},onAction({phase}) { events.push(phase); },
    onKey({key},ctx) { if(key.name==='escape') ctx.exit(); else keys.push(key); },
  }));
  await turn();
  send(wire,'\x1b[1094::119;193;1094u\x1b[1094;9:3u');
  send(wire,'\x1b[119;9u\x1b[49:33:49;256;33u\x1b[57450;9u');
  send(wire,'\x1b[0;;101:769:128512:128512:128512:128512u');
  send(wire,'\x1b[97;1;27u\x1b[97;257u\x1b[97:55296u\x1b[97;;1114112u');
  send(wire,'\x1b[97;;'+'97:'.repeat(180)+'97u\x1b[27u');
  await done;
  assert.deepEqual(events,['press','release']);
  assert.equal(keys.length,4);
  assert.equal(keys[0].super,true);
  for (const field of ['shift','alt','ctrl','super','hyper','meta','numLock','capsLock'])
    assert.equal(keys[1][field],true);
  assert.equal(keys[1].shiftedKey,'!');
  assert.equal(keys[1].baseKey,'1');
  assert.equal(keys[1].text,'!');
  assert.equal(keys[2].name,'rightsuper');
  assert.equal(keys[3].text,'e\u0301😀😀😀😀');
});
