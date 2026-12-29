// This consumer is compiled and executed outside the repository from npm pack.
import assert from 'node:assert/strict';
import {
  Bitmap, Layer, Surface, Text, runView, createElement as h, createSurface, drawing, draw, linearGradient,
  prepareFrame, subcells, type BlendMode, type LayerProps, type OffscreenSurface,
} from '@lowtolerance/taf';
import {Screen, rgb} from '@lowtolerance/taf/term/screen';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {adaptiveDisplay, bitmapSurface, graphicsMode, rasterFrame, type BitmapFrame} from '@lowtolerance/taf/term/bitmap';
import {clientDiagnostics} from '@lowtolerance/taf/term/client';
import {TerminalSession} from '@lowtolerance/taf/session';
import {runApp} from '@lowtolerance/taf/runtime';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {apiSpec} from '@lowtolerance/taf/dev';

const chart = subcells(28,4,0);
const ink = linearGradient(0,0,27,7,rgb(255,180,32),rgb(52,220,200));
chart.line(0,0,27,7,ink);
const marks:OffscreenSurface = createSurface(28,4);
drawing(marks,{glyph:'+'}).plot(14,2,15);
const blend:BlendMode = 'screen';
const group:LayerProps = {x:1,y:1,w:28,h:4,opacity:0.9,blend};
const scene = h(Layer,group,
  h(Text,{zIndex:3,y:2,w:5},'Chart'),
  h(Surface,{frame:chart.frame}),
  h(Surface,{frame:prepareFrame(marks),mask:new Uint8Array(112).fill(255),zIndex:1}));
const screen = new Screen(30,6);
draw(screen,scene);
assert.match(screen.ch.join(''),/Chart.+\+/);
assert.equal(screen.get(15,3).ch,'+');
const ansi = makeCaps('ansi');
assert.doesNotMatch(screen.render(ansi),/(38|48);[25];/);
assert.equal(screen.render(ansi),'');
const frame:BitmapFrame = {width:1,height:1,pixels:Uint16Array.of(65535)};
assert.equal(graphicsMode({...ansi,sixel:true,cellWidth:8,cellHeight:16},'auto'),'text');
assert.equal(bitmapSurface({kittyGraphics:true}).draw(frame,80,25),'');
assert.match(bitmapSurface({kittyGraphics:true},'kitty').draw(frame,80,25),/\x1b_G/);
// Balanced UTF-8 emits a white background and spaces for a solid white row.
for (const [granted,expected] of [[false,/48;2;255;255;255m {20}/],[true,/\x1b_Ga=T/]] as const) {
  const wire = new MemoryTransport({cols:20,rows:10});
  const session = new TerminalSession(wire,granted ? {bitmap:bitmapSurface({kittyGraphics:true},'auto')} : {});
  await runApp(session,ui=>runView(ui,ctx=>{ ctx.exit(); return h(Bitmap,{frame,describe:()=>'White square'}); }));
  assert.match(wire.take().map(bytes=>Buffer.from(bytes as Uint8Array).toString()).join(''),expected);
  session.close();
}
const caps = {...makeCaps('modern'),kittyGraphics:true};
const host = new TerminalSession(new MemoryTransport({caps}));
const preview = adaptiveDisplay(host,{request:'auto'});
const image = rasterFrame({width:8,height:8,sample:(x,y)=>rgb(x*32,y*32,0)});
host.flush();
assert.equal(preview.presentRegion(image,{x:4,y:1,w:8,h:4}),'kitty');
assert.equal(clientDiagnostics(host).effective.activeGraphics,'kitty');
host.flush();
assert.equal(clientDiagnostics(host).effective.activeGraphics,'text');
host.close();
assert.equal(apiSpec({component:'Layer'}).components[0]!.intrinsic,'layer');
assert.equal(apiSpec({example:'Light Table'}).examples[0]!.path,'examples/light-table/app.jsx');
assert.equal(apiSpec({module:'@lowtolerance/taf/term/bitmap',symbol:'bitmapSurface'}).modules.length,1);
console.log('Installed W10 verified layers, brushes, indexed fallback, explicit bitmaps and API discovery.');
