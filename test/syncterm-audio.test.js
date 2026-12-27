import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {createSyncTermAudio} from '@lowtolerance/taf/transport/syncterm-audio';

const options={granted:true,consent:true,sounds:{
  ping:{synth:{wave:'sine',freq:880,attack:0,hold:.1,decay:.1},loop:true},
  invalid:{synth:{wave:'sine',freq:'1;L'}},
}};
function fixture(t,plain=false) {
  const wire=[];
  const io=Object.assign(new EventEmitter(),{
    cols:80,rows:25,caps:makeCaps('ansi'),write(b){wire.push(Buffer.from(b).toString());return !io.busy;},
    close(){io.emit('close');},
  });
  const session=new TerminalSession(io,{plain});
  t.after(()=>session.close());
  return {wire,io,session,input:s=>io.emit('data',Buffer.from(s))};
}
test('plain, denied and unanswered sessions stay silent',async t=>{
  for (const plain of [true,false]) {
    const {session,wire}=fixture(t,plain);
    const service=await createSyncTermAudio(session,{...options,consent:plain});
    assert.equal(service.supported,false);
    assert.deepEqual(wire,[]);
  }
  const {session,wire}=fixture(t);
  const audio=await createSyncTermAudio(session,{...options,timeout:5});
  assert.equal(audio.play('ping').active,false);
  assert.deepEqual(wire,['\x1b_SyncTERM:Q;libsndfile\x1b\\']);
});
test('split reports preserve keys, allocate private channels and stop on mute',async t=>{
  const {session,wire,input,io}=fixture(t);
  const pending=createSyncTermAudio(session,options);
  input('a\x1b[=7;1');
  input('00;0nb');
  const audio=await pending;
  assert.deepEqual(session.queue.map(key=>key.ch),['a','b']);
  assert.equal(audio.play('invalid').active,false);
  const voice=audio.play('ping');
  assert.ok(voice.active);
  assert.ok(wire.at(-1).includes('\x1b_SyncTERM:A;Synth;S=242;W=SIN;F=880;T=200\x1b\\'));
  assert.ok(wire.at(-1).endsWith('\x1b_SyncTERM:A;Queue;C=2;S=242;L\x1b\\'));
  audio.setLevel('effects',.4);
  assert.match(wire.at(-1),/Volume;C=2;V=10/);
  for (let i=0;i<3;i++) assert.ok(audio.play('ping').active);
  assert.equal(audio.play('ping').active,false);
  audio.mute();
  assert.equal(voice.active,false);
  assert.equal(wire.filter(s=>s.includes('Flush')).length,4);
  audio.mute(false);
  io.busy=true;
  audio.play('ping');
  assert.equal(audio.play('ping').active,false);
  audio.dispose();
  io.busy=false;
  io.emit('drain');
  assert.match(wire.at(-1),/Flush;C=/);
});
test('only confirmed PCM16 WAV support permits bounded LoadBlob',async t=>{
  const sample=Buffer.from('524946462600000057415645666d74201000000001000100401f0000803e00000200100064617461020000000000','hex');
  for (const supported of [0,1]) {
    const {session,input,wire}=fixture(t);
    const pending=createSyncTermAudio(session,{...options,sounds:{clip:{sample}},timeout:30});
    input('\x1b[=7;100;1n\x1b[=7;101;1;2;'+supported+'n');
    const audio=await pending;
    assert.equal(audio.play('clip').active,!!supported);
    assert.equal(wire.join('').includes('LoadBlob;S=242;'+sample.toString('base64')),!!supported);
    audio.dispose();
  }
});
test('raw transfer flushes loops and bypasses protocol parsing',async t=>{
  const {session,input,wire}=fixture(t);
  const pending=createSyncTermAudio(session,options);
  input('\x1b[=7;100;1n');
  const audio=await pending;
  const voice=audio.play('ping');
  let raw='';
  const handle=session.openRaw(bytes=>{raw+=bytes.toString();});
  assert.equal(voice.active,false);
  assert.ok(wire.some(s=>s.includes('Flush;C=2')));
  input('\x1b[=7;100;1n');
  assert.equal(raw,'\x1b[=7;100;1n');
  assert.equal(audio.play('ping').active,false);
  await handle.close();
  audio.dispose();
});
