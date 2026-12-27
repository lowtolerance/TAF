import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement as h,runView} from '@lowtolerance/taf';
import {captureApp,assertCleanCapture} from '@lowtolerance/taf/testing';
import {createSession,createRemoteAudio,defineBank} from '../src/index.js';
import {sounds} from '../examples/soundcheck/probe.js';

const bank=defineBank(sounds);
const tick={advance:50};
function soundcheck(audio,steps,onKey) {
  return captureApp(ui=>runView(ui,ctx=>h('text',{},String(ctx.simulation.tick)),{
    simulation:{tickRate:20,audio:ui.services.audio,
      cues:[{name:'test',asset:'test',maxLateMs:20},{name:'probe',asset:'probe',channel:'music'}],
      update(dt,n,actions,ctx) { ctx.simulation.audio.cue(n===1 ? 'probe' : 'test'); }},
    onKey,
  }),{services:{audio},steps});
}

test('Soundcheck tick cues do not return after revoke, mute or reconnect',async()=>{
  for (const operation of ['grant','mute','level']) {
    const log=[];
    const sink={start:(voice,id)=>log.push(id),stop:()=>log.push('stop')};
    const session=createSession({bank,sink});
    session.grant(true);
    const report=await soundcheck(session.service,[tick,{key:'r'},tick],()=>{
      if (operation==='grant') {session.grant(false);session.grant(true);}
      if (operation==='mute') {session.service.mute();session.service.mute(false);}
      if (operation==='level') {session.service.setLevel('music',0);session.service.setLevel('music',1);}
      assert.deepEqual(log,['probe','stop']);
    });
    assert.deepEqual(log,['probe','stop','test','stop']);
    assertCleanCapture(report);
    session.service.dispose();
  }
});

test('Soundcheck ticks respect per-session device latency and do not steal other voices',async()=>{
  const log=[];
  const sink={latencyMs:25,start:(voice,id)=>log.push(id),stop:()=>log.push('stop')};
  const session=createSession({bank,sink,limit:1});
  session.grant(true);
  const outside=session.service.play('test');
  const report=await soundcheck(session.service,[tick,{key:'s'},tick,{key:'l'},tick],({key})=>{
    if (key.ch==='s') {assert.equal(outside.active,true);outside.stop();}
    if (key.ch==='l') sink.latencyMs=10;
  });
  assert.deepEqual(log,['test','stop','test','stop']);
  assertCleanCapture(report);
  session.service.dispose();
});

test('Soundcheck drops blocked cues and isolates callers across fresh browser grants',async()=>{
  const sent=[];
  const remote=createRemoteAudio({bank,send:batch=>sent.push(batch)});
  const other=createRemoteAudio({bank,send(){}});
  for (const host of [remote,other]) host.configure({enabled:true,nonce:1});
  await null;
  other.drain();
  const outside=other.service.play('probe');
  const report=await soundcheck(remote.service,[tick,{key:'d'},tick,tick,{key:'r'},tick,{key:'d'},tick],
    ({key})=>{
      if (key.ch==='d') remote.drain();
      else {
        remote.configure({enabled:false,nonce:2});
        remote.configure({enabled:true,nonce:3});
        remote.drain();
      }
    });
  const starts=sent.flatMap(({nonce,messages})=>messages.filter(m=>m.op==='start').map(m=>[nonce,m.asset]));
  assert.deepEqual(starts,[[1,'test'],[3,'test']]);
  assert.equal(outside.active,true);
  assertCleanCapture(report);
  remote.dispose();
  other.dispose();
});
