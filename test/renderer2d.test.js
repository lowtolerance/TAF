import assert from 'node:assert/strict';
import test from 'node:test';
import {Bitmap,createElement as h,draw} from '@lowtolerance/taf';
import {createRenderer2D,createSprite,createTilemap,createParticles} from '@lowtolerance/taf/2d';
import {Screen} from '@lowtolerance/taf/term/screen';
import {PALETTE16,makeCaps} from '@lowtolerance/taf/term/caps';

const red=0xf800, green=0x07e0, blue=31, white=0xffff;
const render = (width,height) => createRenderer2D({width,height,tier:'graphics'});
const art = rows=>createSprite({rows,palette:{R:0xff0000,G:0x00ff00,B:0x0000ff}});
const snapshot = r=>[...r.finish().pixels];

test('sprites snapshot their palette, flip, clip and outline only the silhouette',()=>{
  const palette = {R:0xff0000,G:0x00ff00}, rows = ['RG','  '];
  const sprite = createSprite({rows,palette}), r = render(4,4);
  palette.R=0; rows[0]='  ';
  r.begin({background:0x0000ff}).sprite(sprite,1,1,{outline:0,flipX:true,flipY:true});
  assert.deepEqual(snapshot(r),[
    blue,blue,blue,blue,
    blue,0,0,blue,
    0,green,red,0,
    blue,0,0,blue,
  ]);
  r.begin().sprite(sprite,-2,1,{outline:0xffffff}).sprite(sprite,3,3);
  assert.deepEqual(snapshot(r),[0,0,0,0, white,0,0,0, 0,0,0,0, 0,0,0,red]);
});

test('tilemaps cull outside the viewport and align partially visible tiles to the camera',()=>{
  const cells = [0,-1,1, 1,0,1];
  const map = createTilemap({cols:3,rows:2,tiles:[art(['RG','BR']),art(['BB','GG'])],cells});
  cells.fill(-1);
  const r = render(4,2);
  assert.deepEqual(snapshot(r.begin({x:1,y:1}).tiles(map)),[red,0,0,green,blue,red,green,blue]);
  map.set(0,0,-1);
  map.set(1,0,0);
  assert.deepEqual(snapshot(r.begin().tiles(map,-1,-1)),[0,blue,red,green,blue,red,green,blue]);
  assert.deepEqual(snapshot(r.begin({x:-2}).tiles(map)),[0,0,0,0,0,0,0,0]);
  assert.throws(()=>map.set(3,0,1),RangeError);
  assert.throws(()=>map.set(1,0,2),RangeError);
});

test('paint order and parallax agree across primitives, camera resets and pinned layers',()=>{
  const r = render(4,2);
  r.begin({x:4,y:2}).layer(.5).rect(2,1,3,1,0xff0000)
    .layer(1).sprite(art(['GB']),6,2).layer(0).rect(-1,0,2,2,0xffffff);
  assert.deepEqual(snapshot(r),[white,red,green,blue,white,0,0,0]);
  r.begin({x:4.2,y:1.8}).rect(4,2,1,1,0xff0000).rect(-10,-1,2,4,0xff0000);
  assert.deepEqual(snapshot(r),[red,0,0,0,0,0,0,0]);
});

test('point lights add, decay with distance and clear between frames without mutating the source',()=>{
  const r = render(5,1);
  r.begin({x:2,background:0xffffff}).light(4,0,2,.5).light(4,0,2,.5);
  const f = r.finish({ambient:0}), [a,b,c,d,e] = f.pixels;
  assert.equal(a,0); assert.equal(e,0); assert.equal(c,white);
  assert.ok(b>0 && b<c); assert.equal(b,d);
  assert.equal(r.finish(),f);
  assert.ok(f.pixels.every(v=>v===white));
  assert.equal(r.begin({background:0xffffff}).finish({ambient:0}).pixels,f.pixels);
  assert.ok(f.pixels.every(v=>!v));
});

test('all tiers produce RGB565 Bitmap frames, stable ordered dithering and legal classic output',()=>{
  const vga = PALETTE16.map(([r,g,b])=>(r>>3)<<11 | (g>>2)<<5 | b>>3);
  const baseline = createRenderer2D({width:16,height:1});
  for (const [i,[r,g,b]] of PALETTE16.entries()) baseline.rect(i,0,1,1,r<<16|g<<8|b);
  assert.deepEqual(snapshot(baseline),vga);
  for (const tier of ['ansi16','indexed256','truecolor','graphics']) {
    const r = createRenderer2D({width:40,height:28,tier,dither:true});
    const f = r.begin({background:0x707070}).finish(), copy = f.pixels.slice();
    assert.ok(f.pixels instanceof Uint16Array);
    assert.ok(new Set(f.pixels).size>1);
    assert.deepEqual(r.finish().pixels,copy);
    r.light(20,14,24,.8).sprite(art(['RGB']),1,1);
    r.finish({ambient:.5});
    if (tier==='ansi16') assert.ok(f.pixels.every(value=>vga.includes(value)));
    if (tier==='indexed256') assert.ok(new Set(f.pixels).size<=256);
    const screen = new Screen(40,14);
    draw(screen,h(Bitmap,{frame:f,describe:()=>'Beacon'}));
    assert.match(screen.ch.join(''),/[▀▄█]/);
    const bytes = screen.render(makeCaps('ansi'));
    assert.doesNotMatch(bytes,/\x1b\[(?:\d+;)*(?:38|48);[25];/);
  }
});

test('particle pools step independently of paint, reclaim expired slots and project through the camera',()=>{
  const p = createParticles({capacity:2,gravity:2}), r = render(3,2);
  const first = {x:1,y:0,life:1,color:0xff0000};
  assert.equal(p.emit(first),true);
  assert.equal(p.emit({x:1,y:0,vx:2,life:2,color:0x0000ff}),true);
  assert.equal(p.emit(first),false);
  p.step(.5); p.step(.5);
  assert.equal(p.count,1);
  assert.equal(p.emit(first),true);
  p.draw(r.begin({x:1}));
  assert.deepEqual(snapshot(r),[red,0,0,0,0,blue]);
  assert.equal(p.count,2);
  p.step();
  assert.equal(p.count,0);
});

test('bad input fails before unbounded work or invalid writes',()=>{
  const r = render(1,1);
  for (const width of [0,-1,2.5,8193,Infinity,NaN])
    assert.throws(()=>render(width,1),RangeError);
  assert.throws(()=>render(1024,513),RangeError);
  assert.throws(()=>art(['R','GG']),RangeError);
  assert.throws(()=>art(['X']),TypeError);
  assert.throws(()=>r.sprite({width:1,height:1},0,0),TypeError);
  assert.throws(()=>r.rect(0,0,1,1,-1),RangeError);
  assert.throws(()=>r.layer(NaN),RangeError);
  assert.throws(()=>r.light(0,0,0),RangeError);
  assert.throws(()=>r.finish({ambient:-1}),RangeError);
  assert.throws(()=>createTilemap({cols:1,rows:1,tiles:[art(['R']),art(['GG'])]}),RangeError);
  assert.throws(()=>createTilemap({cols:1,rows:1,tiles:[art(['R'])],cells:[1]}),RangeError);
  assert.throws(()=>createParticles({capacity:4097}),RangeError);
  assert.throws(()=>createParticles().step(-1),RangeError);
});
