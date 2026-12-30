// Exercise the installed package through the actual watcher and loopback
// protocol. Only the SDK and files in the disposable scaffold are used.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

export async function withHotTabs(previewProject,directory,run,timeout=120000) {
  const app = join(directory,'src/app.tsx'), cues = join(directory,'src/cues.ts');
  const source = readFileSync(app,'utf8'), original = readFileSync(cues,'utf8');
  await assert.rejects(previewProject({directory,hot:true,watch:false}),/watched/);
  const server = await previewProject({directory,hot:true,inspect:true,reader:true,size:'40x14'});
  const signal = AbortSignal.timeout(timeout);
  const streams = new Set();
  async function connect() {
    const stream = await fetch(server.url+'/events?app=0&cols=40&rows=14',{signal});
    assert.equal(stream.status,200);
    const reader = stream.body.pipeThrough(new TextDecoderStream()).getReader();
    streams.add(reader);
    let buffer = '', id, generation = 0, frame;
    async function until(match) {
      for (;;) {
        while (!buffer.includes('\n\n')) {
          const {value,done} = await reader.read();
          assert.equal(done,false);
          buffer += value;
        }
        const pos = buffer.indexOf('\n\n'), part = buffer.slice(0,pos);
        buffer = buffer.slice(pos+2);
        if (!part.startsWith('data: ')) continue;
        const event = JSON.parse(part.slice(6));
        assert.ok(['ready','frame','reload'].includes(event.type),event.message ?? event.type);
        if (event.type==='ready') {
          if (id) assert.equal(event.id,id);
          id = event.id;
          assert.equal(event.generation,++generation);
        }
        if (event.type==='frame') frame = event;
        if (match(event)) return event;
        assert.notEqual(event.state,'failed',JSON.stringify(event));
      }
    }
    const state = name=>until(e=>e.type==='reload' && e.state===name);
    const text = value=>until(e=>e.type==='frame' && e.ch.join('').includes(value));
    async function input(data,epoch=generation) {
      const result = await fetch(server.url+'/input',{method:'POST',signal,
        headers:{'content-type':'application/json'},body:JSON.stringify({id,generation:epoch,...data})});
      assert.equal(result.status,epoch===generation ? 204 : 409);
    }
    return {state,text,input,key:(name,epoch)=>input({type:'keys',keys:[{name}]},epoch),
      get generation(){return generation;},get frame(){return frame;},
      async close(){ await reader.cancel(); streams.delete(reader); }};
  }

  try {
    const config = await (await fetch(server.url+'/config',{signal})).json();
    assert.equal(config.hot,true);
    const a = await connect(), b = await connect();
    const both = name=>Promise.all([a.state(name),b.state(name)]);
    await both('reset');
    await a.key('enter');
    await a.text('Verse');
    await a.key('tab');
    assert.match((await a.text('Verse')).inspector.summary,/Focus 2 of 2/);
    await b.input({type:'resize',cols:80,rows:25});
    assert.equal((await b.text('Intro')).cols,80);
    await run({app,cues,source,original,connect,both,a,b});
  } finally {
    await Promise.allSettled([...streams].map(reader=>reader.cancel()));
    await server.close();
    writeFileSync(app,source);
    writeFileSync(cues,original);
  }
}

export function exerciseHot(previewProject,directory) {
  return withHotTabs(previewProject,directory,async ({app,cues,source,original,connect,both,a,b})=>{
    const changed = original.replace('Intro','Overture').replace('Verse','Bridge');
    const start = performance.now();
    writeFileSync(cues,changed);
    const [update] = await both('preserved');
    const elapsed = Math.round(performance.now()-start);
    assert.match(a.frame.ch.join(''),/2 \/ 4  Bridge/);
    assert.match(a.frame.inspector.summary,/Focus 2 of 2/);
    assert.match(b.frame.ch.join(''),/1 \/ 4  Overture/);
    assert.match(b.frame.inspector.summary,/Focus 1 of 2/);
    assert.equal(b.frame.cols,80);
    await a.key('enter',1); // stale Quit must not reach generation 2
    const running = a.generation;
    writeFileSync(cues,'export const cues: readonly string[] = [5]\n');
    const [failed] = await both('failed');
    assert.ok(failed.diagnostics.some(d=>d.code==='TS2322' && d.file==='src/cues.ts'));
    assert.equal(a.generation,running);
    await b.key('enter');
    await b.text('Bridge');
    const other = await connect();
    await other.state('failed');
    assert.match(other.frame.ch.join(''),/1 \/ 4  Overture/);
    await other.close();

    // A valid compilation can still fail on import. The last app remains usable.
    writeFileSync(app,source+'\nthrow Error("Broken preview")\n');
    writeFileSync(cues,changed);
    assert.match((await both('failed'))[0].message,/Broken preview/);
    assert.equal(a.generation,running);
    const fallback = await connect();
    assert.match((await fallback.state('failed')).message,/Broken preview/);
    assert.match(fallback.frame.ch.join(''),/1 \/ 4  Overture/);
    await fallback.close();
    await a.key('tab');
    await a.text('Bridge');
    // Delay preparation in this disposable fixture so input arrives while a
    // replacement is in flight. Its checkpoint must be discarded and retried.
    writeFileSync(app,source+`
      declare function setTimeout(callback:()=>void, ms:number):unknown
      await new Promise<void>(resolve=>setTimeout(resolve,300))
    `);
    await a.state('staging');
    await a.key('enter');
    await a.state('deferred');
    await a.text('Chorus');
    await both('preserved');
    assert.match(a.frame.ch.join(''),/3 \/ 4  Chorus/);
    assert.match(b.frame.ch.join(''),/2 \/ 4  Bridge/);
    // An incompatible hook edit fails only for the sessions trying to
    // restore. A new tab must be able to start cleanly on that same edit.
    writeFileSync(app,source.replace('= useState(0)','= useState(0)\n  useState(true)').replace('Set List','Fresh List'));
    assert.match((await both('failed'))[0].message,/hook order/);
    const clean = await connect();
    await clean.state('reset');
    assert.match(clean.frame.ch.join(''),/Fresh List/);
    await clean.close();
    writeFileSync(app,source.replace('version:1','version:2'));
    await both('reset');
    for (const tab of [a,b]) assert.match(tab.frame.ch.join(''),/1 \/ 4  Overture/);
    const draft = `
      import {runView, Stack, Text, type ViewHost} from '@lowtolerance/taf'
      export default function app(ui:ViewHost) {
        return runView(ui, ()=><Stack>
          <Text>Draft</Text>
          <editor id="lyrics" h={2} />
        </Stack>, {previewState:{id:'writing', version:1}})
      }
    `;
    writeFileSync(app,draft);
    await both('reset');
    await a.input({type:'paste',text:'First\nSecond\nThird\nLast'});
    await a.text('Last');
    await a.key('left');
    const before = await a.text('Last');
    assert.ok(before.cursor.visible);
    assert.doesNotMatch(before.ch.join(''),/First|Second/);
    writeFileSync(app,draft.replace('Draft','Writing'));
    await both('preserved');
    assert.match(a.frame.ch.join(''),/Writing.*Third.*Last/);
    assert.doesNotMatch(b.frame.ch.join(''),/Third|Last/);
    assert.deepEqual(a.frame.cursor,before.cursor);
    await a.input({type:'keys',keys:[{name:'char',ch:'!'}]});
    await a.text('Las!t');
    // Preserve only opt-in preview state. A new worker starts its own clock.
    const timed = draft.replace('Draft',"Clock {elapsed>0?'running':'waiting'}").replace('return runView','let elapsed=0; return runView')
      .replace('previewState:', 'simulation:{tickRate:10,update(dt){elapsed+=dt}},previewState:');
    writeFileSync(app,timed);
    await both('preserved');
    for (const tab of [a,b]) await tab.text('Clock running');
    assert.match(a.frame.ch.join(''),/Las!t/);
    assert.doesNotMatch(b.frame.ch.join(''),/Las!t/);
    const old = a.generation;
    writeFileSync(app,timed.replace('Clock ','Next '));
    await both('preserved');
    await a.key('delete',old);
    for (const tab of [a,b]) await tab.text('Next running');
    assert.match(a.frame.ch.join(''),/Las!t/);
    assert.doesNotMatch(b.frame.ch.join(''),/Las!t/);
    console.log('Installed fixed-step preview preserved separate drafts and rejected stale input.');
    console.log('Installed W2 passed two callers, focus, resize, stale input, compile and startup failures, recovery, concurrent input, reset, editor draft, scroll and cursor.',
      'First edit to both tabs '+elapsed+' ms ('+update.rebuilt+'/'+update.total+' files emitted).');
  });
}
