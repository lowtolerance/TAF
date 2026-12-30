import assert from 'node:assert/strict';
import test from 'node:test';
import {createInvocation} from '@lowtolerance/taf/host';
import {createVoice} from '@lowtolerance/taf/ai/voice';

function user(t,index=1) {
  const host = createInvocation({tenant:'board',app:'desk',user:'caller'+index,generation:1});
  t.after(host.dispose);
  return host;
}

test('voice is inert by default and each direction needs its own host binding',async t=>{
  const {identity}=user(t);
  const mute=createVoice({identity,get recognize(){assert.fail();},get speak(){assert.fail();}});
  assert.equal(mute.canListen || mute.canSpeak,false);
  await assert.rejects(mute.listen(),{code:'VOICE_OFF'});
  await assert.rejects(mute.speak('Hello'),{code:'VOICE_OFF'});
  const receive = createVoice({identity,enabled:true,recognize:async()=> '  location  '});
  assert.equal(await receive.listen(),'location');
  await assert.rejects(receive.speak('No'),{code:'VOICE_OFF'});
  const play = createVoice({identity,enabled:true,speak:async text=>assert.equal(text,'Yes')});
  await assert.rejects(play.listen(),{code:'VOICE_OFF'});
  await play.speak('Yes');
  for (const config of [{identity:{}},{timeoutMs:0},{timeoutMs:1.5},{grant:true},{speak:'speaker'}])
    assert.throws(()=>createVoice({identity,enabled:true,...config}),/VOICE_/);
});

test('invalid text and terminal controls are kept out of the draft and speaker',async t=>{
  const {identity}=user(t);
  let value;
  const voice=createVoice({enabled:true,identity,recognize:async()=>value,speak:async()=>assert.fail()});
  for (value of ['',null,42,'\u001b]8;;url','\x9b','\ud800','\u202ehello','yes\nno','a'.repeat(8193)]) {
    await assert.rejects(voice.listen(),{code:'VOICE_TEXT'});
    await assert.rejects(voice.speak(value),{code:'VOICE_TEXT'});
  }
  value='a'.repeat(513);
  await assert.rejects(voice.listen(),{code:'VOICE_TEXT'});
  value='a'.repeat(512);
  assert.equal(await voice.listen(),value);
});

test('a session serializes audio, stops on grant withdrawal, and ignores a late transcript',async t=>{
  const host=user(t), grant=new AbortController();
  let late,active;
  const voice=createVoice({enabled:true,identity:host.identity,grant:grant.signal,
    recognize:({signal})=>{ active=signal; return new Promise(resolve=>{late=resolve;}); },
    speak:()=>assert.fail()});
  const first=voice.listen();
  await assert.rejects(voice.speak('No overlap'),{code:'VOICE_BUSY'});
  await assert.rejects(voice.listen(),{code:'VOICE_BUSY'});
  grant.abort();
  assert.equal(active.aborted,true);
  assert.equal(host.identity.signal.aborted,false);
  assert.equal(voice.canListen || voice.canSpeak,false);
  late('Please send this');
  await assert.rejects(first,{name:'AbortError'});
  await assert.rejects(voice.listen(),{name:'AbortError'});
});

test('cancel, timeout, device failure and disposal release speech even for stuck providers',async t=>{
  const host=user(t);
  let active,count=0;
  const voice=createVoice({enabled:true,identity:host.identity,timeoutMs:30,
    recognize:async()=>{throw Error('private words');},
    speak(text,{signal}){count++;active=signal;return new Promise(()=>{});}});
  await assert.rejects(voice.speak('never',{signal:AbortSignal.abort()}),{name:'AbortError'});
  assert.equal(count,0);
  const cancel=new AbortController();
  const first=voice.speak('cancel',{signal:cancel.signal});
  cancel.abort();
  await assert.rejects(first,{name:'AbortError'});
  assert.ok(active.aborted);
  await assert.rejects(voice.speak('timeout'),{name:'TimeoutError'});
  assert.ok(active.aborted);
  await assert.rejects(voice.listen(),{message:'VOICE_UNAVAILABLE'});
  const last=voice.speak('end');
  host.dispose();
  await assert.rejects(last,{name:'AbortError'});
  assert.equal(count,3);
  assert.equal(voice.canListen,false);
});

test('200 callers keep their own audio grants, transcripts and cancellations',async t=>{
  const callers=Array.from({length:200},(_,i)=>{
    const host=user(t,i);
    const voice=createVoice({enabled:true,identity:host.identity,recognize:async()=>String(i)});
    return {host,pending:voice.listen()};
  });
  callers.forEach(({host},i)=>{ if (i%3===0) host.dispose(); });
  const outcomes=await Promise.allSettled(callers.map(c=>c.pending));
  outcomes.forEach((outcome,i)=>{
    if (i%3===0) assert.equal(outcome.reason.name,'AbortError');
    else assert.equal(outcome.value,String(i));
  });
});
