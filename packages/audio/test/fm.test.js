import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defineBank, render } from '../src/index.js';
import { chipRate, Opl2 } from '../src/fm/opl2.js';
import { FmPlayer } from '../src/fm/player.js';
import { loadInstruments, loadSong } from '../src/fm/song.js';

const pitch = (x,from = 0,to = x.length) => { let n = -1, first = 0, last = 0; for (let i = from+1; i < to; i++) if (x[i-1] < 0 && x[i] >= 0) { const t = i-x[i]/(x[i]-x[i-1]); if (++n === 0) first = t; last = t; } return n > 0 ? n/(last-first) : 0; };
const peak = x => x.reduce((m,v) => Math.max(m,Math.abs(v)),0), near = (a,b,by,what) => assert.ok(Math.abs(a-b) <= by,(what ?? '')+' '+a+' should be near '+b);

// A bank of plain sines, so a measured pitch is the note.
function genmidi(edit = () => {}) {
  const b = new Uint8Array(8+175*36);
  b.set(new TextEncoder().encode('#OPL_II#'));
  for (let i = 0; i < 175; i++) {
    const at = 8+i*36;
    b[at+2] = 128;
    for (const v of [at+4,at+20]) b.set([0x21,0xf0,0x0f,0,0,63,0,0x21,0xf0,0x0f,0,0,0],v);
    if (i >= 128) { b[at] = 1; b[at+3] = 72; }
  }
  edit(b);
  return b;
}
const varint = n => n > 127 ? [n>>7|128,n&127] : [n];
// Events are [ticks before it, ...bytes].
function mus(events) {
  const body = [];
  events.forEach(([,...bytes],i) => { const wait = events[i+1]?.[0] ?? 0; body.push(wait ? bytes[0]|128 : bytes[0],...bytes.slice(1),...wait ? varint(wait) : []); });
  return Uint8Array.from([77,85,83,26,body.length&255,body.length>>8,16,0,1,0,0,0,0,0,0,0,...body]);
}
function midi(...tracks) {
  const word = n => [n>>8,n&255], long = n => [n>>>24,n>>16&255,n>>8&255,n&255];
  return Uint8Array.from([77,84,104,100,0,0,0,6,...word(tracks.length > 1 ? 1 : 0),...word(tracks.length),...word(100),
    ...tracks.flatMap(t => { const b = t.flatMap(([wait,...bytes]) => [...varint(wait),...bytes]); b.push(0,255,47,0); return [77,84,114,107,...long(b.length),...b]; })]);
}
function sound(song, instruments = genmidi(), seconds = 1, options = {}) {
  const p = new FmPlayer({song:loadSong(song),instruments:loadInstruments(instruments)},48000,options), l = new Float32Array(48000*seconds), r = new Float32Array(l.length);
  p.render(l,r,l.length);
  return Object.assign(l,{player:p});
}

test('envelope times follow the YM3812 data sheet', () => {
  // Milliseconds from silence to full level, by effective rate.
  for (const [rate,ms] of Object.entries({4:2826.24,8:1413.12,16:353.28,24:88.32,32:22.08,40:5.52})) {
    const chip = new Opl2(), x = new Float32Array(1), op = chip.channels[0].car;
    chip.write(0x23,0x21); chip.write(0x63,rate>>2<<4); chip.write(0xb0,32);
    let n = 0;
    while (op.stage === 0 && n < 2e5) { chip.render(x,1); n++; }
    near(n/chipRate*1000/ms,1,.02,'attack '+rate);
  }
});

test('the chip plays the frequency its registers ask for', () => {
  for (const [fnum,block,mult] of [[0x244,4,1],[0x3ff,2,1],[0x200,5,3],[0x244,4,0]]) {
    const chip = new Opl2(), x = new Float32Array(20000);
    chip.write(0x20,1); chip.write(0x40,63); chip.write(0x23,0x20|mult); chip.write(0x63,0xf0); chip.write(0xa0,fnum&255); chip.write(0xb0,32|block<<2|fnum>>8);
    chip.render(x,x.length);
    near(pitch(x)*chipRate,fnum*2**(block-20)*chipRate*(mult || .5),.5);
    near(peak(x),.125,.003);
  }
});

test('MUS, MIDI and SCI0 give the same notes at the same times', () => {
  const m = loadSong(mus([[0,0x40,0,5],[0,0x10,69|128,100],[70,0x00,69],[70,0x10,57],[140,0x60]]));
  assert.deepEqual(m.events.filter(e => e.type === 'on').map(e => [e.at,e.a,e.b]),[[0,69,100],[1,57,100]]);
  assert.equal(m.seconds,2);
  const s = loadSong(midi([[0,0xc0,5],[0,0x90,69,100],[100,69,0],[100,57,100],[127,255,81,3,15,66,64],[73,57,0]]));
  assert.deepEqual(s.events.filter(e => e.type === 'on').map(e => [e.at,e.a]),[[0,69],[1,57]]);
  near(s.seconds,1+1.27*.5+.73,1e-9,'a tempo change part way');
  const head = new Uint8Array(33); head[2] = 4;    // only channel 0 is for AdLib
  const c = loadSong(Uint8Array.from([...head,0,0xc0,5,0,0x90,69,100,0,0x91,40,100,30,0xcf,127,30,0x80,69,0,0,0x90,57,100,60,0xfc]));
  assert.deepEqual(c.events.filter(e => e.type === 'on').map(e => [e.at,e.a]),[[0,69],[1,57]]);
  assert.deepEqual([c.seconds,c.loopAt],[2,.5]);
});

test('notes, bends and drums sound at the right pitch', () => {
  near(pitch(sound(mus([[0,0x10,69|128,127],[280,0x60]])),4000)*48000,440,.5);
  near(pitch(sound(mus([[0,0x20,192],[0,0x10,69|128,127],[280,0x60]])),4000)*48000,440*2**(1/12),1,'half a bend is a semitone');
  near(pitch(sound(mus([[0,0x1f,40|128,127],[280,0x60]])),4000)*48000,523.25,.6,'a drum keeps its own pitch');
  const shifted = genmidi(b => { b[8+4+14] = 244; b[8+4+15] = 255; });
  near(pitch(sound(mus([[0,0x10,69|128,127],[280,0x60]]),shifted),4000)*48000,220,.5,'an instrument may sit an octave down');
});

test('volume falls the way the original driver did', () => {
  const level = v => { const x = sound(mus([[0,0x40,3,127],[0,0x10,69|128,v],[280,0x60]])); return peak(x.subarray(4000)); };
  const full = level(127);
  near(20*Math.log10(level(64)/full),-14.3,1.2);
  near(20*Math.log10(level(32)/full),-28.5,2);
});

test('nine voices are shared, and doubled voices give way first', () => {
  const chord = n => mus([...Array.from({length:n},(_,i) => [0,0x10,(40+i*3)|128,100]),[140,0x60]]);
  const busy = p => p.voices.filter(v => v.on);
  assert.equal(busy(sound(chord(14),undefined,.5).player).length,9);
  assert.deepEqual(busy(sound(chord(14),undefined,.5).player).map(v => v.note).sort((a,b) => a-b)[0],55,'the oldest five were taken');
  const doubled = genmidi(b => { b[8] = 4; });
  assert.equal(busy(sound(chord(3),doubled,.5).player).length,6);
  assert.deepEqual(new Set(busy(sound(chord(9),doubled,.5).player).map(v => v.note)).size,9,'every note survives');
  assert.equal(busy(sound(chord(14),undefined,.5,{voices:18}).player).length,14);
});

test('a song loops from its mark, ends when told, and can be joined late', () => {
  const song = midi([[0,0x90,69,127],[50,69,0],[50,0xb0,111,0],[0,0x90,57,127],[100,57,0]]), instruments = genmidi();
  const bank = defineBank({once:{fm:{song,instruments}},round:{fm:{song,instruments},loop:true}});
  assert.equal(bank.get('once').channel,'music');
  assert.equal(bank.get('once').seconds,1);
  assert.ok(peak(render(bank,'once',{seconds:2}).left.subarray(60000,90000)) < 1e-4);
  const x = render(bank,'round',{seconds:4}).left;
  near(pitch(x,73000,95000)*48000,220,.6,'back at the mark, not the start');
  const p = new FmPlayer({song:loadSong(song),instruments:loadInstruments(instruments)},48000,{loop:true}), l = new Float32Array(9600);
  p.skip(.7); p.render(l,new Float32Array(9600),9600);
  near(pitch(l,1000)*48000,220,.6);
});

test('an SCI0 patch becomes the same registers', () => {
  const b = new Uint8Array(1344);
  // key scale, multiple, feedback, attack, sustain, holds, decay, release, level, tremolo, vibrato, rate scale, FM
  b.set([1,2,3,15,4,1,5,6,33,1,0,1,1],0); b.set([0,1,0,14,3,0,2,7,9,0,1,0,0],13); b[26] = 2; b[27] = 1;
  const {mod, car, link} = loadInstruments(b).find(0).voices[0];
  assert.deepEqual(mod,{mode:0xb2,level:0x61,speed:0xf5,hold:0x46,form:2});
  assert.deepEqual(car,{mode:0x41,level:9,speed:0xe2,hold:0x37,form:1});
  assert.equal(link,6);
});

test('damaged songs and banks fail with a sentence', () => {
  const good = [mus([[0,0x10,69|128,100],[70,0x60]]),midi([[0,0x90,69,100],[100,69,0]])];
  for (const song of good) for (let n = 0; n < song.length-4; n++) try { loadSong(song.subarray(0,n)); } catch (e) { assert.match(e.message,/song|MUS|MIDI/); }
  let seed = 5;
  for (let k = 0; k < 400; k++) {
    const bad = good[k&1].slice();
    for (let j = 0; j < 3; j++) { seed = Math.imul(seed,1103515245)+12345>>>0; bad[4+seed%(bad.length-4)] = seed>>>16; }
    try { const p = new FmPlayer({song:loadSong(bad),instruments:loadInstruments(genmidi())},8000), x = new Float32Array(4000); p.render(x,new Float32Array(4000),4000); assert.ok(x.every(Number.isFinite)); }
    catch (e) { assert.match(e.message,/song|MUS|MIDI/); }
  }
  assert.throws(() => loadInstruments(new Uint8Array(100)),/Not a GENMIDI/);
  assert.throws(() => defineBank({x:{fm:{song:good[0]}}}),/instruments/);
});
