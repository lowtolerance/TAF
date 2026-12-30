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
