import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,truncateSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createRemoteAudio,defineBank,limits,render} from '../src/index.js';
import {decodeWav} from '../src/sample.js';
import {projectLimit} from '../src/tracker/project.js';

const blank = ()=>Array(256).fill(null);
const encode = (patterns,bpm=120)=>Buffer.from(JSON.stringify({bpm,patterns}));
const pulse = blank();
pulse[8+7] = 60; // A single noise pulse on lane eight, row two.

test('TAF-Tracker renders a blank project silently and an isolated pulse at the expected offset',()=>{
  const source = encode([pulse]);
  const bank = defineBank({click:{module:source},rest:{module:encode([blank()])}});
  source.fill(0);
  const info = bank.trackInfo('click'), asset = bank.get('click');
  assert.ok(Object.isFrozen(info));
  assert.deepEqual(info,{format:'TAF-Tracker',title:'',channels:8,orders:1,patterns:1,instruments:8,seconds:4});
  assert.equal(asset.kind,'sample');
  assert.deepEqual(asset.raw,{bits:16,rate:22050});
  assert.equal(asset.data.length,4*22050*2);
  assert.equal(asset.channel,'music');
  assert.equal(asset.loop,false);
  assert.ok(bank.get('rest').data.every(x=>x===0));
  const {left,right} = render(bank,'click',{rate:16000,seconds:.25});
  assert.ok(left.subarray(0,2000).every(x=>x===0));
  assert.ok(left.subarray(2000).some(x=>Math.abs(x)>.01));
  assert.deepEqual(left,right);
});

test('TAF-Tracker keeps eight one-based lane hits across patterns and loop boundaries',()=>{
  const bank = defineBank({click:{module:encode([blank(),pulse],137),loop:true}});
  const row = 15/137;
  assert.equal(bank.get('click').loop,true);
  assert.equal(bank.get('click').data.byteLength,Math.round(row*64*22050)*2);
  const silent = Array(8).fill(0);
  assert.deepEqual(bank.position('click',31*row),{order:0,pattern:0,row:31,hits:silent});
  assert.deepEqual(bank.position('click',32*row),{order:1,pattern:1,row:0,hits:silent});
  const expected = {order:1,pattern:1,row:1,hits:[0,0,0,0,0,0,0,8]};
  assert.deepEqual(bank.position('click',33*row),expected);
  bank.position('click',33*row).hits.fill(0);
  assert.deepEqual(bank.position('click',97*row),expected);
  assert.deepEqual(bank.position('click',64*row),{order:0,pattern:0,row:0,hits:silent});
});

test('a silent cue reports the current project row and the browser receives only asset controls',async t=>{
  let time = 0;
  const messages = [];
  const bank = defineBank({click:{module:encode([pulse]),loop:true}});
  const remote = createRemoteAudio({bank,now:()=>time,send:batch=>messages.push(...batch.messages)});
  t.after(()=>remote.dispose());
  const cue = remote.service.play('click');
  time = .15;
  assert.equal(cue.active,false);
  assert.equal(cue.position.hits[7],8);
  assert.equal(messages.length,0);
  remote.configure({enabled:true,nonce:1});
  await Promise.resolve();
  const [ready,start] = messages;
  assert.equal(ready.op,'ready');
  assert.equal(ready.sounds[0].kind,'sample');
  assert.deepEqual(ready.sounds[0].raw,{bits:16,rate:22050});
  assert.equal(start.op,'start');
  assert.equal(start.asset,'click');
  assert.equal(start.at,time);
  assert.doesNotMatch(JSON.stringify(messages),/patterns|bpm|hits|"data"/);
});

test('TAF-Tracker rejects malformed UTF-8, invalid cells, dimensions and excessive source size',()=>{
  const invalid = [Buffer.from([123,255,125]),Buffer.from('{'),encode([],120),
    encode([blank()],59),encode([blank()],241),encode([blank()],120.5),
    encode(Array.from({length:9},blank)),encode([blank().slice(1)]),
    ...[23,108,60.5,'60',false].map(value=>encode([blank().fill(value,2,3)])),
    Buffer.concat([encode([blank()]),Buffer.alloc(projectLimit,32)])];
  for (const module of invalid) assert.throws(()=>defineBank({bad:{module}}),/TAF-Tracker/);
});

test('bank limits account for rendered project PCM',()=>{
  const source = encode(Array.from({length:8},blank),60);
  const bytes = 8*32*15/60*22050*2, count = Math.floor(limits.bytes/bytes);
  const sounds = Object.fromEntries(Array.from({length:count+1},(_,i)=>['rest'+i,{module:source}]));
  const skipped = [];
  const bank = defineBank(sounds,{onskip:(id,error)=>skipped.push([id,error.message])});
  assert.equal(bank.ids.length,count);
  assert.equal(skipped.length,1);
  assert.equal(skipped[0][0],'rest'+count);
  assert.match(skipped[0][1],/32 MiB/);
  assert.equal(bank.trackInfo('rest'+count),null);
});

test('CLI prints native project metadata and renders an excerpt without a sound device',t=>{
  const cwd = mkdtempSync(join(tmpdir(),'taf-project-'));
  t.after(()=>rmSync(cwd,{recursive:true,force:true,maxRetries:3}));
  const cli = fileURLToPath(new URL('../bin/taf-audio.js',import.meta.url));
  const run = (...args)=>execFileSync(process.execPath,[cli,...args],{
    cwd,encoding:'utf8',stdio:'pipe',timeout:20000,
  });
  const name = 'pulse.tracker.json';
  writeFileSync(join(cwd,name),encode([pulse]));
  const info = run('info',name);
  assert.match(info,/TAF-Tracker  8 channels  1 pattern  0:04/);
  assert.doesNotMatch(info,/WAV/);
  run('render',name,'clip.wav','--seconds','0.25','--rate','16000');
  const {data} = decodeWav(readFileSync(join(cwd,'clip.wav')));
  assert.equal(data[0].length,4000);
  assert.ok(data[0].some(x=>x!==0));
  truncateSync(join(cwd,name),projectLimit+1);
  assert.throws(()=>run('info',name),/64 KiB/);
});
