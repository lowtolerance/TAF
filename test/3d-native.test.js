import test from 'node:test';
import assert from 'node:assert/strict';
import {createScene,createViewport3D,bakeCameraSequence} from '@lowtolerance/taf/3d';
import {Screen} from '@lowtolerance/taf/term/screen';
import {encodeCP437,decodeCP437} from '@lowtolerance/taf/term/cp437';

const wall=material=>{
  const scene=createScene();
  scene.quad([-2,1,3],[2,1,3],[2,-1,3],[-2,-1,3],material);
  return scene;
};
const view=tier=>createViewport3D({tier,cols:40,rows:14});
const center=7*40+20;
const paint=frame=>{
  const screen=new Screen(40,14);
  frame.paint(screen);
  return screen;
};

test('cell projection reads authored inks and never samples the graphics material',()=>{
  const scene=wall({
    ansi16:{base:4,ink:11,pattern:['═╬','╬═']},
    indexed256:{base:17,ink:222},truecolor:{base:0x112244,ink:0xffd424},
    get texture(){throw Error('bitmap path');},get color(){throw Error('pixel color');},
  });
  let layout;
  for(const [tier,fg,bg] of [['ansi16',11,4],['indexed256',222,17],['truecolor',0x1ffd424,0x1112244]]){
    const grid=view(tier);
    assert.deepEqual([grid.width,grid.height],[40,28]);
    const screen=paint(grid.render(scene));
    assert.equal(screen.fg[center],fg);
    assert.equal(screen.bg[center],bg);
    const text=screen.ch.join('');
    assert.match(text,/═+╬+/);
    assert.equal(text,decodeCP437(encodeCP437(text)));
    layout??=text;
    assert.equal(text,layout);
  }
});

test('lit planes use the authored shadow, middle and light pens with bounded motifs',()=>{
  const material={ansi16:{base:3,shade:1,light:11,glyph:'+',range:2,edge:14}};
  const scene=wall(material),grid=view();
  scene.ambient=0;
  assert.equal(paint(grid.render(scene)).fg[center],1);
  scene.ambient=.7;
  assert.equal(paint(grid.render(scene)).fg[center],3);
  scene.light(0,0,1,0xffffff,8,4);
  const bright=paint(grid.render(scene));
  assert.equal(bright.fg[center],11);
  assert.ok(bright.bg.every(n=>n>=0&&n<8));
  assert.ok(bright.ch.includes('│'));
  assert.equal(grid.render(scene,{z:1.3}).chars[center],'+');
});

test('priority keeps projected words whole and the depth buffer hides signs',()=>{
  const sign={x:0,y:0,z:2,text:'FIRST'};
  const text=view().render(wall(0),{},[sign,{...sign,text:'CROSSING'},
    {...sign,y:.7,z:4,text:'HIDDEN'}]).chars.join('');
  assert.match(text,/FIRST/);
  assert.doesNotMatch(text,/CROSSING|HIDDEN/);
});

test('depth, transparent keys, screen items and distance-specific sprite art',()=>{
  const scene=wall(0),grid=view();
  const palette={a:['A',11,0],b:['B',13,0],c:['C',15,0]};
  const actor={x:0,y:0,z:2,height:.4,frames:[{rows:['a'],palette},{rows:['b b','bbb'],palette}]};
  const render=(...sprites)=>grid.render(scene,{},[],sprites).chars.join('');
  assert.match(render(actor),/B.B/);
  assert.match(render({...actor,height:.2}),/A/);
  assert.doesNotMatch(render({...actor,z:4}),/[AB]/);
  const overlay={screen:[.5,.5],rows:['c'],palette};
  assert.match(render(overlay,actor),/BCB/);
  assert.doesNotMatch(render({...actor,range:1}),/[AB]/);
  const sequence=bakeCameraSequence(scene,[{t:0}],{cols:40,rows:14,durationsMs:[20],sprites:[overlay]});
  assert.ok(sequence.frames[0].ch.includes('C'));
});

test('cell art rejects control codes, unsupported marks and unsafe inks',()=>{
  for(const ansi16 of [{base:-1},{base:16},{base:4,glyph:'\x1b'},{base:4,pattern:['a','bc']},
      {base:0,pattern:['🌊']},{base:4,ink:72,glyph:'@'}]){
    assert.throws(()=>view().render(wall({ansi16})),/CP437|ink/);
  }
  assert.throws(()=>view().render(wall(0),{},[],[{screen:[.5,.5],rows:['a'],palette:{a:['*',2,9]}}]),/ink/);
});

test('graphics receives its own texture, unaffected by inlays',()=>{
  const grid=createViewport3D({tier:'graphics',width:40,height:28});
  const material={texture:{width:1,height:1,rgba:new Uint8Array([85,172,238,255])},emissive:1};
  const scene=wall(material);
  const expected=grid.render(scene).rgba.slice();
  material.ansi16={base:5,glyph:'=',ink:11};
  assert.deepEqual(grid.render(scene).rgba,expected);
  assert.deepEqual([...expected.slice(4*580,4*581)],[85,172,238,255]);
});

test('motifs wrap at negative UV seams and a higher tier can replace a pattern',()=>{
  const scene=createScene(),uv=[0,-1e-20];
  scene.quad([-2,1,3],[2,1,3],[2,-1,3],[-2,-1,3],{
    ansi16:{base:4,pattern:['#']},indexed256:{base:67,glyph:'@'},
  },[uv,uv,uv,uv]);
  for(const [tier,ch] of [['ansi16','#'],['indexed256','@'],['truecolor','@']]){
    const s=paint(view(tier).render(scene));
    assert.equal(s.ch[center],ch);
    assert.notEqual(s.fg[center],s.bg[center]);
  }
});

test('a sprite crossing a sign respects its depth and keeps words intact',()=>{
  const scene=createScene(), grid=view();
  const sign={x:0,y:0,z:2,text:'EXIT'};
  const text=z=>grid.render(scene,{},[sign],[{
    x:0,y:-z*.08,z,height:.1,frames:[{rows:['x'],palette:{x:['@',15,0]}}],
  }]).chars.join('');
  assert.match(text(5),/EXIT/);
  assert.doesNotMatch(text(1),/[EXIT]/);
  assert.match(text(1),/@/);
});
