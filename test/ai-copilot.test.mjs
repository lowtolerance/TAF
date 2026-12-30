import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import {analyzeProject,createCopilot,previewFix} from '@lowtolerance/taf/ai/copilot';
import {createInvocation} from '@lowtolerance/taf/host';
import {Screen} from '@lowtolerance/taf/term/screen';
import {runCopilot} from '../src/dev/copilot.js';

const typo="import { Buton } from '@lowtolerance/taf';";
const input={source:[typo,'const privateText = "private-body";','const x = 3;'].join('\r\n'),
  diagnostic:'TAF_COMPILE /private-drive/app.jsx',
  capture:{cols:40,rows:14,text:'private-frame',debug:{events:['private-event']}}};
const identity=()=>createInvocation({tenant:'lab',app:'copilot',user:'tester',generation:1});

test('offline Copilot preserves line endings and checks a proposed edit against the actual source',async()=>{
  const host=identity();
  try {
    const session=createCopilot({identity:host.identity,get provider(){assert.fail();}});
    const {findings,review}=session.inspect(input);
    assert.equal(session.available,false);
    assert.equal((await session.explain(review)).mode,'offline');
    assert.equal(previewFix(input.source,findings[0]),input.source.replace('Buton','Button'));
    assert.throws(()=>previewFix(input.source.replace('Buton','Box'),findings[0]),/Refresh/);
    assert.throws(()=>previewFix(input.source,{...findings[0],fix:{before:typo,after:'run()'}}),/Refresh/);
    assert.deepEqual(analyzeProject(input),findings);
  } finally {host.dispose();}
});

test('review excludes drafts, logs and capture payloads by default and sends only the approved snapshot once',async()=>{
  const host=identity(), calls=[];
  const session=createCopilot({identity:host.identity,enabled:true,provider:async function*(messages) {
    calls.push(JSON.parse(messages[1].content));
    yield '{"answer":"Check the import.","refs":["L1"]}';
  }});
  try {
    const draft={...input};
    const {review}=session.inspect(draft);
    assert.doesNotMatch(JSON.stringify(review),/Buton|private-|const x/);
    assert.equal(calls.length,0);
    await assert.rejects(session.explain(review),/VISION_CONFIRM/);
    const next=session.inspect(draft,{first:3,last:3});
    draft.source='private-replacement';
    await assert.rejects(session.explain(review,{confirm:true}),/STALE/);
    assert.equal((await session.explain(next.review,{confirm:true})).mode,'generated');
    assert.equal(calls.length,1);
    assert.deepEqual(calls[0],next.review);
    assert.match(calls[0].evidence[0].text,/const x = 3/);
    assert.doesNotMatch(JSON.stringify(calls),/private-|Buton/);
    await assert.rejects(session.explain(next.review,{confirm:true}),/STALE/);
  } finally {host.dispose();}
  assert.throws(()=>session.inspect(input),{name:'AbortError'});
});

test('invalid selections invalidate earlier requests, and model edits and unknown citations are refused',async()=>{
  const host=identity();
  let reply;
  const session=createCopilot({identity:host.identity,enabled:true,
    provider:async function*(){yield JSON.stringify(reply);}});
  try {
    for (const range of [null,{first:0,last:1},{first:1,last:10},{first:2,last:1},{first:1,last:4}]) {
      const old=session.inspect(input);
      assert.throws(()=>session.inspect(input,range),RangeError);
      await assert.rejects(session.explain(old.review,{confirm:true}),/STALE/);
    }
    assert.throws(()=>session.inspect({source:'a'.repeat(400)},{first:1,last:1}),RangeError);
    for (reply of [{answer:'Write.',refs:['L1'],edit:'patch'},{answer:'OK',refs:['L55']},
      {answer:'\x1b[2J',refs:['L1']}]) {
      const {review}=session.inspect(input);
      assert.equal((await session.explain(review,{confirm:true})).mode,'fallback');
    }
  } finally {host.dispose();}
});

test('CLI reads only the selected files, reports fixes and diagnostics and never evaluates project code',t=>{
  const root=mkdtempSync(join(tmpdir(),'taf-copilot-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const file=join(root,'app.mjs');
  writeFileSync(file,input.source+'\nthrow Error("EXECUTED")');
  writeFileSync(join(root,'report.json'),JSON.stringify(input.capture));
  const cli=fileURLToPath(new URL('../src/dev/cli.js',import.meta.url));
  const run=(...args)=>spawnSync(process.execPath,[cli,'copilot',...args],{cwd:root,encoding:'utf8',timeout:10000});
  const good=run('app.mjs','--capture','report.json','--diagnostic',input.diagnostic,'--ask','Button','--json');
  assert.equal(good.status,0,good.stderr);
  const data=JSON.parse(good.stdout);
  assert.equal(data.mode,'offline');
  assert.equal(data.findings[0].fix.before,typo);
  assert.match(good.stdout,/Compact layout/);
  assert.match(good.stdout,/TAF_COMPILE/);
  assert.doesNotMatch(good.stdout,/EXECUTED|private-/);
  assert.equal(readFileSync(file,'utf8'),input.source+'\nthrow Error("EXECUTED")');
  for(const args of [['--llama','bad'],['--lines','1-2'],['--capture','app.mjs'],['.'],['--interactive','--json']])
    assert.equal(run(...args).status,1);
  assert.deepEqual(readdirSync(root).sort(),['app.mjs','report.json']);
});

// Exercise the same keyboard loop as the CLI, keeping every frame visible.
async function drive(keys,provider) {
  const screens=[],signal=new AbortController();
  const ui={signal:signal.signal,screen:new Screen(40,14),
    get cols(){return this.screen.cols;},get rows(){return this.screen.rows;},
    flush(){screens.push(this.screen.ch.join(''));},
    async key(ms) {
      if (ms && keys[0]==='wait') {keys.shift();await wait(12);return;}
      const step=keys.shift();
      assert.ok(step,'missing input');
      if (step==='resize') this.screen=new Screen(80,25);
      if (typeof step!=='string') return step;
      return step.length===1?{name:'char',ch:step}:{name:step};
    }};
  await runCopilot(ui,{input,provider});
  return screens;
}

test('interactive approval requires the final page and a single unmodified Y, with cancellation on resize',async()=>{
  let calls=0;
  async function* provider(){calls++;yield '{"answer":"Review accepted","refs":["L1"]}';}
  const keys=['f3','y',{name:'paste',text:'y'},'resize','y','escape'];
  const before=await drive(keys,provider);
  assert.match(before[1],/REVIEW/);
  assert.match(before[1],/PgDn Next/);
  assert.equal(calls,0);
  const pages=Array(8).fill('pagedown');
  await drive(['f3',...pages,{name:'char',ch:'y',ctrl:true},{name:'char',ch:'y',repeat:true},'n','escape'],provider);
  assert.equal(calls,0);
  const after=await drive(['f3',...pages,'y','wait','escape'],provider);
  assert.equal(calls,1);
  assert.match(after.at(-1),/Review accepted/);
  assert.doesNotMatch(after.join(''),/private-/);
});

test('Esc aborts a slow optional provider and returns to deterministic help',async()=>{
  let signal;
  async function* provider(_,options){signal=options.signal;await new Promise(()=>{});}
  const screens=await drive(['f3',...Array(8).fill('pagedown'),'y','escape','escape'],provider);
  assert.ok(signal.aborted);
  assert.match(screens.at(-1),/Cancelled/);
  assert.match(screens.at(-1),/Button/);
});
