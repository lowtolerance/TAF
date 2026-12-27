import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {captureProject,openPreviewSession} from '@lowtolerance/taf/dev';

function project(t,source) {
  const directory = mkdtempSync(join(tmpdir(),'taf workers '));
  t.after(()=>rmSync(directory,{recursive:true,force:true,maxRetries:5}));
  const entry = 'app.mjs';
  writeFileSync(join(directory,entry),source);
  return {directory,entry};
}

test('only hosted capture and live preview filter the project environment and request heap limits',async t=>{
  const previous = process.env.TAF_STUDIO_PREVIEW_SENTINEL;
  t.after(()=>{
    if (previous===undefined) delete process.env.TAF_STUDIO_PREVIEW_SENTINEL;
    else process.env.TAF_STUDIO_PREVIEW_SENTINEL = previous;
  });
  process.env.TAF_STUDIO_PREVIEW_SENTINEL = 'synthetic';
  const options = project(t,`
    import {resourceLimits} from 'node:worker_threads';
    const filtered = Object.keys(process.env).every(name=>process.platform==='win32' && name==='SystemRoot');
    const local = process.env.TAF_STUDIO_PREVIEW_SENTINEL==='synthetic';
    export default async function app(ui) {
      const {maxOldGenerationSizeMb:old,maxYoungGenerationSizeMb:young} = resourceLimits;
      ui.screen.put(0,0,[filtered?'filtered':local?'local':'unexpected',process.execArgv.length,old,young].join(' '));
      ui.flush();
      await ui.key();
    }
  `);
  for (const [input,expected] of [[options,/^local 0 /],[{...options,hosted:true},/^filtered 0 256 32\b/]]) {
    assert.match((await captureProject(input)).text,expected);
    let first;
    const live = await openPreviewSession({...input,onFrame({frame}) { first = frame.ch.join(''); }});
    try { assert.match(first,expected); }
    finally { await live.close(); }
  }
  assert.equal(process.env.TAF_STUDIO_PREVIEW_SENTINEL,'synthetic');
});

test('hosted preview cancellation waits for worker cleanup and retires its input',async t=>{
  const options = project(t,`
    import {writeFileSync} from 'node:fs';
    export default async function app(ui) {
      ui.flush();
      try { await ui.key(); }
      finally { writeFileSync(new URL('./disposed',import.meta.url),'done'); }
    }
  `);
  const controller = new AbortController();
  const live = await openPreviewSession({...options,hosted:true,signal:controller.signal,onFrame(){}});
  controller.abort();
  assert.match((await live.finished).error,/cancel/i);
  assert.equal(readFileSync(join(options.directory,'disposed'),'utf8'),'done');
  assert.equal(getEventListeners(controller.signal,'abort').length,0);
  assert.equal(live.key({name:'enter'}),false);
  await live.close();
});

test('invalid hosted options fail before resolving project source',async()=>{
  for (const hosted of [null,1,'true',{}]) {
    const options = {hosted,entry:'missing.js'};
    await assert.rejects(captureProject(options),{code:'TAF_OPTIONS'});
    await assert.rejects(openPreviewSession({...options,onFrame(){}}),{code:'TAF_OPTIONS'});
  }
});
