import assert from 'node:assert/strict';
import test from 'node:test';
import {glyphWidth} from '../../src/term/cell.js';
import {Screen} from '../../src/term/screen.js';
import {makeCaps} from '../../src/term/caps.js';

test('single-cell graphic ranges and unpaired UTF-16 units keep their widths',()=>{
  for (const [first,last,width] of [[0x2500,0x259f,1],[0x2800,0x28ff,1],[0xd800,0xdfff,0]]) {
    for (let code=first;code<=last;code++) assert.equal(glyphWidth(String.fromCharCode(code),false),width);
  }
  assert.equal(glyphWidth('😀',false),2);
  assert.equal(glyphWidth('界',true),2);
});

test('unchanged text still flushes cursor, style, glyph and projection changes',()=>{
  for (const profile of ['ansi','modern']) {
    const screen=new Screen(40,14), caps=makeCaps(profile);
    screen.set(3,2,'A',7,0,0);
    assert.match(screen.render(caps),/A/);
    assert.equal(screen.render(caps),'');
    screen.cursor={x:3,y:2,visible:true};
    assert.match(screen.render(caps),/\x1b\[3;4H/);
    for (const [fg,bg,at] of [[2,0,0],[2,4,0],[2,4,1]]) {
      screen.set(3,2,'A',fg,bg,at);
      assert.match(screen.render(caps),/A/);
      assert.equal(screen.render(caps),'');
    }
    screen.set(3,2,'B',2,4,1);
    assert.match(screen.render(caps),/B/);
    assert.match(screen.render(makeCaps(profile==='ansi'?'modern':'ansi')),/B/);
  }
});

test('idle balanced frames observe direct writes, projected blocks and invalidation',()=>{
  const caps=makeCaps('modern'), s=new Screen(8,2);
  s.set(0,0,'▀',1,2);
  s.set(1,0,'█',3,4);
  const idle=()=>{
    assert.equal(s.render(caps),'');
    assert.equal(s.render(caps),'');
  };
  assert.ok(s.render(caps));
  idle();
  for (const change of [
    ()=>{s.bg[0]=3;}, ()=>{s.fg[1]=6;}, ()=>{s.at[1]=8;},
    ()=>{s.ch[3]='X';}, ()=>{s.pch[3]='Z';},
    ()=>{s.cursor={visible:true,x:3,y:1};}, ()=>s.invalidate(),
    ()=>s.set(4,0,'界',1,2), ()=>s.set(5,0,'B',3,4),
  ]) {
    change();
    assert.ok(s.render(caps));
    idle();
  }
  assert.ok(s.render({...caps,cellArt:'solid'}));
});

test('solid fallback keeps every box-drawing stroke oriented and leaves CP437 alone',()=>{
  const s = new Screen(128,2);
  const glyphs = Array.from({length:128},(_,i)=>String.fromCodePoint(0x2500+i));
  const diagonal = {'╱':'/','╲':'\\','╳':'X'};
  s.put(0,0,glyphs.join(''));
  s.render(makeCaps('modern',{cellArt:'solid'}));
  for (const [i,glyph] of glyphs.entries()) {
    const expected = '─━┄┅┈┉╌╍═╴╶╸╺╼╾'.includes(glyph) ? '-' :
      '│┃┆┇┊┋╎╏║╵╷╹╻╽╿'.includes(glyph) ? '|' : diagonal[glyph] ?? '+';
    assert.equal(s.pch[i],expected,glyph);
  }
  s.render(makeCaps('ansi',{cellArt:'solid'}));
  assert.deepEqual(s.pch.slice(0,128),glyphs);
});

test('idle ANSI compares writable planes and reserves only the scrolling corner',()=>{
  const s = new Screen(4,2), caps = makeCaps('ansi');
  s.fill(0,0,4,2,'▄',{fg:14,bg:4});
  const idle = ()=>{
    assert.equal(s.render(caps),'');
    assert.equal(s.render(caps),'');
  };
  assert.ok(s.render(caps));
  idle();
  // The final cell can differ indefinitely on a classic terminal.
  s.ch[7]='Z';
  idle();
  for (const change of [
    ()=>{s.ch[6]='X';}, ()=>{s.fg[6]=10;}, ()=>{s.bg[6]=5;}, ()=>{s.at[6]=8;},
    ()=>{s.pch[6]='Y';}, ()=>{s.showCursor(2,1);}, ()=>s.invalidate(),
  ]) {
    change();
    const bytes = s.render(caps);
    assert.ok(bytes);
    assert.doesNotMatch(bytes,/Z/);
    idle();
  }
  assert.match(s.render({...caps,avoidLastCell:false}),/Z/);
});
