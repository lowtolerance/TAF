import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import * as legacy from '@lowtolerance/taf';
import * as core from '@lowtolerance/taf/core';
import * as ui from '@lowtolerance/taf/ui';
import {Bitmap} from '@lowtolerance/taf/graphics';
import {runView as simulationView} from '@lowtolerance/taf/ui/view';
import {TerminalSession} from '@lowtolerance/taf/session';
import {assertCleanCapture} from '@lowtolerance/taf/testing';
import {runCapture} from '../src/testing/capture.js';

// Inspect all resolved modules, including unused imports that a minifier
// would hide. A plain Node consumer follows these edges on its own.
test('slim UI, core and web resolve without rasterizers, image encoders or simulation',async()=>{
  for(const entry of ['core','ui','web']) {
    const {metafile}=await build({entryPoints:['@lowtolerance/taf/'+entry],write:false,
      bundle:true,platform:'node',format:'esm',metafile:true});
    const graph=Object.keys(metafile.inputs).map(path=>path.replaceAll('\\','/'));
    assert.ok(graph.some(path=>path.endsWith('src/session/index.js')),entry);
    for(const path of graph)
      assert.doesNotMatch(path,/src\/(?:game\/|physics\/|voxel\/|ui\/bitmap\.js|term\/(?:bitmap|raster-cells|indexed|palette-fit)\.js)/,entry+' includes '+path);
  }
});

test('a slim view rejects simulation without taking ownership from the game entry',async()=>{
  assert.equal(legacy.runView,simulationView);
  assert.equal(legacy.createView,ui.createView);
  assert.equal(core.TerminalSession,TerminalSession);
  const wire=new core.MemoryTransport({caps:core.makeCaps('ansi')});
  const session=new core.TerminalSession(wire);
  try {
    await core.runApp(session,async host=>{
      await assert.rejects(ui.runView(host,()=>null,{simulation:{}}),/fixed-step simulation/);
      assert.equal(wire.listenerCount('data'),1);
      const result=simulationView(host,ctx=>ui.createElement(ui.Text,{},'Tick '+ctx.simulation.tick),{
        simulation:{tickRate:10,update(){}},
        onKey({key},ctx){ctx.exit(key.name);},
      });
      wire.send(wire.caps.encode('\r'));
      assert.equal(await result,'enter');
      assert.equal(wire.listenerCount('data'),1);
    });
  } finally { session.close(); }
  assert.equal(wire.listenerCount('data'),0);
});

test('opt-in Bitmap on a slim UI matches legacy cells, pixels and wire bytes through revocation',async()=>{
  const frame={width:3,height:2,pixels:Uint16Array.of(0xf800,0x07e0,0x001f,0xffff,0x8410,0)};
  async function trace(runView,profile,color) {
    const points=[];
    let wire;
    const result=await runCapture(host=>runView(host,()=>ui.createElement(ui.Layer,{},
      ui.createElement(Bitmap,{w:12,h:4,frame,describe:()=>'Swatches'}),
      ui.createElement(ui.Text,{x:4,y:1,w:3,h:1},'RGB'))),
    {cols:40,rows:14,profile,inspect:true},(point,i)=>{
      points.push(point);
      if(profile==='web' && i<2) {
        wire.caps.graphicsDisabled=!i;
        return {resize:[40,14]};
      }
    },{open(w){
      wire=w;
      if(color) w.caps.color=color;
      if(profile==='web') w.pixels={width:8,height:16};
    }});
    assertCleanCapture(result);
    return points;
  }
  assert.equal(Bitmap,legacy.Bitmap);
  for(const [profile,color] of [['ansi'],['modern',256],['modern'],['web']]) {
    const actual=await trace(ui.runView,profile,color);
    assert.deepEqual(actual,await trace(legacy.runView,profile,color));
    assert.deepEqual(actual.map(p=>!!p.frame.images?.length),profile==='web'?[true,false,true]:[false]);
  }
});
