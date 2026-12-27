import assert from 'node:assert/strict';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {assertAccessible,assertCleanCapture,captureApp} from '@lowtolerance/taf/testing';
import studio,{hostedStudio,projectStudio} from '../../examples/studio/app.js';

const qualify=['k','tab','enter','escape'];
const submit=['s','tab','enter'];
const ansi={profile:'ansi',mouse:false};

async function see(app,keys,options={}) {
  const result=await captureApp(app,{cols:40,rows:14,reducedMotion:true,...options,
    steps:keys.map(key=>typeof key==='string'?{key}:key)});
  assertCleanCapture(result);
  assertAccessible(result);
  return result.text;
}

function fixture(overrides={}) {
  const calls=[];
  let source={text:'Port',revision:1};
  const job=name=>async ({signal,cols,rows})=>{
    signal.throwIfAborted();
    assert.deepEqual([cols,rows],[40,14]);
    calls.push(name);
    return [name+' receipt'];
  };
  const project={
    name:'Dock',mode:'Hosted',files:['src/app.tsx','assets/label.md'],
    read:()=>source,
    save(name,{text,revision}) {
      assert.equal(revision,source.revision);
      calls.push([name,text]);
      source={text,revision:revision+1};
      return source;
    },
    validate:job('validate'),build:job('build'),test:job('test'),
    qualify:job('qualify'),submit:job('submit'),...overrides,
  };
  return {app:hostedStudio(project),calls};
}

test('samples, local folders and browser previews have no review action',async()=>{
  const directory=fileURLToPath(new URL('../../examples/pulse-lab',import.meta.url));
  for (const app of [studio,projectStudio({directory,trust:true}),projectStudio({directory,previewOnly:true})])
    assert.doesNotMatch(await see(app,['6','s']),/submit|\breview|Confirm/i);
  assert.throws(()=>hostedStudio({}),TypeError);
  assert.throws(()=>hostedStudio({submit(){},previewOnly:true}),TypeError);
});

for (const options of [{profile:'web'},ansi,{...ansi,plain:true}]) {
  const label=options.plain?'plain':options.profile;
  test('hosted '+label+' keeps qualification, cancellation and submission separate',async()=>{
    const {app,calls}=fixture();
    assert.match(await see(app,['s'],options),/Press K to qualify/);
    assert.deepEqual(calls,[]);
    const cancel=await see(app,['6',...qualify,'s','enter','ctrl-s'],options);
    assert.match(cancel,/Verified. S submits for review/);
    assert.deepEqual(calls,['qualify']);
    const result=await see(app,['6','b','tab','enter','escape','t','tab','enter','escape',
      ...qualify,...submit],options);
    assert.match(result,/Submitted for review/);
    assert.match(result,/submit receipt/);
    assert.deepEqual(calls,['qualify','build','test','qualify','submit']);
    // A later session must qualify even when it receives the same project.
    assert.match(await see(app,['s'],options),/Press K to qualify/);
  });
}

test('saving an asset or failing a later qualification cancels the previous choice',async()=>{
  const {app,calls}=fixture();
  assert.match(await see(app,[...qualify,'down','enter','s','f2','escape','s'],ansi),/Press K to qualify/);
  assert.deepEqual(calls,['qualify',['assets/label.md','sPort']]);
  let attempts=0;
  const retry=fixture({async qualify() {
    if (++attempts===2) throw Error('Failed second check.');
    return ['OK'];
  }});
  assert.match(await see(retry.app,[...qualify,...qualify,'s']),/Press K to qualify/);
  assert.equal(attempts,2);
  assert.deepEqual(retry.calls,[]);
});

test('the receipt can submit directly, and a stale response requires requalification',async()=>{
  let attempts=0;
  const {app,calls}=fixture({async submit() {
    attempts++;
    throw Object.assign(Error('Project changed.'),{code:'TAF_STUDIO_STALE'});
  }});
  const text=await see(app,['6','k','tab','enter',...submit,'escape','s']);
  assert.match(text,/Press K to qualify/);
  assert.equal(attempts,1);
  assert.deepEqual(calls,['qualify']);
});

test('a running tool owns input until cancellation or disconnect and settles exactly once',async()=>{
  for (const key of ['ctrl-g','escape',undefined]) {
    let started=0,stopped=0;
    const {app,calls}=fixture({build({signal}) {
      started++;
      return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>{
        stopped++;
        reject(signal.reason);
      },{once:true}));
    }});
    const text=await see(app,['6','b','tab','enter','s','t',{resize:[80,25]},...(key?[key]:[])],ansi);
    assert.match(text,key?/Job cancelled/:/Running +\/ +Build/);
    assert.deepEqual([started,stopped,calls],[1,1,[]]);
  }
});
