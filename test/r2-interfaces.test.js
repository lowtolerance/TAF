import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {interfaceTier,presentationTier} from '@lowtolerance/taf';
import {assertAccessible,assertCleanCapture} from '@lowtolerance/taf/testing';
import {runCapture} from '../src/testing/capture.js';
import charts from '../examples/charts/app.js';
import office from '../examples/harbor-office/app.js';

// All ten Wave 2 adapters shared one selector. Exercise its common contract
// once, independently of the app-specific colors stored at these indices.
test('Wave 2 swatches track text depth and authorized terminal accents',()=>{
  assert.equal(interfaceTier(),0);
  for (const plain of [true,false]) for (const cells of [true,false])
    for (const graphicsDisabled of [true,false]) for (const encoding of ['utf8','cp437',undefined])
      for (const graphicsMode of ['kitty','sixel','web','text',undefined]) {
        const caps={plain,cells,graphicsDisabled,encoding,graphicsMode};
        const accents=encoding==='utf8' && !cells && !graphicsDisabled && ['kitty','sixel'].includes(graphicsMode);
        const expected=plain || encoding==='cp437' ? [0,0,0,0,0] : [0,0,0,1,accents?3:2];
        assert.deepEqual([undefined,0,16,256,'truecolor'].map(color=>interfaceTier({...caps,color})),expected);
      }
  const indexed={cells:true,color:256,encoding:'utf8',graphicsMode:'web'};
  assert.equal(presentationTier(indexed,'web'),'graphics');
  assert.equal(interfaceTier(indexed),1);
});

test('a text-only consumer can omit interface palettes and pair selection',async()=>{
  const {outputFiles}=await build({
    stdin:{resolveDir:fileURLToPath(new URL('../',import.meta.url)),
      contents:"export {presentationTier} from '@lowtolerance/taf/ui/progressive'"},
    bundle:true,write:false,treeShaking:true,format:'esm',platform:'browser',
  });
  assert.match(outputFiles[0].text,/function presentationTier/);
  assert.doesNotMatch(outputFiles[0].text,/function (interfaceTier|blockPair|createProgressiveTheme)/);
});

for (const [profile,color,officeInk,chartInk] of [
  ['ansi',16,11,11],['modern',256,222,221],['modern','truecolor',0x1ffcf79,0x1ffc761],
  ['web',256,222,221],['web','truecolor',0x1ffcf79,0x1ffc761],
]) test('Harbor Office and Charts retain their own palettes on '+profile+' '+color,async()=>{
  for (const app of [office,charts]) {
    const options={profile,cols:40,rows:14,reducedMotion:true};
    let wire,labels;
    const report=await runCapture(app,options,({frame,semantics,wireBase64,exited},step)=>{
      if (exited) return;
      assertAccessible({semantics});
      const inks=frame.fg.slice(0,40*8);
      assert.ok(inks.includes(app===office?officeInk:chartInk));
      if (color===16) {
        assert.ok(frame.fg.every(n=>n<=15) && frame.bg.every(n=>n<=7));
        assert.doesNotMatch(Buffer.from(wireBase64,'base64').toString('latin1'),/\x1b\[(?:\d+;)*(?:38|48);[25];/);
      }
      if (color===256) assert.ok(inks.every(n=>n<=255));
      const pixels=app===charts && profile==='web' && step!==2;
      assert.equal(!!frame.images?.length,pixels);
      if (pixels) assert.ok(new Set(frame.images[0].pixels).size>=4);
      if (!step) return {key:app===office?'f2':'space'};
      if (step===1) {
        labels=semantics;
        if (app===office) assert.match(labels.find(s=>s.focused).label,/Ports/);
        else assert.match(labels[0].label,/column/);
      } else assert.deepEqual(semantics,labels);
      if (step===3) return {key:'escape'};
      wire.caps.graphicsDisabled=step===1;
      return {resize:[40,14]};
    },{open(w){wire=w; w.caps.color=color; if (profile==='web') w.pixels={width:8,height:16};}});
    assertCleanCapture(report);
    assert.equal(report.exited,true);
  }
});

test('20×8 preserves the selected port and all chart mode labels',async()=>{
  for (const app of [office,charts]) {
    const keys=app===office?['f2','right','down','enter','escape']:['space','space','escape'];
    const report=await runCapture(app,{profile:'ansi',cols:20,rows:8},({frame,exited},step)=>{
      if (exited) return;
      const title=frame.ch.slice(0,20).join('');
      if (app===charts) assert.ok(title.includes(['line','column','bar'][step]));
      else if (step===4) assert.match(title,/North Pier/);
      return {key:keys[step]};
    });
    assertCleanCapture(report);
    assert.equal(report.exited,true);
  }
});
