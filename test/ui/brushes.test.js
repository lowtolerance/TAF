import assert from 'node:assert/strict';
import {test} from 'node:test';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {Canvas} from '@lowtolerance/taf/term/painter';
import {BOLD,DEFAULT,Screen,rgb} from '@lowtolerance/taf/term/screen';
import {drawing,linearGradient,solid,subcells} from '@lowtolerance/taf/ui/brushes';
import {createElement as h,draw,Surface} from '@lowtolerance/taf';

const rows = frame=>Array.from({length:frame.rows},(_,i)=>frame.ch.slice(i*frame.cols,(i+1)*frame.cols).join(''));

test('translated and nested clips keep brush samples local and reuse Screen and Canvas writes',()=>{
  for (const target of [new Screen(7,4),new Canvas(7,4)]) {
    const art = drawing(target,{glyph:'*',at:BOLD,bg:2});
    const visible = art.clip(2,0,4,3).translate(1,1).clip(0,0,4,4);
    const samples = [];
    visible.fill(-5,-5,20,20,(x,y)=>{ samples.push([x,y]); return x+8*y; });
    assert.deepEqual(samples,[[1,0],[2,0],[3,0],[1,1],[2,1],[3,1]]);
    assert.deepEqual(rows(target),['       ','  ***  ','  ***  ','       ']);
    assert.deepEqual([target.fg[16],target.bg[16],target.at[16]],[9,2,BOLD]);
    art.plot(0,0,solid(14));
    assert.equal(target.ch[0],'*');
    assert.equal(target.fg[0],14);
    assert.equal(target.rows,4);
  }
});

test('outlines have one sample per cell and clipping never creates a false edge',()=>{
  const screen = new Screen(8,5);
  const art = drawing(screen,{glyph:'#'});
  let calls = 0;
  const mark = ()=>{ calls++; return 14; };
  art.rect(0,0,3,4,mark);
  art.rect(4,0,1,4,mark);
  art.rect(5,3,3,1,mark);
  art.rect(6,1,1,1,mark);
  art.rect(0,0,0,3,mark);
  art.fill(0,0,3,0,mark);
  assert.equal(calls,10+4+3+1);
  assert.deepEqual(rows(screen),['### #   ','# # # # ','# # #   ','### ####','        ']);
  screen.clear();
  art.clip(1,1,6,3).rect(0,0,8,5,mark);
  assert.ok(screen.ch.every(c=>c===' '));
  art.rect(-1,-1,4,4,1);
  assert.deepEqual(rows(screen),['  #     ','  #     ','###     ','        ','        ']);
});

test('line rasterization in each octant is reversible, inclusive and independent of clipping',()=>{
  const target = new Screen(7,7), art = drawing(target);
  for (let y=0; y<7; y++) for (let x=0; x<7; x++) {
    target.clear();
    art.line(3,3,x,y,2);
    const path = [...target.ch];
    assert.equal(path.filter(c=>c==='█').length,1+Math.max(Math.abs(x-3),Math.abs(y-3)));
    assert.equal(path[3*7+3],'█');
    assert.equal(path[y*7+x],'█');
    target.clear();
    art.line(x,y,3,3,2);
    assert.deepEqual(target.ch,path);
    target.clear();
    art.clip(2,1,3,4).line(3,3,x,y,2);
    assert.deepEqual(target.ch,path.map((v,i)=>i%7>=2 && i%7<5 && i>=7 && i<35 ? v : ' '));
  }
  target.clear();
  art.line(0,1,4,3,1);
  assert.deepEqual(rows(target).slice(1,4),['█      ',' ██    ','   ██  ']);
});

test('huge lines, fills and outlines visit only visible samples and preserve exact phase',()=>{
  const screen = new Screen(4,4), art = drawing(screen);
  const max = Number.MAX_SAFE_INTEGER;
  let calls = 0;
  const mark = ()=>{ calls++; return 1; };
  art.line(-max,-max,max,max,mark);
  assert.deepEqual(rows(screen),['█   ',' █  ','  █ ','   █']);
  art.line(-max,max,max,-max,mark);
  art.line(-max,10,max,10,mark);
  art.line(8,-max,8,max,mark);
  art.rect(-100,-100,max,max,mark);
  assert.equal(calls,5);
  art.clip(0,0,2,3).fill(-50,-50,max,max,mark);
  assert.equal(calls,11);
  screen.clear();
  art.line(max,max-1,-max,-max,mark);
  assert.deepEqual(rows(screen),['██  ','  █ ','   █','    ']);
});

test('RGB gradients clamp to endpoints and follow local coordinates through clipping',()=>{
  const start = rgb(0,0,10), end = rgb(100,240,210);
  const brush = linearGradient(0,0,2,2,start,end);
  assert.equal(brush(-1,0),start);
  assert.equal(brush(4,1),end);
  assert.equal(brush(2,0),rgb(50,120,110));
  const screen = new Screen(6,2);
  drawing(screen).translate(1,1).clip(1,0,3,1).line(-100,0,100,0,brush);
  assert.deepEqual([...screen.fg.slice(6)],[-1,-1,rgb(25,60,60),rgb(50,120,110),rgb(75,180,160),-1]);
});

test('wide destination pairs crossing a clip survive both edges intact',()=>{
  for (const target of [new Screen(6,1),new Canvas(6,1)]) {
    target.set(0,0,'界',1,2,0);
    target.set(4,0,'界',1,2,0);
    const art = drawing(target,{glyph:'e\u0301'});
    art.clip(1,0,4,1).fill(0,0,6,1,3);
    assert.deepEqual(target.ch,['界','','e\u0301','e\u0301','界','']);
    art.plot(1,0,3);
    art.plot(4,0,3);
    assert.deepEqual(target.ch,[' ','e\u0301','e\u0301','e\u0301','e\u0301',' ']);
  }
});

test('half-block samples share one live JSX frame, preserve either half and round-trip through CP437',()=>{
  const pixels = subcells(4,2,0);
  const {frame,width,height} = pixels;
  assert.deepEqual([width,height,frame.cols,frame.rows],[4,4,4,2]);
  const lower = pixels.translate(0,1).clip(1,0,3,1);
  assert.equal(lower.frame,frame);
  pixels.line(0,0,2,0,1);
  lower.line(0,0,3,0,14);
  pixels.plot(2,0,14);
  pixels.plot(3,1,0);
  assert.deepEqual(frame.ch.slice(0,4),['▀','▄','█',' ']);
  assert.deepEqual([...frame.fg.slice(0,4)],[1,14,14,DEFAULT]);
  assert.deepEqual([...frame.bg.slice(0,4)],[0,1,0,0]);
  const screen = new Screen(5,2);
  const show = ()=>draw(screen,h(Surface,{frame}));
  show();
  assert.equal(rows(screen)[0],'▀▄█  ');
  const ansi = makeCaps('ansi');
  const bytes = ansi.encode(screen.render(ansi));
  for (const byte of [223,220,219]) assert.ok(bytes.includes(byte));
  assert.doesNotMatch(ansi.decode(bytes),/38;[25];|48;[25];/);
  show();
  assert.equal(screen.render(ansi),'');
  pixels.plot(1,1,0);
  pixels.plot(2,0,0);
  show();
  assert.equal(rows(screen)[0],'▀▀▄  ');
  assert.equal(screen.fg[1],1);
  assert.equal(screen.fg[2],14);
  assert.equal(frame,pixels.frame);
  assert.ok(screen.render(ansi).length>0);
});

test('sample order yields the same cell colors and the host handles RGB downgrade',()=>{
  const a = subcells(3,1), b = subcells(3,1);
  const ink = [14,rgb(231,96,55),DEFAULT];
  for (const x of [0,1,2]) {
    a.plot(x,0,ink[x]); a.plot(x,1,3);
    b.plot(x,1,3); b.plot(x,0,ink[x]);
  }
  assert.deepEqual(a.frame,b.frame);
  const light = subcells(2,1,14);
  light.plot(0,1,2);
  light.plot(1,1,DEFAULT);
  assert.deepEqual(light.frame.ch,['▀','▀']);
  assert.deepEqual([...light.frame.fg],[14,14]);
  assert.deepEqual([...light.frame.bg],[2,DEFAULT]);
  const screen = new Screen(4,1);
  draw(screen,h(Surface,{frame:a.frame}));
  assert.match(screen.render(makeCaps('modern')),/48;2;231;96;55/); // lower-half complement keeps the same colors
  assert.match(screen.render(makeCaps('modern',{cellArt:'native'})),/38;2;231;96;55/);
  screen.invalidate();
  assert.doesNotMatch(screen.render(makeCaps('ansi')),/(?:38|48);[25];/);
});

test('malformed glyphs, geometry, style and stale targets are rejected before unsafe writes',()=>{
  const screen = new Screen(3,2), art = drawing(screen);
  for (const glyph of ['','ab','界','\x1b','\ud800','\u202e','\u0301','👩‍🚀','A'+'\u0301'.repeat(32)])
    assert.throws(()=>drawing(screen,{glyph}),/printable/);
  const max = Number.MAX_SAFE_INTEGER;
  for (const bad of [()=>subcells(0,1),()=>subcells(513,512),()=>subcells(max,max),
    ()=>drawing({cols:max,rows:max}),()=>drawing({cols:2,rows:2}),()=>drawing(screen,{at:256}),
    ()=>art.translate(max,0).translate(1,0),()=>art.clip(1,0,max,1),()=>art.clip(0,0,-1,3),
    ()=>art.fill(1,0,-1,2,2),()=>art.plot(1.5,0,4),()=>art.line(0,0,1,Infinity,2),
    ()=>art.plot(0,0,()=>NaN),()=>art.plot(0,0,async()=>1),()=>solid(256),()=>subcells(1,1,-2),
    ()=>linearGradient(0,0,0,0,rgb(0,0,0),rgb(1,1,1)),()=>linearGradient(0,0,1,1,0,15),
    ()=>linearGradient('0',0,1,1,rgb(0,0,0),rgb(1,1,1))]) assert.throws(bad);
  assert.ok(screen.ch.every(c=>c===' '));
  screen.resize(2,1);
  assert.throws(()=>art.plot(0,0,1),/resize/);
});
