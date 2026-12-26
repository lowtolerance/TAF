import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defineBank, render } from '../src/index.js';
import { loadModule, trackerBudget } from '../src/tracker/load.js';
import { ModulePlayer, ModuleVoice, modulePosition, moduleTimeline } from '../src/tracker/player.js';
import { writeMod, writeS3m, writeXm } from './fixtures/write.js';

const sine = Float32Array.from({length:64},(_,i) => Math.sin(i*Math.PI/8)*.9), instruments = [{name:'Sine',data:sine,loop:64}];
const N = (n,f,p) => ({n,i:1,f,p}), writers = {MOD:writeMod,S3M:writeS3m,XM:writeXm};
const pad = (list,n = 64) => Array.from({length:n},(_,i) => list[i] ? [list[i]] : []);
// Expected values come from libopenmpt. `npm run check:reference` compares whole renders.
const pitches = (bytes,ticks) => {
  const player = new ModulePlayer(loadModule(bytes),48000), l = new Float32Array(960), r = new Float32Array(960), out = [];
  for (let t = 0; t < ticks; t++) { l.fill(0); r.fill(0); player.render(l,r,960); out.push(Math.round(1200*Math.log2(player.channels[0].step*48000/8363))); }
  return out;
};

for (const [format,write] of Object.entries(writers)) test(format+' keeps its title, notes and length', () => {
  const module = loadModule(write({title:'Taf test',orders:[0,1,0],patterns:[pad([N(49),,N(61)]),pad([N(56)])],instruments}));
  assert.equal(module.format,format);
  assert.equal(module.title,'Taf test');
  assert.equal(module.instruments[1].name,'Sine');
  assert.deepEqual(module.orders,[0,1,0]);
  assert.equal(moduleTimeline(module).seconds.toFixed(2),(3*64*.12).toFixed(2));
});

test('arpeggio follows each format', () => {
  const song = {orders:[0],patterns:[pad([N(49),{f:0,p:0x47}])],instruments};
  assert.deepEqual(pitches(writeXm(song),12).slice(6),[0,700,400,0,700,400]);
  assert.deepEqual(pitches(writeMod(song),12).slice(6).map(x => x+16),[0,400,700,0,400,700]);
});

test('vibrato rests on a ProTracker row but holds in FastTracker', () => {
  const song = {orders:[0],patterns:[pad([N(49),...Array(4).fill({f:4,p:0x46})])],instruments};
  const mod = pitches(writeMod(song),18), xm = pitches(writeXm(song),18);
  assert.equal(mod[12],mod[0]);
  assert.ok(Math.abs(xm[12]+71) < 3,String(xm[12]));
});

test('loops, breaks, jumps and delays keep time', () => {
  const seconds = (rows,orders = [0]) => moduleTimeline(loadModule(writeMod({orders,patterns:[pad(rows)],instruments}))).seconds;
  const row = .12;
  assert.equal(seconds([N(49),{f:13,p:0}],[0,0]).toFixed(2),(4*row).toFixed(2));
  assert.equal(seconds([{f:14,p:0x60},,{f:14,p:0x62},{f:13,p:0}]).toFixed(2),(10*row).toFixed(2));
  assert.equal(seconds([{f:14,p:0xe3},{f:13,p:0}]).toFixed(2),(5*row).toFixed(2));
  assert.equal(seconds([{f:15,p:3},{f:13,p:0}]).toFixed(2),(row).toFixed(2));
  const jumping = loadModule(writeMod({orders:[0,1],patterns:[pad([{f:13,p:0}]),pad([,{f:11,p:1}])],instruments})), line = moduleTimeline(jumping);
  assert.equal(line.seconds.toFixed(2),(3*row).toFixed(2));
  assert.equal(line.loopAt.toFixed(2),row.toFixed(2),'it comes back to the second order, not the start');
  assert.deepEqual(modulePosition(jumping,row*4.5),{order:1,row:1,pattern:1,hits:[0,0,0,0]});
});

test('damaged files fail with a sentence, never a hang', () => {
  const song = {orders:[0],patterns:[pad([N(49)])],instruments};
  for (const write of Object.values(writers)) {
    const whole = write(song);
    for (let n = 0; n < whole.length; n += Math.ceil(whole.length/60)) try { moduleTimeline(loadModule(whole.subarray(0,n))); } catch (error) { assert.match(error.message,/module|MOD|XM|S3M/); }
    let seed = 7;
    for (let k = 0; k < 150; k++) {
      const bad = whole.slice();
      for (let j = 0; j < 12; j++) { seed = Math.imul(seed,1103515245)+12345>>>0; bad[seed%Math.min(bad.length,1400)] = seed>>>16; }
      let module;
      try { module = loadModule(bad); } catch (error) { assert.match(error.message,/module|MOD|XM|S3M/); continue; }
      const player = new ModulePlayer(module,8000), l = new Float32Array(8000), r = new Float32Array(8000);
      player.render(l,r,8000);
      assert.ok(l.every(Number.isFinite));
    }
  }
});

test('a module in a bank reports the row it is on', () => {
  const bank = defineBank({tune:{module:writeXm({orders:[0],patterns:[pad([N(49)],16)],instruments}),loop:true}});
  assert.equal(bank.get('tune').channel,'music');
  assert.deepEqual(bank.position('tune',.5),{order:0,row:4,pattern:0,hits:[0,0,0,0]});
  assert.deepEqual(bank.position('tune',1.92+.3),{order:0,row:2,pattern:0,hits:[0,0,0,0]});
  assert.deepEqual(bank.position('tune',.05).hits,[1,0,0,0]);
  assert.ok(render(bank,'tune',{seconds:4}).left.subarray(-4800).some(x => Math.abs(x) > .05),'still looping');
});

for (const [format,write] of Object.entries(writers)) test(format+' bank exposes safe metadata and renders the indicated rows', () => {
  // One isolated test pulse on the second row, preceded by silence.
  const bytes = write({title:'Pulse\x1b[2J',orders:[0],patterns:[pad([,N(49)])],instruments});
  const bank = defineBank({test:{module:bytes},click:{synth:{}}});
  bytes.fill(0);
  const info = bank.trackInfo('test');
  assert.ok(Object.isFrozen(info));
  assert.deepEqual(info,{format,title:'Pulse [2J',channels:4,orders:1,patterns:1,
    instruments:format === 'MOD' ? 31 : 1,seconds:bank.get('test').seconds});
  assert.ok(Math.abs(info.seconds-64*.12) < 1e-6);
  assert.equal(bank.trackInfo('click'),null);
  assert.equal(bank.trackInfo('unknown'),null);
  assert.deepEqual(bank.position('test',.06).hits,[0,0,0,0]);
  assert.equal(bank.position('test',7.68).row,0);
  assert.equal(bank.position('test',7.68*4).row,0);
  assert.deepEqual(bank.position('test',.18),{order:0,pattern:0,row:1,hits:[1,0,0,0]});
  const {left,right} = render(bank,'test',{rate:16000,seconds:.24});
  for (const samples of [left,right]) {
    assert.ok(samples.every(Number.isFinite));
    assert.ok(samples.subarray(0,1920).every(x=>x===0));
    assert.ok(samples.subarray(1920).some(x=>Math.abs(x)>.05));
  }
});

test('late playback at a different speed joins the correct XM restart order and row', () => {
  const module = writeXm({orders:[0,1],patterns:[pad([],2),pad([,N(49)],4)],restart:1,instruments});
  const bank = defineBank({test:{module,loop:true}});
  const asset = bank.get('test');
  assert.ok(Math.abs(asset.loopAt-.24)<1e-6);
  for (const speed of [.5,1,2]) {
    const voice = new ModuleVoice(asset,16000,{speed});
    const elapsed = (asset.seconds+.48*100000+.18)/speed;
    voice.skip(elapsed);
    const {order,row,pattern} = voice.position;
    assert.deepEqual({order,row,pattern},{order:1,row:1,pattern:1});
    assert.deepEqual(bank.position('test',elapsed*speed),{order,row,pattern,hits:[1,0,0,0]});
    const left = new Float32Array(192);
    voice.render(left,new Float32Array(192),192);
    assert.ok(left.some(x=>Math.abs(x)>.05));
  }
});

test('decoded budgets include empty patterns, aliased sample pointers and repeated orders', () => {
  const song = {orders:[0,0],patterns:[pad([])],instruments};
  const bytes = writeXm(song);
  const empty = bytes.slice(0,345);
  const header = new DataView(empty.buffer);
  header.setUint16(72,0,true);
  header.setUint16(343,0,true);
  const budget = {...trackerBudget(),cells:256};
  loadModule(empty,budget);
  assert.throws(()=>loadModule(empty,budget),/cells budget/);
  const s3m = writeS3m({...song,instruments:[instruments[0],instruments[0]]});
  const view = new DataView(s3m.buffer), first = 96+view.getUint16(32,true);
  view.setUint16(first+2,view.getUint16(first,true),true);
  assert.throws(()=>loadModule(s3m,{...trackerBudget(),samples:64}),/samples budget/);
  assert.throws(()=>moduleTimeline(loadModule(bytes),{...trackerBudget(),playedCells:256}),/playedCells budget/);
});

test('invalid XM timing, headers, sizes and oversized duration are rejected before playback', () => {
  const source = {orders:[0],patterns:[pad([])],instruments};
  const xm = writeXm(source);
  const instrument = 336+9+64*4;
  for (const [at,value,why] of [[76,65535,/header/],[78,65535,/header/],[336,0,/pattern/],
    [343,1,/pattern/],[instrument+27,65535,/instrument/],[instrument+29,0,/sample headers/]]) {
    const bad = xm.slice();
    new DataView(bad.buffer).setUint16(at,value,true);
    assert.throws(()=>defineBank({bad:{module:bad}}),why);
  }
  const long = writeS3m({...source,orders:[0,0,0],speed:255,tempo:32});
  assert.throws(()=>defineBank({long:{module:long}}),/one hour/);
  for (const write of Object.values(writers)) {
    const short = write(source).subarray(0,-60);
    assert.throws(()=>defineBank({short:{module:short}}),/cut short|header/i);
  }
});
