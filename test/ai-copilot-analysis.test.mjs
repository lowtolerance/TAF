import test from 'node:test';
import assert from 'node:assert/strict';
import {captureApp} from '@lowtolerance/taf/testing';
import {analyzeProject} from '../src/dev/copilot-analysis.js';

test('Copilot proposes a complete one-line import edit with original whitespace, alias and CRLF positions',()=>{
  const before='  import { Button, useStaet as useValue } from "@lowtolerance/taf/ui";  ';
  const source=['// test only',"import {other} from './private.mjs';",before,'throw Error("no execution")'].join('\r\n');
  const [item]=analyzeProject({source});
  assert.equal(item.line,3);
  assert.deepEqual(item.fix,{before,after:before.replace('useStaet','useState')});
  assert.match(item.detail,/@lowtolerance\/taf\/ui/);
  assert.deepEqual(analyzeProject({source:source.replace(before,item.fix.after)}),[]);
  for (const typo of ['Buton','Buttonn','Bttton','Butotn']) {
    const line="import { "+typo+" } from '@lowtolerance/taf';";
    assert.deepEqual(analyzeProject({source:line})[0].fix,{before:line,after:line.replace(typo,'Button')});
  }
  const line="import { type ButtonPropss as Props } from '@lowtolerance/taf';";
  assert.equal(analyzeProject({source:line})[0].fix.after,line.replace('Propss','Props'));
});

test('Copilot avoids guessing on ambiguous exports, executable lines, foreign packages and collisions',()=>{
  const bad="import { Buton } from '@lowtolerance/taf';";
  for (const source of [bad.replace('taf','taf-other'),bad.replace('Buton','OffCatalog'),
    bad+' sideEffect()',bad+' // private','/*\n'+bad+'\n*/','const example = `\n'+bad+'\n`;',
    "import { eecodeCP437 } from '@lowtolerance/taf/term/cp437';",
    "import { constructor } from '@lowtolerance/taf';",
    "import { useState } from '@lowtolerance/taf/ui';"
  ]) assert.deepEqual(analyzeProject({source}),[]);
  assert.equal(analyzeProject({source:bad.replace('Buton','Buton, Button')})[0].fix,undefined);
  const [moved]=analyzeProject({source:bad.replace('Buton','recordApp')});
  assert.equal(moved.line,1);
  assert.match(moved.detail,/@lowtolerance\/taf\/testing/);
  assert.equal(moved.fix,undefined);
  assert.equal(analyzeProject({source:(bad+'\n').repeat(100)}).length,8);
});

test('Copilot answers component, type and function questions from installed exports',()=>{
  const answer=question=>analyzeProject({question})[0].detail;
  assert.match(answer('How do I use Button from @lowtolerance/taf/ui?'),/@lowtolerance\/taf\/ui.*onActivate.*--component Button/);
  assert.match(answer('What props does List need?'),/items \(required\)/);
  assert.match(answer('How do I use recordApp for a button?'),/@lowtolerance\/taf\/testing.*--symbol recordApp/);
  assert.match(answer('ViewHost'),/import type/);
  assert.match(answer('createVision'),/@lowtolerance\/taf\/ai\/vision/);
  assert.deepEqual(analyzeProject({question:'What is UnknownPrivateFunction?',diagnostic:'TAF_UNKNOWN'}),[]);
  assert.deepEqual(analyzeProject(),[]);
});

test('Copilot reads SDK repair codes, replay steps and bounded debug counters without inspecting user data',()=>{
  const never=()=>assert.fail('private value read');
  const capture={error:{code:'TAF_REPLAY',step:0,get diff(){return never();},
    debug:{get events(){return never();},get components(){return never();},dropped:3,
      frame:{misses:2},transport:{overflows:4,deferredFlushes:7}}},
    get text(){return never();},get wireBase64(){return never();},get semantics(){return never();},
    get result(){return never();},get inspector(){return never();}};
  const hints=analyzeProject({capture,diagnostic:'TAF_COMPILE TAF_COMPILE /private/sensitive.ts:10 \x1b[2J'});
  const titles=hints.map(h=>h.title);
  assert.deepEqual(titles,['TAF_REPLAY at step 0','TAF_COMPILE','Input queue overflow','Frame budget exceeded',
    'Deferred output','Debug history truncated']);
  assert.match(hints[0].detail,/--debug/);
  assert.match(hints[2].detail,/4 overflows/);
  assert.doesNotMatch(JSON.stringify(hints),/private|sensitive|2J/);
});

test('Copilot checks post-disconnect cleanup separately from normal pending reads and write pressure',()=>{
  const report={diagnostics:{overflows:0,blockedWrites:1},debug:{closed:false,frame:{overBudget:false}},
    lifecycle:{settled:true,newTimers:0,reading:false,transferring:false}};
  assert.deepEqual(analyzeProject({capture:report}),[]);
  report.diagnostics.overflows=2;
  report.lifecycle.newTimers=1;
  const hints=analyzeProject({capture:{capture:report}});
  assert.ok(hints.some(h=>/queue overflow/.test(h.title)));
  assert.ok(hints.some(h=>/assertCleanCapture/.test(h.detail)));
  assert.deepEqual(analyzeProject({capture:{diagnostics:{overflows:'private'},debug:{frame:{misses:-1}}}}),[]);
});

test('Copilot relates a narrow TAF capture to a static width, without echoing the app screen',async()=>{
  const app=ui=>{ui.screen.put(0,0,'PRIVATE MESSAGE');ui.flush();};
  const capture=await captureApp(app,{profile:'ansi',cols:40,rows:14,debug:true});
  const source="import { Panel } from '@lowtolerance/taf'\n  return <Panel w={80} />";
  const hints=analyzeProject({source,capture:{schema:1,ok:true,capture}});
  const layout=hints.find(h=>h.title==='Compact layout');
  assert.equal(layout.line,2);
  assert.match(layout.detail,/40x14.*80x25/);
  assert.equal(layout.fix,undefined);
  assert.doesNotMatch(JSON.stringify(hints),/PRIVATE MESSAGE/);
  assert.deepEqual(analyzeProject({source,capture:{cols:80,rows:25}}),[]);
  assert.equal(analyzeProject({source:source.replace('80','40'),capture})[0].line,undefined);
});
