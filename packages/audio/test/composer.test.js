import {test} from 'node:test';
import assert from 'node:assert/strict';
import {composeXM,composeVariants} from '@lowtolerance/taf-audio/composer';
import {defineBank,render} from '@lowtolerance/taf-audio';
import {loadModule,OFF} from '../src/tracker/load.js';

const tone={id:'probe',notes:'A4 . - .'};
const score={title:'Tone check',parts:[tone]};
const sound=module=>defineBank({test:{module}});
const peak=samples=>samples.reduce((p,x)=>Math.max(p,Math.abs(x)),0);

test('an isolated note survives XM encoding, bank loading, playback, sustain and release',()=>{
  const bytes=composeXM(score);
  assert.ok(bytes instanceof Uint8Array);
  assert.deepEqual(composeXM(score),bytes);
  assert.equal(bytes.buffer.byteLength,bytes.length);
  const bank=sound(bytes);
  assert.deepEqual(bank.trackInfo('test'),{format:'XM',title:'Tone check',channels:2,orders:1,patterns:1,instruments:1,seconds:.48});
  assert.deepEqual(bank.position('test',0).hits,[1,0]);
  assert.deepEqual(bank.position('test',.125).hits,[0,0]);
  const {left,right}=render(bank,'test',{rate:48000,seconds:.45});
  for (const side of [left,right]) {
    assert.ok(peak(side.subarray(6400,11000))>.1);
    assert.ok(peak(side.subarray(14400))<1e-7);
    let crossings=0;
    for (let i=1;i<=9600;i++) if (side[i-1]<=0 && side[i]>0) crossings++;
    assert.ok(Math.abs(crossings-88)<=1,'the first 200 ms contain 88 cycles at A4');
  }
});

test('arrangements keep instrument numbers, timing and independent buffers while omitting muted samples',()=>{
  const duet={parts:[tone,{...tone,id:'right',pan:255}]};
  const {full,solo,muted,allowed}=composeVariants(duet,{
    full:{},solo:{include:['right']},muted:{include:['right'],exclude:['right']},allowed:{pitches:['A']},
  });
  assert.deepEqual(full,allowed);
  assert.deepEqual(solo,composeXM(duet,{exclude:['probe']}));
  assert.ok(muted.length<solo.length && solo.length<full.length);
  const bank=defineBank({full:{module:full},solo:{module:solo},muted:{module:muted}});
  assert.deepEqual(bank.position('full',0).hits,[1,2]);
  assert.deepEqual(bank.position('solo',0).hits,[0,2]);
  assert.deepEqual(bank.position('muted',0).hits,[0,0]);
  assert.deepEqual(bank.trackInfo('solo'),bank.trackInfo('full'));
  assert.deepEqual(bank.trackInfo('muted'),bank.trackInfo('full'));
  assert.equal(peak(render(bank,'muted',{seconds:.3}).right),0);
  const {left,right}=render(bank,'solo',{seconds:.1});
  assert.equal(peak(left),0);
  assert.ok(peak(right)>.1);
  full.fill(0);
  assert.ok(allowed[0]);
});

test('pitch classes accept enharmonic spellings and masked attacks encode key-off',()=>{
  const single={parts:[{...tone,notes:'Bb4 . -'}]};
  assert.deepEqual(composeXM(single),composeXM(single,{pitches:['A#']}));
  assert.equal(peak(render(sound(composeXM(single,{pitches:[]})),'test',{seconds:.1}).left),0);
  const module=loadModule(composeXM(single,{pitches:['A']}));
  assert.equal(module.patterns[0][0][0].note,OFF);
  assert.equal(module.patterns[0][0][0].inst,0);
});

test('tokens span pattern boundaries without adding trailing rows, short parts release',()=>{
  const source={bpm:100,speed:4,parts:[{...tone,step:2,notes:'. '.repeat(32)+'| A4 -'},{...tone,notes:'.',id:'blank'}]};
  const bytes=composeXM(source), module=loadModule(bytes), bank=sound(bytes);
  assert.deepEqual(module.patterns.map(p=>p.length),[64,4]);
  assert.deepEqual(module.orders,[0,1]);
  assert.equal(module.patterns[0][1][1].note,OFF);
  assert.ok(Math.abs(bank.trackInfo('test').seconds-6.8)<1e-6);
  assert.deepEqual(bank.position('test',6.41),{order:1,pattern:1,row:0,hits:[1,0]});
});

test('custom mono samples round-trip signed deltas, loop flag and native pitch',()=>{
  for (const data of [Int16Array.of(-32768,32767,-123,0),Float32Array.of(-1,1,-.5,0)]) {
    const sample={data,rate:8363,root:'A4',loop:true};
    const bytes=composeXM({parts:[{...tone,sample}]});
    const instrument=loadModule(bytes).instruments[1].samples[0];
    assert.equal(instrument.relative,-9);
    assert.equal(instrument.fine,0);
    assert.equal(instrument.loop,0);
    assert.deepEqual([...instrument.data.slice(1,5)],[-1,32767/32768,data instanceof Int16Array ? -123/32768 : -.5,0]);
    assert.ok(peak(render(sound(bytes),'test',{seconds:.1}).left)>.05);
  }
  for (const wave of ['sine','square','triangle','saw']) {
    const bytes=composeXM({parts:[{...tone,wave}]});
    assert.ok(peak(render(sound(bytes),'test',{seconds:.1}).left)>.1);
  }
});

test('invalid text, malformed arrangements and oversized scores fail before playback',()=>{
  const sample={data:Float32Array.of(0,1),rate:8000};
  for (const change of [{parts:[]},{parts:[tone,tone]},{speed:0},{bpm:256},{title:'bad\x00'},{tempo:100},
    {parts:Array(33).fill(tone)},{bpm:32,speed:31,parts:[{...tone,notes:'. '.repeat(2000)}]}])
    assert.throws(()=>composeXM({...score,...change}));
  for (const change of [{notes:''},{notes:'| |'},{notes:'H4'},{notes:'A8'},{notes:'Cb0'},{notes:'B#7'},
    {volume:-1},{pan:256},{step:0},{step:1.5},{step:256,notes:'. '.repeat(65)},{wave:'toString'},
    {sample,wave:'sine'},{sample:null},{sample:{...sample,data:Float32Array.of(0,NaN)}},
    {sample:{...sample,data:new Int16Array((1<<20)+1)}},{sample:{...sample,rate:0}}])
    assert.throws(()=>composeXM({parts:[{...tone,...change}]}));
  for (const arrangement of [{exclude:['bogus']},{include:'probe'},{pitches:['A4']},{pitch:[]}])
    assert.throws(()=>composeXM(score,arrangement));
  assert.throws(()=>composeVariants(score,{}));
  assert.throws(()=>composeVariants(score,{'Not a bank ID':{}}));
  const large={parts:[{...tone,notes:'. '.repeat(64),step:256}]};
  const variants=Object.fromEntries(Array.from({length:33},(_,i)=>['variant'+i,{}]));
  assert.throws(()=>composeVariants(large,variants),/budget/);
});
