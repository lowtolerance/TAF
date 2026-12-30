import assert from 'node:assert/strict';
import {EventEmitter,getEventListeners,once} from 'node:events';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {openPreviewSession,ProjectError} from '@lowtolerance/taf/dev';

const light = {directory:fileURLToPath(new URL('../../examples/light-table/',import.meta.url)),
  entry:'app.js',cols:40,rows:14,reducedMotion:true};

function fixture(t,source) {
  const directory = mkdtempSync(join(tmpdir(),'taf embedded ü '));
  t.after(()=>rmSync(directory,{recursive:true,force:true,maxRetries:5}));
  const entry = join(directory,'project.mjs');
  writeFileSync(entry,source);
  return {entry,directory};
}

const text = snapshot=>snapshot.frame.ch.join('');

// Arm the observer before sending input. A press and release can draw two
// frames, so wait for the intended state rather than a guessed frame count.
async function observe(t,options) {
  const events = new EventEmitter();
  let latest;
  const session = await openPreviewSession({...options,onFrame:snapshot=>{
    latest = snapshot;
    events.emit('frame',snapshot);
  }});
  t.after(()=>session.close());
  async function until(accept) {
    const signal = AbortSignal.timeout(15000);
    while (!accept(latest)) await once(events,'frame',{signal});
    return latest;
  }
  return {session,first:latest,until};
}

test('live Light Table uses shared geometry, current click tokens and keyboard controls',async t=>{
  const {session,first,until} = await observe(t,{...light,debug:true});
  assert.equal(first.profile,'web');
  assert.match(text(first),/Dawn +\/ +Summit/);
  assert.equal(first.semantics.find(item=>item.focused).label,'N Night');
  assert.equal(first.inspector.motion.mode,'reduced');
  assert.ok(first.inspector.tree.some(node=>node.label==='Panorama'));
  const layer = first.inspector.layout.find(node=>node.type==='layer');
  const component = first.debug.components.find(node=>node.name==='Panorama');
  for (const node of [layer,component]) assert.deepEqual([node.x,node.y,node.w,node.h],[1,1,38,10]);
  assert.ok(layer.active.includes('compact'));
  const offset = text(first).indexOf('N Night');
  assert.ok(offset>0);
  const col = offset%40, row = Math.floor(offset/40), token = first.frame.pointerRevision;
  assert.equal(session.click(-1,row,token),false);
  assert.equal(session.click(40,row,token),false);
  assert.equal(session.click(col,row,token+1),false);
  assert.equal(session.click(col,row,token),true);
  const night = await until(s=>s.semantics.some(item=>item.focused && item.label==='N Dawn'));
  assert.match(text(night),/Night +\/ +Summit/);
  assert.equal(session.click(col,row,token),false);
  assert.equal(session.resize(80,25),true);
  assert.equal(session.click(col,row,night.frame.pointerRevision),false);
  const wide = await until(s=>s.frame.cols===80);
  assert.equal(wide.frame.rows,25);
  assert.equal(wide.inspector.layout.find(node=>node.type==='layer').w,78);
  assert.equal(session.click(col,row,night.frame.pointerRevision),false);
  assert.equal(session.key({name:'enter'}),true);
  const dawn = await until(s=>s.semantics.some(item=>item.focused && item.label==='N Night'));
  assert.ok(dawn.debug.events.some(e=>e.kind==='input' && e.input==='enter'));
  assert.match(text(first),/Dawn +\/ +Summit/);
  assert.equal(session.key({name:'char',ch:'q'}),true);
  assert.deepEqual(await session.finished,{});
  assert.equal(session.key({name:'enter'}),false);
  assert.equal(session.resize(40,14),false);
  assert.equal(session.click(col,row,dawn.frame.pointerRevision),false);
});

test('an embedded writer waits for delivery and coalesces draws to the newest frame',async t=>{
  const project = fixture(t,`
    export async function burst(ui) {
      for (let i=0;i<30;i++) {
        ui.screen.put(0,0,'Draw '+i);
        ui.flush();
      }
      await ui.key();
    }
  `);
  const frames = [];
  const second = Promise.withResolvers();
  let pending = false, overlap = false;
  const session = await openPreviewSession({...project,exportName:'burst',debug:true,
    async onFrame(snapshot) {
      if (pending) overlap = true;
      pending = true;
      frames.push(snapshot);
      if (frames.length===1) await delay(10);
      if (frames.length===2) second.resolve('delivered');
      pending = false;
    }});
  t.after(()=>session.close());
  assert.equal(await Promise.race([second.promise,session.finished]),'delivered','Preview closed before drain');
  assert.equal(overlap,false);
  assert.deepEqual(frames.map(s=>text(s).trim()),['Draw 0','Draw 29']);
  assert.ok(frames[1].debug.transport.deferredFlushes>0);
  assert.deepEqual(frames[1].semantics,[]);
  assert.equal(session.key({name:'enter'}),true);
  assert.deepEqual(await session.finished,{});
});

test('preview waits for an asynchronous first frame even when the app immediately exits',async t=>{
  const project = fixture(t,'export default ui=>{ui.screen.put(0,0,"Done"); ui.flush();}');
  let delivered;
  const session = await openPreviewSession({...project,async onFrame(snapshot) {
    await delay(50);
    delivered = text(snapshot).trim();
  }});
  assert.equal(delivered,'Done');
  assert.deepEqual(await session.finished,{});
});

test('preview restricts input, accepts paste, and retires cooperative code once on repeated close',async t=>{
  const project = fixture(t,`
    import {appendFileSync} from 'node:fs';
    export default async ui=>{
      try {
        ui.flush();
        const key = await ui.key();
        ui.screen.put(0,0,key.name+' '+key.text);
        ui.flush();
        for (;;) await ui.key();
      } finally { appendFileSync(new URL('./disposed',import.meta.url),'!'); }
    };
  `);
  const controller = new AbortController();
  const {session,first,until} = await observe(t,{...project,signal:controller.signal});
  assert.equal(first.inspector,undefined);
  assert.equal(first.debug,undefined);
  assert.equal(session.resize(241,14),false);
  assert.equal(session.click(0,0,1),false);
  for (const key of [null,{name:'resize'},{name:'char',ch:'\x1b'},{name:'paste',text:'x'.repeat(8193)}])
    assert.equal(session.key(key),false);
  assert.equal(session.key({name:'paste',text:'north'}),true);
  await until(s=>text(s).includes('paste north'));
  for (let i=0;i<128;i++) assert.equal(session.key({name:'right'}),true);
  assert.equal(session.key({name:'left'}),false);
  await Promise.all([session.close(),session.close()]);
  assert.deepEqual(await session.finished,{});
  assert.equal(readFileSync(join(project.directory,'disposed'),'utf8'),'!');
  assert.equal(getEventListeners(controller.signal,'abort').length,0);
});

test('preview rejects invalid options before opening a worker and distinguishes a missing entry',async()=>{
  const options = {...light,onFrame(){}};
  for (const bad of [{cols:19},{rows:81},{cols:20.5},{signal:{}},{inspect:1},{reducedMotion:'yes'},
    {onFrame:false},{exportName:''},{entry:''},{directory:null},{profile:'ansi'}]) {
    await assert.rejects(openPreviewSession({...options,...bad}).then(session=>session.close()),
      error=>error instanceof ProjectError && error.code==='TAF_OPTIONS');
  }
  await assert.rejects(openPreviewSession({...options,entry:'missing.js'}),{code:'TAF_ENTRY'});
});

test('preview reports startup, callback and post-start failures without exposing worker stacks',async t=>{
  const project = fixture(t,`
    export function empty() {}
    export function fault() { throw Error('missing cue'); }
    export default async ui=>{ ui.flush(); await ui.key(); fault(); };
  `);
  for (const exportName of ['empty','fault']) {
    await assert.rejects(openPreviewSession({...project,exportName,onFrame(){}}),error=>{
      assert.equal(error.code,'TAF_CAPTURE');
      assert.ok(!error.message.includes(project.directory));
      if (exportName==='fault') assert.match(error.message,/missing cue/);
      return true;
    });
  }
  await assert.rejects(openPreviewSession({...light,async onFrame(){throw Error('no display');}}),
    {code:'TAF_CAPTURE',message:/no display/});
  const {session} = await observe(t,project);
  assert.equal(session.key({name:'enter'}),true);
  const {error} = await session.finished;
  assert.match(error,/missing cue/);
  assert.ok(!error.includes(project.directory));
});

test('preview supports cancellation before, during and after the first frame',async t=>{
  const cancelled = new AbortController();
  cancelled.abort();
  await assert.rejects(openPreviewSession({...light,signal:cancelled.signal,onFrame(){}}),{name:'AbortError'});
  const starting = new AbortController();
  await assert.rejects(openPreviewSession({...light,signal:starting.signal,onFrame(){starting.abort();}}),
    /cancel/i);
  assert.equal(getEventListeners(starting.signal,'abort').length,0);
  const running = new AbortController();
  const {session} = await observe(t,{...light,signal:running.signal});
  running.abort();
  assert.match((await session.finished).error,/cancel/i);
  assert.equal(getEventListeners(running.signal,'abort').length,0);
  assert.equal(session.key({name:'enter'}),false);
});

test('embedded apps inherit bounded display facts without inheriting host services',async t=>{
  const project=fixture(t,`export default async ui=>{
    const {encoding,color,pointer,drag,maxFPS,keyPhases,audio}=ui.capabilities;
    ui.screen.put(0,0,[encoding,color,pointer,drag,maxFPS,keyPhases,audio.supported].join('/'));
    ui.flush();
    await ui.key();
  }`);
  const display={encoding:'cp437',color:16,pointer:false,drag:false,maxFPS:5};
  const {first,session}=await observe(t,{...project,display});
  assert.match(text(first),/^cp437\/16\/false\/false\/5\/false\/false/);
  assert.equal(first.frame.pointerRevision,undefined);
  assert.equal(session.click(0,0,undefined),false);
  assert.equal(session.wheel(0,0,1,undefined),false);
  assert.equal(session.key({name:'escape'}),true);
  for (const bad of [{encoding:'raw'},{color:0},{maxFPS:0},{maxFPS:61},{drag:true}])
    await assert.rejects(openPreviewSession({...project,display:{...display,...bad},onFrame(){}}),{code:'TAF_OPTIONS'});
});

test('a click-only enclosing terminal cannot acquire drag through a preview',async t=>{
  const display={encoding:'utf8',color:256,pointer:true,drag:false,maxFPS:10};
  const {first,session}=await observe(t,{...light,display,reducedMotion:false,
    directory:fileURLToPath(new URL('../../examples/harbor/',import.meta.url)),cols:80,rows:25});
  assert.ok(first.frame.pointerRevision);
  assert.equal(first.frame.pointerDrag,undefined);
  assert.doesNotMatch(text(first),/Drag  Seek/);
  assert.equal(session.key({name:'char',ch:'q'}),true);
});
