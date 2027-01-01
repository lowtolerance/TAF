import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {presentationTier} from '@lowtolerance/taf';
import {buildRuntimePackage} from '@lowtolerance/taf/dev';
import {hex} from '@lowtolerance/taf/term/screen';
import {assertAccessible,assertCleanCapture,captureApp} from '@lowtolerance/taf/testing';
import {runCapture} from '../src/testing/capture.js';
import {hostedStudio,projectStudio} from '../examples/studio/app.js';

const typo="import { createSurfac } from '@lowtolerance/taf';";
const valid="import { presentationTiers } from '@lowtolerance/taf';";
function fixture(extra={}) {
  return hostedStudio({name:'Dock',mode:'Hosted',files:['app.jsx'],
    read:()=>({text:valid+'\n'+typo,revision:1}),submit:assert.fail,...extra});
}

test('R3 Studio F4 keeps the selected file and follows the live host palette on all four tiers',async()=>{
  let wire;
  const rgb=[hex('e6edf8'),hex('1a2942'),hex('ffc275'),hex('61e5cb')];
  const palette={graphics:rgb,ansi16:[15,4,11,14],indexed256:[255,235,222,80],truecolor:rgb};
  const seen=[];
  const result=await runCapture(fixture(),{profile:'web',cols:40,rows:14,reducedMotion:true},
    ({frame,semantics,exited,capabilities:caps},step)=>{
      if (exited) return;
      assertAccessible({semantics});
      const focus=semantics.find(s=>s.focused)?.label;
      if (step===0 || step===5) {
        assert.equal(focus,'Project files');
        return {key:step===0?'f4':'q'};
      }
      assert.equal(focus,'Copilot suggestions');
      const text=frame.ch.join('');
      assert.match(text,/TAF COPILOT +\/ +Offline/);
      assert.match(text,/> Line 2 .*createSurface/);
      assert.doesNotMatch(text,/Line 1|presentationTier/);
      const tier=presentationTier(caps,caps.graphicsMode);
      seen.push(tier);
      assert.deepEqual([frame.fg[2],frame.bg[2],frame.fg[text.indexOf('Review only')],
        frame.fg[text.indexOf('> Line')]],palette[tier]);
      if (step===4) return {key:'escape'};
      delete wire.pixels;
      wire.caps.color=[null,16,256,'truecolor'][step];
      return {resize:step===3?[80,25]:[40,14]};
    },{open(w){wire=w;wire.pixels={width:8,height:16};}});
  assertCleanCapture(result);
  assert.deepEqual(seen,Object.keys(palette));
  assert.equal(result.exited,true);
});

test('R3 Studio plain F4 waits for review and keeps the editor usable after failed SDK lookup',async()=>{
  let checks=0;
  const app=fixture({sdk(){checks++; throw Error('private path');}});
  const capture=async keys=>captureApp(app,{profile:'ansi',plain:true,cols:40,rows:14,
    reducedMotion:true,steps:keys.map(key=>({key}))});
  const file=await capture(['enter']);
  assert.match(file.text,/F4 Copilot/);
  assert.equal(checks,0);
  const panel=await capture(['enter','f4']);
  assertCleanCapture(panel);
  assertAccessible(panel);
  assert.match(panel.text,/Offline analysis unavailable/);
  assert.doesNotMatch(panel.text,/private path/);
  assert.ok(!Buffer.from(panel.wireBase64,'base64').includes(27));
  const back=await capture(['enter','f4','escape']);
  assert.equal(checks,2);
  assert.equal(back.semantics.find(s=>s.focused).role,'editor');
  assert.deepEqual(back.semantics,file.semantics);
  const missing=await captureApp(fixture({sdk:()=>undefined}),{profile:'ansi',steps:[{key:'f4'}]});
  assert.match(missing.text,/Offline analysis unavailable/);
  assert.doesNotMatch(missing.text,/createSurface/);
});

test('R3 Studio F4 checks the local installation anew before suggesting an edit',async t=>{
  const directory=mkdtempSync(join(tmpdir(),'taf-studio-review-'));
  t.after(()=>rmSync(directory,{recursive:true,force:true,maxRetries:3}));
  mkdirSync(join(directory,'src'));
  const file=join(directory,'src','app.jsx');
  const text=typo+"\nimport { Buton } from '@lowtolerance/taf';\nthrow Error('Do not evaluate');";
  writeFileSync(file,text);
  const app=projectStudio({directory});
  async function review() {
    const capture=await captureApp(app,{profile:'ansi',cols:80,rows:25,steps:[{key:'f4'}]});
    assertCleanCapture(capture);
    assertAccessible(capture);
    assert.match(capture.text,/Review only/);
    return capture.text;
  }
  assert.match(await review(),/Unverified TAF runtime/);
  const runtime=join(directory,'node_modules','@lowtolerance','taf');
  mkdirSync(join(directory,'node_modules','@lowtolerance'),{recursive:true});
  buildRuntimePackage({directory:runtime,profile:'ui'});
  const verified=await review();
  // The slim UI profile remaps the root import to the UI entry point.
  assert.match(verified,/\+ import \{ Button \}/);
  assert.doesNotMatch(verified,/\+ import \{ createSurface \}/);
  rmSync(runtime,{recursive:true,force:true});
  assert.match(await review(),/Unverified TAF runtime/);
  assert.equal(readFileSync(file,'utf8'),text);
});
