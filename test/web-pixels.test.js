import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as turn} from 'node:timers/promises';
import {Bitmap,createElement as h,presentationTier,runView} from '@lowtolerance/taf';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {runApp} from '@lowtolerance/taf/runtime';
import {encodeFrame,paintCells,paintImages} from '../src/dev/web/painter.js';

const solid = (width,height,value) => ({width,height,pixels:new Uint16Array(width*height).fill(value)});
async function mount(t,render,{pixels = {width:9,height:18},...transport} = {}) {
  const wire = Object.assign(new MemoryTransport({cols:20,rows:10,cells:true,...transport}),{pixels});
  const session = new TerminalSession(wire);
  let ctx, ui;
  const running = runApp(session,view=>runView(ui = view,context=>{ ctx = context; return render(context); }));
  running.catch(()=>{});
  t.after(()=>session.close());
  const settle = async()=>{ for (let i=0;i<6;i++) await turn(); };
  await settle();
  return {wire,ui,settle,take:()=>wire.take().at(-1),redraw:async()=>{ ctx.invalidate(); await settle(); return wire.take().at(-1); }};
}

test('an in-page host receives detached pixels for an image of any size',async t=>{
  const frame = {width:4,height:4,pitch:6,pixels:new Uint16Array(24).fill(31)};
  const app = await mount(t,()=>h('layer',{},h(Bitmap,{frame,x:3,y:2,w:8,h:4})));
  const {images} = app.take();
  assert.equal(images.length,1);
  const [{runs,pixels,...box}] = images;
  assert.deepEqual(box,{x:3,y:2,w:8,h:4,width:4,height:4});
  assert.deepEqual(runs,[[2,3,11],[3,3,11],[4,3,11],[5,3,11]]);
  assert.equal(pixels.length,16);
  frame.pixels.fill(0);
  assert.equal(pixels[0],31,'an app may reuse its buffer');
});

test('later paint keeps its cells and an odd edge keeps half a row',async t=>{
  let label = true;
  const app = await mount(t,()=>h('layer',{},h(Bitmap,{frame:solid(4,1,0xffff),w:8,h:3}),label && h('text',{x:2,y:1,w:3,h:1},'Hi!')));
  const [image] = app.take().images;
  assert.deepEqual([image.x,image.y,image.w,image.h],[0,1,8,1]);
  assert.deepEqual(image.runs,[[1,0,2],[1,5,8]]);
  label = false;
  assert.deepEqual((await app.redraw()).images[0].runs,[[1,0,8]]);
});

test('effects, covered images and hosts without pixels stay on cells',async t=>{
  let tree = h(Bitmap,{frame:solid(2,2,31),opacity:.6});
  const app = await mount(t,()=>tree);
  assert.equal(app.take().images,undefined);
  tree = h('layer',{},h(Bitmap,{frame:solid(2,2,31)}),h('box',{w:20,h:10}));
  assert.deepEqual((await app.redraw()).images,[]);
  tree = h('text',{},'Done');
  assert.equal((await app.redraw()).images,undefined);
  const plain = await mount(t,()=>h(Bitmap,{frame:solid(2,2,31)}),{pixels:null});
  assert.equal(plain.take().images,undefined);
  assert.equal(plain.ui.capabilities.graphicsMode,'text');
  assert.equal('cellPixels' in plain.ui.capabilities,false);
});

test('apps can choose the graphics tier and an image size',async t=>{
  const {ui} = await mount(t,()=>null);
  const caps = ui.capabilities;
  assert.equal(caps.graphicsMode,'web');
  assert.deepEqual(caps.cellPixels,{width:9,height:18});
  assert.equal(presentationTier(caps,caps.graphicsMode),'graphics');
  assert.equal(presentationTier(caps),'truecolor');
});

// A recording context is enough to check geometry and order without a browser.
function canvas(width,height) {
  const calls = [], record = name => (...args)=>calls.push([name,...args]);
  return {calls,canvas:{width,height},createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
    ...Object.fromEntries(['fillRect','fillText','save','restore','beginPath','rect','clip','drawImage','putImageData'].map(name=>[name,record(name)]))};
}
const cells = images => encodeFrame({cols:4,rows:3,ch:Array(12).fill(' '),fg:new Int32Array(12),bg:new Int32Array(12),at:new Uint8Array(12),cursor:{visible:false},images});

test('the painter clips to visible cells and repaints rows an image leaves',()=>{
  const image = {x:1,y:1,w:2,h:1.5,runs:[[1,1,3],[2,1,2]],width:2,height:1,pixels:Uint16Array.of(0xf800,31)};
  const on = cells([image]), off = cells([]), ctx = canvas(40,60), source = canvas(2,1);
  const buffers = paintImages(ctx,on,[],()=>({width:2,height:1,getContext:()=>source}));
  assert.deepEqual(ctx.calls.filter(([name])=>name==='rect'),[['rect',10,20,20,20],['rect',10,40,10,20]]);
  assert.deepEqual(ctx.calls.find(([name])=>name==='drawImage').slice(2),[10,20,20,30]);
  assert.equal(ctx.imageSmoothingEnabled,false);
  assert.deepEqual([...source.calls[0][1].data],[255,0,0,255,0,0,255,255]);
  assert.equal(paintImages(ctx,off,buffers).length,0);
  const rows = (before,frame)=>{ const c = canvas(40,60); paintCells(c,frame,{before}); return [...new Set(c.calls.filter(([n])=>n==='fillRect').map(([,,y])=>y/20))]; };
  assert.deepEqual(rows(on,off),[1,2]);
  assert.deepEqual(rows(on,cells([{...image}])),[],'a new picture in the same place needs no text repaint');
});
