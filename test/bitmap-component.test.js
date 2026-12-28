import {clientDiagnostics} from '@lowtolerance/taf/term/client';
import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as turn} from 'node:timers/promises';
import {inflateSync} from 'node:zlib';
import {Bitmap,Column,Layer,Surface,Text,createElement as h,createSurface,createView,draw,runView} from '@lowtolerance/taf';
import {renderPlain} from '@lowtolerance/taf/ui/semantics';
import {bitmapSurface} from '@lowtolerance/taf/term/bitmap';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {Screen,rgb} from '@lowtolerance/taf/term/screen';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {runApp} from '@lowtolerance/taf/runtime';

const red = 0xf800, blue = 31, white = 0xffff;
const caps = {kittyGraphics:true,sixel:true,cellWidth:8,cellHeight:16};
const solid = (width,height,value) => ({width,height,pixels:new Uint16Array(width*height).fill(value)});
const image = /\x1b_Ga=T/, removed = /\x1b_Ga=d/, block = /[▀▄█]/;

async function mount(t,render,{mode='kitty',transport={},session:settings={},...options}={}) {
  const wire = new MemoryTransport({cols:20,rows:10,...transport});
  const grant = mode && bitmapSurface(caps,mode);
  const session = new TerminalSession(wire,{...(grant && {bitmap:grant}),...settings});
  let ctx;
  const running = runApp(session,ui=>runView(ui,context=>{ ctx = context; return render(context); },options));
  running.catch(()=>{});
  t.after(()=>session.close());
  const settle = async()=>{ for (let i=0;i<6;i++) await turn(); };
  await settle();
  return {wire,session,running,settle,
    take:()=>wire.take().map(b=>Buffer.from(b).toString('utf8')).join(''),
    async redraw() { ctx.invalidate(); await settle(); },
    get ctx() { return ctx; }};
}

test('half blocks keep proportions, average a reduction, repeat an enlargement and honor pitch',()=>{
  const paint = (frame,cols,rows)=>{
    const screen = new Screen(cols,rows);
    draw(screen,h(Bitmap,{frame}));
    return screen;
  };
  const pair = {width:1,height:2,pitch:2,pixels:Uint16Array.of(red,white,blue)};
  let s = paint(pair,1,1);
  assert.deepEqual(s.get(0,0),{ch:'▀',fg:rgb(255,0,0),bg:rgb(0,0,255),at:0});
  s = paint(pair,4,2);
  assert.equal(s.ch.join(''),' ██  ██ ');
  assert.equal(s.get(1,0).fg,rgb(255,0,0));
  assert.equal(s.get(1,1).fg,rgb(0,0,255));
  s = paint({width:2,height:2,pixels:Uint16Array.of(white,0,0,white)},1,1);
  assert.equal(s.ch[0],'▀');
  assert.equal(s.fg[0],rgb(128,128,128));
  // A wide image leaves an odd half cell above and below it.
  s = paint(solid(4,1,white),4,1);
  assert.equal(s.ch.join(''),'▀▀▀▀');
  s = paint(solid(4,2,white),4,2);
  assert.equal(s.ch.join(''),'▄▄▄▄▀▀▀▀');
  assert.equal(s.bg[0],-1);
});

test('invalid images and children fail in place',()=>{
  const screen = new Screen(4,2);
  for (const frame of [undefined,{},solid(0,1,0),{...solid(1024,512,0),height:513},{...solid(2,2,0),pitch:1},
    {width:2,height:2,pixels:new Uint8Array(4)},{width:2,height:2,pixels:new Uint16Array(3)}])
    assert.throws(()=>draw(screen,h(Bitmap,{frame})),/bitmap|RGB565/);
  assert.throws(()=>draw(screen,h(Bitmap,{frame:solid(1,1,0)},'text')),/children/);
});

test('layout, focus, keys and descriptions belong to the ordinary Surface',async t=>{
  const screen = new Screen(12,4), view = createView();
  t.after(()=>view.dispose());
  let hits = 0;
  view.draw(screen,h(Column,{},
    h(Text,{},'Radar'),
    h(Bitmap,{id:'radar',h:2,frame:solid(4,4,white),focusable:true,describe:()=>'One contact north',
      onKey:e=>{ if (e.key.name==='enter') hits++; }}),
    h(Text,{},'Below')));
  assert.equal(view.focused,'radar');
  assert.equal(screen.ch.slice(12,24).join('').trim(),'████');
  assert.equal(screen.ch.slice(36,41).join(''),'Below');
  assert.match(renderPlain(view.describe()),/One contact north/);
  await view.dispatch({name:'enter'});
  assert.equal(hits,1);
});

test('a granted full screen gets exact pixels in one packet, with no half blocks',async t=>{
  const frame = {width:1,height:2,pitch:2,pixels:Uint16Array.of(red,0,blue)};
  const app = await mount(t,()=>h(Bitmap,{frame}),{session:{diagnostics:true}});
  const out = app.take();
  assert.match(out,/^\x1b\[0m\x1b\[\?25l\x1b\[2J\x1b7\x1b\[[0-9;]+H\x1b_Ga=T/);
  assert.doesNotMatch(out,block);
  assert.deepEqual([...inflateSync(Buffer.from(out.split('m=0;')[1].split('\x1b')[0],'base64'))],[255,0,0,0,0,255]);
  assert.match(app.session.screen.ch.join(''),block,'the text fallback stays current');
  await app.redraw();
  assert.equal(app.take(),'','an unchanged image costs no bytes');
  const stats = clientDiagnostics(app.session).counters;
  assert.equal(stats.bitmapFrames,1);
  assert.equal(stats.bitmapReuses,1);
  frame.pixels[2] = white;
  await app.redraw();
  const next = app.take();
  assert.match(next,image);
  assert.doesNotMatch(next,/\x1b\[2J/);
  app.session.close();
  assert.match(app.take(),/\x1b_Ga=d.*\x1b\[\?25h/s);
});

test('Sixel uses the same path',async t=>{
  const app = await mount(t,()=>h(Bitmap,{frame:solid(8,6,red)}),{mode:'sixel'});
  assert.match(app.take(),/\x1bP0;0;0q/);
});

test('text, plain, classic, 16-color and cell callers never receive image bytes',async t=>{
  for (const settings of [{mode:null},{mode:'text'},{session:{plain:true}},
    {transport:{caps:makeCaps('ansi')}},{transport:{caps:makeCaps('modern',{color:16})}}]) {
    const app = await mount(t,()=>h(Bitmap,{frame:solid(4,4,red),describe:()=>'Red square'}),settings);
    const out = app.take();
    assert.ok(out.length);
    assert.doesNotMatch(out,/\x1b(?:_G|P)/);
    if (settings.session) assert.match(out,/Red square/);
  }
  const cells = await mount(t,()=>h(Bitmap,{frame:solid(4,4,red)}),{transport:{cells:true}});
  assert.match(cells.wire.take()[0].ch.join(''),block);
  assert.throws(()=>new TerminalSession(new MemoryTransport(),{bitmap:{mode:'kitty'}}),/bitmap surface/);
});

test('anything visible over or beside the image, or any effect on it, selects text',async t=>{
  const frame = solid(4,4,red), picture = h(Bitmap,{frame});
  const dot = createSurface(1,1);
  dot.set(0,0,'x');
  for (const tree of [
    h(Layer,{},picture,h(Text,{x:1,y:1,h:1,w:5},'Score')),
    h(Layer,{},h(Text,{zIndex:1,h:1,w:5},'Score'),picture),
    h(Layer,{},picture,h(Surface,{frame:dot})),
    h(Column,{},h(Text,{},'Score'),h(Bitmap,{frame,grow:1})),
    h(Layer,{opacity:0.75},picture),
    h(Layer,{blend:'screen'},picture),
    h(Bitmap,{frame,opacity:0.75}),
    h(Bitmap,{frame,w:19}),
    h(Bitmap,{frame,x:1}),
  ]) {
    const app = await mount(t,()=>tree);
    const out = app.take();
    assert.doesNotMatch(out,/\x1b_G/);
    assert.match(out,/(?:[▀▄█]|48;2;\d+;\d+;\d+m?)/);
    app.session.close();
  }
  // Covered or hidden content does not matter.
  for (const tree of [h(Layer,{},h(Text,{},'Loading'),picture),h(Column,{},h(Bitmap,{frame,grow:1}),h(Text,{hidden:true},'Score'))]) {
    const app = await mount(t,()=>tree);
    assert.match(app.take(),image);
    app.session.close();
  }
});

test('an overlay and a nested dialog return to text, then the image comes back',async t=>{
  const frame = solid(4,4,red);
  let menu = false;
  const app = await mount(t,()=>h(Layer,{},h(Bitmap,{frame}),menu && h(Text,{h:1,w:4},'Menu')),{
    transport:{cols:40,rows:14},
    onKey:async(e,ctx)=>{ if (e.key.name==='enter') await ctx.confirm('Leave?'); },
  });
  assert.match(app.take(),image);
  menu = true;
  await app.redraw();
  let out = app.take();
  assert.ok(out.search(removed)<out.indexOf('Menu'),'the image goes before the text');
  assert.match(out,removed);
  menu = false;
  await app.redraw();
  assert.match(app.take(),image);
  app.wire.send('\r');
  await app.settle();
  out = app.take();
  assert.match(out,removed);
  assert.match(out,/Leave\?/);
  app.wire.send('\r');
  await app.settle();
  assert.match(app.take(),image);
});

test('a slow writer drops intermediate images and sends the latest after drain without a text flash',async t=>{
  let frame = solid(4,4,red);
  const app = await mount(t,()=>h(Bitmap,{frame}));
  app.take();
  const write = app.wire.write;
  let full = true;
  app.wire.write = function(bytes) { write.call(this,bytes); return !full; };
  frame = solid(4,4,blue);
  await app.redraw();
  assert.match(app.take(),image);
  for (const color of [1,2,3]) {
    frame = solid(4,4,color);
    await app.redraw();
  }
  assert.equal(app.take(),'');
  full = false;
  app.wire.emit('drain');
  await app.settle();
  let out = app.take();
  assert.equal(out.match(/\x1b_Ga=T/g).length,1);
  assert.doesNotMatch(out,block);
  const rgbData = inflateSync(Buffer.from(out.split('m=0;')[1].split('\x1b')[0],'base64'));
  assert.equal(rgbData[2],Math.floor(3*255/31));

  // A new size first removes the old image. That alone can fill the writer.
  full = true;
  frame = solid(8,4,red);
  await app.redraw();
  assert.match(app.take(),removed);
  full = false;
  app.wire.emit('drain');
  await app.settle();
  out = app.take();
  assert.match(out,image);
  assert.doesNotMatch(out,block);
});

test('an oversized image falls back to text without partial controls and is not encoded again',async t=>{
  const frame = {width:1024,height:512,pixels:new Uint16Array(1024*512)};
  let seed = 42, calls = 0;
  for (let i=0;i<frame.pixels.length;i++) frame.pixels[i] = (seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>16;
  const surface = bitmapSurface(caps,'kitty');
  const counted = {...surface,present:(...args)=>{ calls++; return surface.present(...args); }};
  const app = await mount(t,()=>h(Bitmap,{frame}),{session:{bitmap:counted}});
  const out = app.take();
  assert.doesNotMatch(out,/\x1b_G/);
  assert.match(out,block);
  await app.redraw();
  assert.equal(calls,1);
  assert.equal(app.take(),'');
  frame.pixels.fill(red);
  await app.redraw();
  assert.equal(calls,2);
  assert.match(app.take(),image);
});

test('resize, transfer and pointer reports survive exclusive presentation',async t=>{
  const events = [];
  const app = await mount(t,()=>h(Bitmap,{id:'map',frame:solid(4,4,red),onPointer:e=>{ events.push([e.col,e.row]); }}),
    {pointer:true,session:{mouse:'sgr'}});
  assert.match(app.take(),image);
  app.wire.send('\x1b[<0;6;4M\x1b[<0;6;4m');
  await app.settle();
  assert.deepEqual(events,[[5,3]]);
  app.take();
  app.wire.resize(30,12);
  await app.settle();
  const out = app.take();
  assert.match(out,removed);
  assert.match(out,image);
  assert.doesNotMatch(out,block);
});

test('negotiated Bitmap retires and restores identical pixels on live grant changes',async t=>{
  const frame = solid(8,8,red);
  const app = await mount(t,()=>h(Bitmap,{frame}),{
    transport:{caps:{...makeCaps('modern'),kittyGraphics:true}},
    session:{bitmap:live=>bitmapSurface(live,'auto')},
  });
  assert.match(app.take(),image);
  app.wire.caps = {...app.wire.caps,kittyGraphics:false};
  await app.redraw();
  const text = app.take();
  assert.match(text,removed);
  assert.match(text,/48;2;255;0;0/); // solid red uses the cell background
  app.wire.caps = {...app.wire.caps,kittyGraphics:true};
  await app.redraw();
  assert.match(app.take(),image);
});

test('a small per-caller link budget keeps Bitmap in text',async t=>{
  const app = await mount(t,()=>h(Bitmap,{frame:solid(8,8,red)}),{session:{diagnostics:true,linkBytesPerSecond:128}});
  assert.equal(clientDiagnostics(app.session).counters.bitmapFallbacks,1);
  const text = app.take();
  assert.doesNotMatch(text,image);
  assert.match(text,/48;2;255;0;0/);
});
