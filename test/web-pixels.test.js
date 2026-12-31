import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as turn} from 'node:timers/promises';
import {Bitmap,createElement as h,presentationTier,runView} from '@lowtolerance/taf';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {runApp} from '@lowtolerance/taf/runtime';
import {mount as mountPage,gridSize} from '@lowtolerance/taf/web';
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

test('pixel fit uses the measured screen, including rounded source sizes and fractional cells',async t=>{
  for (const [cssW,cssH,dpr,scale] of [[390,340,1,1],[390,340,3,4],[768,680,1,2],[844,390,2,3]]) {
    const {cols,rows} = gridSize(cssW,cssH);
    const w = cssW*dpr, hpx = cssH*dpr;
    const frame = solid(Math.round(w/scale),Math.round(hpx/scale),31);
    const app = await mount(t,()=>h(Bitmap,{frame}),{cols,rows,pixels:{width:w/cols,height:hpx/rows}});
    const snapshot = app.take(), [image] = snapshot.images;
    assert.deepEqual(image.runs,Array.from({length:rows},(_,y)=>[y,0,cols]));
    const ctx = canvas(w,hpx);
    paintImages(ctx,snapshot,[],()=>({getContext:()=>canvas(frame.width,frame.height)}));
    assert.deepEqual(ctx.calls.find(([op])=>op==='drawImage').slice(2),[0,0,w,hpx]);
    assert.ok(!ctx.calls.some(([op])=>op==='fillRect'),'no letterbox cleanup on a full image');
  }
});

test('a clipped square keeps its aspect and logical origin, with later text above the letterbox',async t=>{
  const app = await mount(t,()=>h('layer',{},
    h(Bitmap,{frame:solid(8,8,31),x:-1,y:1,w:10,h:4}),
    h('text',{x:0,y:1,w:2,h:1},'Hi')),{pixels:{width:10,height:17}});
  const frame = app.take(), [image] = frame.images;
  assert.deepEqual(image.runs,[[1,2,8],[2,0,8],[3,0,8],[4,0,8]]);
  const ctx = canvas(200,170);
  paintImages(ctx,frame,[],()=>({getContext:()=>canvas(8,8)}));
  assert.deepEqual(ctx.calls.find(([op])=>op==='drawImage').slice(2),[6,17,68,68]);
  assert.deepEqual(ctx.calls.map(([op])=>op),['save','beginPath','rect','rect','rect','rect','clip','fillRect','drawImage','restore']);
});

test('a static exported view gets fresh pixel sizes on same-grid resize and DPR changes',async t=>{
  const box = {width:390,height:340}, renders = [], ctx = canvas(0,0);
  let observe, media;
  const window = Object.assign(new EventTarget(),{
    navigator:{language:'en'}, devicePixelRatio:1, requestAnimationFrame:setImmediate,
    ResizeObserver:class {
      constructor(callback) { observe = callback; }
      observe() {}
      disconnect() { observe = undefined; }
    },
    matchMedia:()=>media=new EventTarget(),
  });
  const document = Object.assign(new EventTarget(),{defaultView:window});
  const screen = Object.assign(new EventTarget(),{
    ownerDocument:document,getBoundingClientRect:()=>box,getContext:()=>ctx,focus(){},
  });
  ctx.canvas = screen;
  const root = {ownerDocument:document,querySelectorAll:()=>[],
    querySelector:key=>key==='[data-taf=screen]' ? screen : new EventTarget()};
  const page = mountPage(ui=>runView(ui,({cols,rows})=>{
    const {width,height} = ui.capabilities.cellPixels;
    renders.push([cols,rows,Math.round(width*cols),Math.round(height*rows)]);
    return null;
  }),{root});
  t.after(page.close);
  async function expectSize(w,h) {
    for (let i=0;i<6;i++) await turn();
    assert.deepEqual(renders.at(-1),[40,18,w,h]);
    assert.deepEqual([screen.width,screen.height],[w,h]);
  }
  await expectSize(390,340);
  box.width = 391.4;
  observe();
  await expectSize(391,340);
  window.devicePixelRatio = 2;
  media.dispatchEvent(new Event('change'));
  await expectSize(783,680);
  window.devicePixelRatio = 3;
  media.dispatchEvent(new Event('change'));
  await expectSize(1174,1020);
  page.close();
  assert.equal(observe,undefined);
  await page.done;
});

test('suspended animation frames still paint the first screen and resume without stale drains',async t=>{
  let now=0,ui;
  t.mock.method(performance,'now',()=>now);
  t.mock.timers.enable({apis:['setTimeout']});
  const callbacks=[], ctx=canvas(0,0), boot={hidden:false};
  const window=Object.assign(new EventTarget(),{
    navigator:{language:'en'},devicePixelRatio:1,
    requestAnimationFrame:fn=>callbacks.push(fn),
    ResizeObserver:class {observe() {} disconnect() {}},
    matchMedia:()=>new EventTarget(),
  });
  const document=Object.assign(new EventTarget(),{defaultView:window});
  const screen=Object.assign(new EventTarget(),{
    ownerDocument:document,getBoundingClientRect:()=>({width:390,height:340}),getContext:()=>ctx,focus(){},
  });
  ctx.canvas=screen;
  const row=Object.assign(new EventTarget(),{hidden:true});
  const root={ownerDocument:document,querySelectorAll:()=>[],
    querySelector:key=>({'[data-taf=screen]':screen,'[data-taf=boot]':boot,'[data-taf=keys]':row}[key]??new EventTarget())};
  let refresh;
  const page=mountPage(view=>runView(ui=view,ctx=>{ refresh=ctx.invalidate; return null; }),{root});
  t.after(page.close);
  await turn();
  assert.equal(boot.hidden,false);
  now=320; // One slow local paint, as on rotation or wake from sleep.
  t.mock.timers.tick(40); // Show short actions before the next 20 FPS update.
  await turn();
  assert.equal(boot.hidden,true);
  assert.equal(row.hidden,false);
  assert.equal(ui.capabilities.linkQuality,'normal');
  assert.ok(ui.capabilities.maxFPS>=20,'a slow local paint must not throttle subsequent frames to 3 FPS');
  assert.equal(screen.width,390);
  const late=callbacks.shift();
  refresh();
  await turn();
  const calls=ctx.calls.length;
  late();
  assert.equal(ctx.calls.length,calls);
  page.close();
  await page.done;
});
test('a pending web frame loses its image if the host withdraws pixels before drain',async t=>{
  const frame = solid(4,4,31);
  const app = await mount(t,()=>h('layer',{},h(Bitmap,{frame,w:4,h:2}),
    h('text',{y:3,h:1},'Keep playing')),{capacity:1});
  app.wire.resize(20,10);
  await app.settle();
  delete app.wire.pixels;
  assert.equal(app.ui.capabilities.graphicsMode,'text');
  assert.equal('cellPixels' in app.ui.capabilities,false);
  assert.equal(app.take().images.length,1); // accepted before withdrawal, now drains
  const pending = app.take();
  assert.equal(pending.images,undefined);
  assert.match(pending.ch.join(''),/Keep playing/);
  assert.equal((await app.redraw()).images,undefined);
});

test('web grants can arrive late, expire and return independently of the text palette',async t=>{
  const app = await mount(t,()=>h(Bitmap,{frame:solid(4,4,31),w:4,h:2}),{pixels:null});
  assert.equal(app.take().images,undefined);
  const check = async enabled=>{
    const view = app.ui.capabilities;
    assert.equal(view.graphicsMode,enabled?'web':'text');
    assert.equal('cellPixels' in view,enabled);
    assert.equal(!!(await app.redraw()).images?.length,enabled);
  };
  for (const width of [0,NaN,Infinity,-1,8]) {
    app.wire.pixels={width,height:16};
    await check(width===8);
  }
  for (const [field,value,enabled] of [
    ['graphicsDisabled',true,false],['graphicsDisabled',false,true],
    ['color',16,false],['color',256,true],['encoding','cp437',false],['encoding','utf8',true],
  ]) {
    app.wire.caps[field]=value;
    await check(enabled);
  }
});
