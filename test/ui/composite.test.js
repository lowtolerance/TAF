import test from 'node:test';
import assert from 'node:assert/strict';
import {Layer, Surface, Text, createElement as h, createSurface, draw, prepareFrame} from '@lowtolerance/taf';
import {composeTransition} from '@lowtolerance/taf/ui/transition';
import {Screen, rgb, BOLD} from '@lowtolerance/taf/term/screen';
import {makeCaps, sameColor, colorSgr} from '@lowtolerance/taf/term/caps';

const art = (frame,props={})=>h(Surface,{frame,...props});
const text = (label,props={})=>h(Text,props,label);
const ink = rgb(255,255,255), black = rgb(0,0,0);
function field(cols=6,rows=1) {
  const target = new Screen(cols,rows);
  target.fill(0,0,cols,rows,'.',{fg:black,bg:black});
  return target;
}

test('offscreen writes distinguish opaque spaces from holes and detach coverage',()=>{
  const source=createSurface(6,1);
  source.put(1,0,'A B',{fg:9});
  const saved=source.snapshot();
  const ready=prepareFrame(source);
  source.clear();
  assert.deepEqual([...source.coverage],Array(6).fill(255));
  source.erase();
  assert.deepEqual([...source.coverage],Array(6).fill(0));
  source.restore(saved);
  saved.coverage.fill(0);
  assert.throws(()=>{ready.coverage[2]=0;});
  for (const frame of [source,ready]) {
    const target=field();
    draw(target,art(frame));
    assert.equal(target.ch.join(''),'.A B..');
    target.fill(0,0,6,1,'.');
    draw(target,art(frame,{transparentSpaces:true}));
    assert.equal(target.ch.join(''),'.A.B..');
  }
  source.resize(2,2);
  assert.equal(source.coverage.length,4);
  assert.equal(source.coverage.some(Boolean),false);
  assert.throws(()=>source.resize(513,512));
  assert.equal(source.cols,2);
});

test('all four blend modes use rounded byte channels and preserve simple indexed copies',()=>{
  const source=createSurface(1,1);
  source.set(0,0,'B',rgb(128,32,255),rgb(255,128,0),BOLD);
  for (const [blend,f,b] of [
    ['normal',[128,32,255],[255,128,0]],
    ['multiply',[32,16,32],[128,32,0]],
    ['screen',[160,144,255],[255,160,32]],
    ['add',[192,160,255],[255,192,32]],
  ]) {
    const screen=field(1);
    screen.set(0,0,'A',rgb(64,128,32),rgb(128,64,32));
    draw(screen,art(source,{blend}));
    assert.deepEqual(screen.get(0,0),{ch:'B',fg:rgb(...f),bg:rgb(...b),at:BOLD});
  }
  const target=field();
  source.set(0,0,'T',1,4);
  draw(target,art(source,{palette:[9,11]}));
  assert.deepEqual(target.get(0,0),{ch:'T',fg:11,bg:4,at:0});
  assert.equal(source.fg[0],1);
});

test('a mask follows clipped source coordinates and multiplies uniform opacity once',()=>{
  const source=createSurface(5,1), screen=field(4);
  source.put(0,0,'abcde',{fg:15,at:BOLD});
  const mask=new Uint8Array([255,0,127,128,255]);
  draw(screen,art(source,{x:-1,mask}));
  assert.equal(screen.ch.join(''),'..de');
  assert.deepEqual([...screen.at],[0,0,1,1]);
  assert.deepEqual([...screen.fg],[black,rgb(127,127,127),rgb(128,128,128),15]);
  const next=field(4);
  draw(next,art(source,{x:-1,opacity:0.5,mask}));
  assert.equal(next.ch.join(''),'...e');
  assert.deepEqual([...next.fg],[black,rgb(64,64,64),rgb(64,64,64),rgb(128,128,128)]);
  assert.equal(next.bg[2],black);
  assert.equal(next.bg[3],-1);
});

test('nested clipped groups flatten children before applying palette and opacity',()=>{
  const target=field(10,3);
  draw(target,h(Layer,{x:-1,y:0,w:9,h:3,opacity:0.5,palette:[0,ink]},
    text('ABCDEFGH',{x:1,y:1,fg:1}),
    h(Layer,{x:3,y:1,w:4,h:1,opacity:0.5},
      text('ZZZ',{fg:1}),text('xy',{x:1,fg:1}))),{x:2,y:0,w:6,h:3});
  assert.equal(target.ch.slice(10,20).join(''),'..ABZxyF..');
  for (let x=2;x<8;x++) assert.equal(target.get(x,1).fg,rgb(128,128,128));
  assert.ok(target.ch.slice(20).every(c=>c==='.'));
  const backing=createSurface(4,1);
  draw(backing,h(Layer,{opacity:0.5},text('A',{fg:ink}),text('B',{fg:ink})));
  assert.deepEqual([...backing.coverage],[128,0,0,0]);
  const dest=field(4);
  draw(dest,art(backing,{opacity:0.5}));
  assert.equal(dest.ch.join(''),'....');
  assert.equal(dest.fg[0],rgb(64,64,64));
});

test('opacity against a hole, masked wide pairs and clipped repair keep glyphs atomic',()=>{
  const source=createSurface(2,1);
  source.put(0,0,'界',{fg:ink});
  const screen=field(4);
  draw(screen,art(source,{mask:new Uint8Array([255,0])}));
  assert.equal(screen.ch.join(''),'....');
  draw(screen,art(source,{opacity:0.25}));
  assert.equal(screen.ch.join(''),'....');
  assert.deepEqual([...screen.fg].slice(0,2),[rgb(64,64,64),rgb(64,64,64)]);
  draw(screen,art(source,{opacity:0.7,x:1}));
  assert.deepEqual(screen.ch,['.','界','','.']);
  assert.equal(screen.fg[1],screen.fg[2]);
  for (const x of [1,2]) for (const opacity of [1,0.8]) {
    draw(screen,h(Layer,{x,w:1,opacity},text('X')));
    assert.deepEqual(screen.ch,['.','界','','.']);
    prepareFrame(screen);
  }
  const partial=createSurface(2,1);
  partial.put(0,0,'A');
  draw(partial,art(source,{opacity:0.25}));
  assert.equal(partial.ch[0],'A');
  assert.equal(partial.coverage[1],0);
  prepareFrame(partial);
});

test('sparse frame transitions retain coverage through clipping, slides, dissolves and stills',()=>{
  const from=createSurface(4,1), to=createSurface(4,1);
  from.set(0,0,'A');
  to.set(3,0,'B');
  for (const transition of ['wipe','slide','wipeDown','slideDown','dissolve','cut']) {
    const frame=composeTransition(from,to,0.5,{transition});
    for (let i=0;i<4;i++) assert.equal(frame.coverage[i],frame.ch[i]===' ' ? 0 : 255);
    const still=composeTransition(from,to,0.25,{transition,mode:'reduced'});
    assert.deepEqual(still,to.snapshot());
    assert.notEqual(still.coverage,to.coverage);
    const dest=field(4);
    draw(dest,art(still));
    assert.equal(dest.ch.join(''),'...B');
  }
});

test('classic profiles quantize indexed and mixed colors consistently and re-diff to silence',()=>{
  const ansi=makeCaps('ansi'), modern=makeCaps('modern');
  const screen=field(257,2);
  for (let i=0;i<256;i++) screen.set(i,0,'█',i,255-i);
  assert.doesNotMatch(screen.render(ansi),/(38|48);[25];/);
  assert.equal(screen.render(ansi),'');
  assert.equal(colorSgr(196,false,modern),'38;5;196');
  for (const [index,packed] of [[16,black],[196,rgb(255,0,0)],[231,ink],[232,rgb(8,8,8)],[255,rgb(238,238,238)]]) {
    assert.ok(sameColor(index,packed,ansi));
    assert.equal(colorSgr(index,false,ansi),colorSgr(packed,false,ansi));
    screen.set(index,0,'█',packed,255-index);
  }
  assert.equal(screen.render(ansi),'');
});

test('malformed layers and excessive work fail before unbounded intermediate allocations',()=>{
  const screen=field(4,2), source=createSurface(1,1);
  for (const props of [{opacity:NaN},{opacity:1.1},{opacity:-1},{zIndex:1.1},{zIndex:null},
      {blend:'difference'},{palette:[400]},{palette:Array(257).fill(0)},{mask:new Uint8Array(2)},{mask:[1]}])
    assert.throws(()=>draw(screen,art(source,props)));
  assert.throws(()=>draw(screen,art({...source,coverage:[300]})));
  assert.throws(()=>prepareFrame({...source,coverage:[]}));
  assert.throws(()=>draw(screen,art(screen)));
  assert.throws(()=>draw(new Screen(513,512),h(Layer,{opacity:0.4},text('large'))),/262144/);
  draw(screen,h(Layer,{w:1000000,h:1000000,opacity:0.8},text('safe')));
  assert.equal(screen.ch.slice(0,4).join(''),'safe');
});
