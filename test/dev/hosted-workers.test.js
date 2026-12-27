import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {createStudioPreviews} from '../../examples/studio/previews.js';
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

test('hosted worker stops after combined log overflow and never forwards the text',async t=>{
  const options=project(t,`
    export default async function app() {
      console.log('x'.repeat(140*1024));
      console.error('y'.repeat(140*1024));
      await new Promise(resolve=>setTimeout(resolve,4000));
    }
  `);
  for (const launch of [openPreviewSession,captureProject]) {
    const config=launch===captureProject ? {} : {onFrame(){}};
    await assert.rejects(launch({...options,...config,hosted:true}),{
      code:'TAF_CAPTURE',message:'Hosted preview output exceeded 256 KiB.',
    });
  }
});

test('a busy or abruptly exited preview releases its slot before the next capture',async t=>{
  const queue=createStudioPreviews({previewConcurrency:1});
  t.after(()=>queue.close());
  const signal=new AbortController().signal;
  const healthy=project(t,`
    export default async function app(ui) {
      ui.screen.put(0,0,'recovered');
      ui.flush();
      await ui.key();
    }
  `);
  for (const busy of [true,false]) {
    const options=project(t,`
      import {writeFileSync} from 'node:fs';
      export default async function app(ui) {
        ui.flush();
        await ui.key();
        if (!${busy}) process.exit(17);
        writeFileSync(new URL('./busy',import.meta.url),'started');
        const until=Date.now()+4000;
        while (Date.now()<until) {}
        writeFileSync(new URL('./late',import.meta.url),'late');
      }
    `);
    const grant=new AbortController();
    const live=await queue.run('a','live',grant.signal,()=>{},cancel=>
      openPreviewSession({...options,signal:cancel,hosted:true,onFrame(){}}));
    const next=queue.run('b','capture',signal,()=>{},cancel=>
      captureProject({...healthy,hosted:true,signal:cancel}));
    assert.equal(queue.stats().queued,1);
    assert.equal(live.key({name:'enter'}),true);
    if (busy) {
      const started=join(options.directory,'busy'), deadline=Date.now()+10000;
      while (!existsSync(started) && Date.now()<deadline) await delay(10);
      grant.abort();
      assert.ok(existsSync(started));
    }
    const result=await live.finished;
    assert.match(result.error,busy ? /cancel/i : /exited \(17\)/);
    assert.equal(live.key({name:'enter'}),false);
    assert.equal(existsSync(join(options.directory,'late')),false);
    assert.match((await next).text,/recovered/);
    assert.deepEqual(queue.stats(),{running:0,queued:0,closed:false});
  }
});
