import assert from 'node:assert/strict';
import test from 'node:test';
import {createSurface,prepareFrame} from '@lowtolerance/taf';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {lettering} from '@lowtolerance/taf/term/lettering';
import {Screen} from '@lowtolerance/taf/term/screen';

const ansi=makeCaps('ansi'), utf8=makeCaps('modern');

test('shared borders join at ends and crossings, with classic CP437 wire bytes',()=>{
  const screen = new Screen(10,5);
  const letters = lettering(screen,ansi);
  function paint() {
    letters.box(0,0,5,5,{fg:14}).box(4,0,5,5,{fg:11}).rule(8,2,0,2,{fg:12});
  }
  paint();
  assert.deepEqual(screen.ch.join('').match(/.{10}/g),[
    '┌───┬───┐ ','│   │   │ ','├───┼───┤ ','│   │   │ ','└───┴───┘ ',
  ]);
  assert.equal(screen.get(4,2).fg,12);
  const wire = ansi.encode(screen.render(ansi));
  for (const code of [0xc2,0xc3,0xc5,0xb4,0xc1]) assert.ok(wire.includes(code));
  paint();
  assert.equal(screen.render(ansi),'');
});

test('plain cells retain ASCII joins with neither color nor attributes',()=>{
  const target = createSurface(5,3), style={fg:14,bg:4,at:1};
  lettering(target,{...utf8,plain:true}).box(0,0,5,3,style)
    .rule(2,2,2,0,style).label(3,1,1,'A',style);
  assert.deepEqual(target.ch.join('').match(/.{5}/g),['+-+-+','| |A|','+-+-+']);
  assert.ok(target.fg.every(v=>v===-1) && target.bg.every(v=>v===-1) && target.at.every(v=>v===0));
  assert.equal(target.coverage[6],0);
});

test('alignment uses encoded grapheme widths, replaces control characters and never bisects a cluster',()=>{
  const target=createSurface(8,4);
  const text='e\u0301界👩‍🚀!';
  lettering(target,utf8)
    .label(0,0,7,text,{align:'center',fg:5})
    .label(0,1,4,text,{align:'right'})
    .label(-1,2,5,'界1️⃣\x1b');
  lettering(target,ansi).label(0,3,8,text,{align:'right'});
  assert.deepEqual(target.ch.slice(0,8),['e\u0301','界','','👩‍🚀','','!',' ',' ']);
  assert.deepEqual(target.ch.slice(8,16),[' ','e\u0301','界','',' ',' ',' ',' ']);
  assert.deepEqual(target.ch.slice(16,24),[' ','1️⃣','','?',' ',' ',' ',' ']);
  assert.deepEqual(target.ch.slice(24),[' ',' ',' ',' ','é','?','?','!']);
  assert.equal(ansi.encode(target.ch.slice(24).join(''))[4],0x82);
  assert.equal(target.coverage[18],255);
  assert.doesNotThrow(()=>prepareFrame(target));
});

test('clipping respects wide pairs across both edges and bounds oversized rules',()=>{
  const target = createSurface(8,3);
  for (let y=0;y<3;y++) {
    target.set(0,y,'界');
    target.set(6,y,'界');
  }
  lettering(target,utf8).rule(1,0,6,0).rule(1,0,1,2).label(1,1,6,'ABCDXY')
    .rule(2,2,5,2).rule(3,-1e12,3,1e12);
  assert.deepEqual(target.ch.slice(0,8),['界','','─','┼','─','─','界','']);
  assert.deepEqual(target.ch.slice(8,16),['界','','B','│','D','X','界','']);
  assert.deepEqual(target.ch.slice(16),['界','','─','┼','─','─','界','']);
  assert.doesNotThrow(()=>prepareFrame(target));
});

test('invalid geometry, malformed styles and resized contexts fail before painting',()=>{
  const target = new Screen(5,2);
  const letters=lettering(target,utf8);
  for(const bad of [
    ()=>letters.rule(0,0,1,1), ()=>letters.box(.5,0,2,2),
    ()=>letters.box(0,0,2,2,{fg:256}), ()=>letters.label(0,0,-1,'x'),
    ()=>letters.label(0,0,2,'x',{align:'sideways'}),
  ]) assert.throws(bad,RangeError);
  assert.equal(target.ch.join(''),' '.repeat(10));
  target.resize(4,3);
  assert.throws(()=>letters.rule(0,0,1,0),/resize/);
});
