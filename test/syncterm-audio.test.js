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
    const pending=createSyncTermAudio(session,{...options,sounds:{clip:{sample}},cache:false,timeout:30});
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

test('Studio Tools triggers the terminal check through the existing audio service',{timeout:30000},async t=>{
  const {spawn}=await import('node:child_process');
  const child=spawn(process.execPath,['src/dev/cli.js','studio','--profile','ansi','--syncterm-audio'],
    {cwd:new URL('../',import.meta.url),stdio:'pipe'});
  t.after(()=>child.kill());
  let output='',errors='',answered=false;
  child.stderr.on('data',chunk=>{errors+=chunk;});
  child.stdout.on('data',chunk=>{
    output+=chunk.toString('latin1');
    if (!answered && output.includes('SyncTERM:Q;libsndfile')) {
      answered=true;
      child.stdin.write('\x1b[=7;100;1n6yq');
    }
  });
  const code=await new Promise((resolve,reject)=>{
    child.once('error',reject);
    child.once('close',resolve);
  });
  assert.equal(code,0,errors);
  assert.ok(output.includes('SyncTERM:A;Synth;S=242;W=SIN;F=660;'),errors || 'No Studio tone');
  assert.ok(output.includes('SyncTERM:A;Queue;C=2;S=242'));
});

import {createHash} from 'node:crypto';
import {channelProbe} from '../packages/audio/examples/soundcheck/probe.js';
import {openPreviewSession} from '@lowtolerance/taf/dev';
import {fileURLToPath} from 'node:url';

const mod=channelProbe();
const moduleName='taf-'+createHash('sha256').update(mod).digest('hex')+'.mod';
const checksum=createHash('md5').update(mod).digest('hex');
const listing=line=>'\x1b_SyncTERM:C;L\n'+line+'\x1b\\';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('tracker uses confirmed cache hits, replaces mismatches and observes FIFO idle',async t=>{
  for (const sum of ['',checksum,'0'.repeat(32)]) {
    const {session,wire,input}=fixture(t);
    const pending=createSyncTermAudio(session,{...options,sounds:{probe:{module:mod}}});
    assert.match(wire[0],/SyncTERM:Q;module/);
    input('\x1b[=7;100;0n\x1b[=7;103;1n');
    await tick();
    assert.equal(wire.at(-1),'\x1b_SyncTERM:C;L;'+moduleName+'\x1b\\');
    const reply=listing(sum?moduleName+'\t'+sum+'\n':'');
    input('k'+reply.slice(0,18));
    input(reply.slice(18)+'z');
    const service=await pending;
    assert.deepEqual(session.queue.map(k=>k.ch),['k','z']);
    assert.ok(service.supports('music'));
    const cue=service.play('probe',{channel:'music'});
    assert.ok(cue.active);
    assert.equal(wire.at(-1).includes('C;S;'+moduleName+';'+Buffer.from(mod).toString('base64')),sum!==checksum);
    assert.ok(wire.at(-1).includes('QueueModule;'+moduleName));
    assert.equal(service.play('probe',{channel:'music'}).active,false);
    input('\x1b[=7;0;0n');
    assert.equal(cue.active,false);
    service.play('probe',{channel:'music'});
    assert.ok(!wire.at(-1).includes('C;S;'));
    service.dispose();
    assert.match(wire.at(-1),/Flush;C=0/);
  }
});
test('no module grant, no cache writes or music',async t=>{
  const {session,input,wire}=fixture(t);
  const pending=createSyncTermAudio(session,{...options,sounds:{probe:{module:mod}}});
  input('\x1b[=7;100;1n\x1b[=7;103;0n');
  const service=await pending;
  assert.equal(service.supports('music'),false);
  assert.equal(wire.length,1);
});
test('live Studio worker loads its bank, plays via the host and stops on close',async t=>{
  const {session,input,wire,io}=fixture(t);
  const write=io.write;
  io.write=b=>{
    const ok=write(b);
    if (b.includes('Q;module')) queueMicrotask(()=>input('\x1b[=7;100;1n\x1b[=7;103;1n'));
    if (b.includes('C;L;')) queueMicrotask(()=>input(listing('')));
    return ok;
  };
  const preview=await openPreviewSession({
    entry:fileURLToPath(new URL('../packages/audio/examples/soundcheck/app.js',import.meta.url)),
    openAudio:sounds=>createSyncTermAudio(session,{...options,sounds}),onFrame(){},
  });
  t.after(()=>preview.close());
  assert.ok(preview.key({name:'char',ch:'p'}));
  for (let i=0;i<100 && !wire.join('').includes('QueueModule');i++) await new Promise(r=>setTimeout(r,10));
  assert.ok(wire.join('').includes('QueueModule;'+moduleName));
  await preview.close();
  assert.match(wire.join(''),/Flush;C=0/);
});

test('module loop reuses the cached file and mute cancels further repeats',async t=>{
  const {session,input,wire}=fixture(t);
  const pending=createSyncTermAudio(session,{...options,sounds:{probe:{module:mod,loop:true}}});
  input('\x1b[=7;100;1n\x1b[=7;103;1n');
  await tick();
  input(listing(''));
  const audio=await pending;
  audio.play('probe',{channel:'music'});
  input('\x1b[=7;0;0n\x1b[=7;0;0n');
  await new Promise(r=>setTimeout(r,300));
  assert.equal(wire.filter(b=>b.includes('QueueModule')).length,2);
  assert.equal(wire.filter(b=>b.includes('C;S;')).length,1);
  input('\x1b[=7;0;0n');
  audio.mute();
  await new Promise(r=>setTimeout(r,300));
  assert.match(wire.at(-1),/Flush;C=0/);
  audio.dispose();
});

test('a lone Escape reaches the keyboard while the tracker reply filter is installed',async t=>{
  const {session,input}=fixture(t);
  const pending=createSyncTermAudio(session,{...options,sounds:{probe:{module:mod}}});
  input('\x1b[=7;100;1n\x1b[=7;103;1n');
  await tick();
  input(listing(''));
  const audio=await pending;
  try {
    input('\x1b');
    assert.equal((await session.key(500))?.name,'escape');
    input('\x1b[A');
    assert.equal((await session.key(500))?.name,'up');
  } finally { audio.dispose(); }
});
