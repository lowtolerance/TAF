import assert from 'node:assert/strict';
import test from 'node:test';
import {createInvocation} from '@lowtolerance/taf/host';
import {createVision} from '@lowtolerance/taf/ai/vision';
import {Screen} from '@lowtolerance/taf/term/screen';

const notice={kind:'document',text:'# Routes\nEast pier\nBag pickup\nFerry 17'};
const yes={confirm:true};
function host(t,i=1) {
  const invocation=createInvocation({tenant:'harbor',app:'watch',user:'keeper'+i,generation:1});
  t.after(invocation.dispose);
  return invocation;
}

test('disabled vision never reads a provider and offers a detached, numbered local analysis',async t=>{
  const {identity}=host(t);
  const vision=createVision({identity,get provider(){assert.fail();}});
  assert.equal(vision.available,false);
  const review=vision.inspect(notice,'Where is the ferry?');
  assert.deepEqual(review.evidence.map(x=>x.ref),['L4']);
  assert.match(review.summary,/4 lines, 7 words, 1 heading/);
  assert.throws(()=>{review.evidence[0].text='replacement';},TypeError);
  assert.equal((await vision.explain(review,yes)).mode,'offline');
  const long=vision.inspect({kind:'document',text:'x'.repeat(50000)+' repair at sunrise'},'repair');
  assert.match(long.evidence[0].text,/repair at sunrise/);
  assert.ok(long.evidence[0].text.length<310);
  const cleaned=vision.inspect({kind:'document',text:'Hello\tthere\r\n\x1b[31mA\u202eB'});
  assert.equal(cleaned.evidence[1].text,'?[31mA?B');
});

test('only a confirmed, current, same-session review can be sent, once',async t=>{
  const {identity}=host(t);
  let calls=0;
  const options={identity,enabled:true,provider:async function*(){
    calls++;
    yield '{"answer":"East pier","refs":["L2"]}';
  }};
  const a=createVision(options),b=createVision(options);
  const first=a.inspect(notice);
  const current=a.inspect(notice);
  const other=b.inspect(notice);
  for (const review of [first,other,{...current}])
    await assert.rejects(a.explain(review,yes),{code:'VISION_STALE'});
  for (const confirm of [false,'true',1,undefined])
    await assert.rejects(a.explain(current,{confirm}),{code:'VISION_CONFIRM'});
  assert.equal(calls,0);
  const accepted=a.explain(current,yes);
  await assert.rejects(a.explain(current,yes),{code:'VISION_STALE'});
  assert.equal((await accepted).answer,'East pier');
  b.discard();
  await assert.rejects(b.explain(other,yes),{code:'VISION_STALE'});
  const stale=a.inspect(notice);
  assert.throws(()=>a.inspect({kind:'screen'}),/VISION_FRAME/);
  await assert.rejects(a.explain(stale,yes),{code:'VISION_STALE'});
  assert.equal(calls,1);
});

test('crop and masks cover both halves of wide cells, cursor and previous private rows',t=>{
  const {identity}=host(t);
  const v=createVision({identity});
  const frame=new Screen(12,5);
  frame.put(3,1,'界 A');
  frame.put(1,2,'past');
  frame.put(1,3,'hidden');
  frame.showCursor(3,1);
  const previous=frame.snapshot();
  frame.put(1,2,'    ');
  frame.put(1,3,'SECRET');
  const region={x:1,y:1,width:7,height:3};
  const source={kind:'screen',frame,region,previous,
    redact:[{x:1,y:3,width:6,height:1},{x:4,y:1,width:1,height:1}]};
  const review=v.inspect(source);
  assert.match(review.summary,/1 row changed.*Cursor R2 C4/);
  assert.deepEqual(review.evidence[0],{ref:'R3',text:'[cleared]',changed:true});
  assert.doesNotMatch(JSON.stringify(review),/界|past|hidden|SECRET/);
  assert.match(review.evidence[1].text,/## A/);
  const edge=v.inspect({...source,region:{x:0,y:1,width:4,height:1},redact:[]});
  assert.doesNotMatch(JSON.stringify(edge),/界/);
  for (const change of [{region:null},{region:{...region,x:-1}},{region:{...region,width:13}},
    {redact:[{...region,width:0}]},{redact:new Array(1)},{previous:new Screen(13,5)}])
    assert.throws(()=>v.inspect({...source,...change}),/VISION_/);
});

test('invalid inputs, oversized documents, missing identity and unsafe questions fail locally',t=>{
  const {identity}=host(t);
  for (const options of [{},{identity,enabled:true},{identity,grant:{}},{identity,timeoutMs:0}])
    assert.throws(()=>createVision(options),/VISION_/);
  const v=createVision({identity});
  for (const text of [null,' ','x'.repeat(65537),'hey\0there'])
    assert.throws(()=>v.inspect({kind:'document',text}),/VISION_DOCUMENT/);
  for (const question of ['bad\nline','\x1b[31m','\u202e','x'.repeat(513)])
    assert.throws(()=>v.inspect(notice,question),/VISION_QUESTION/);
  assert.throws(()=>v.inspect({kind:'path',path:'file'}),/VISION_SOURCE/);
});

test('model output cannot inject terminal commands, extra fields, fake citations or actions',async t=>{
  const {identity}=host(t);
  let response;
  const v=createVision({identity,enabled:true,provider:async function*(){ yield response; }});
  for (response of ['plain text','[]','{"answer":"a","refs":["L1"],"tool":"save"}',
    '{"answer":"a","refs":["IMG"]}','{"answer":"a","refs":["L1","L1"]}',
    JSON.stringify({answer:'\x1b]52;c;Zg==\x07',refs:['L1']}),JSON.stringify({answer:'a'.repeat(2049),refs:['L1']})]) {
    const review=v.inspect(notice);
    const result=await v.explain(review,yes);
    assert.equal(result.mode,'fallback');
    assert.equal(result.answer,review.summary);
  }
});

test('deadline falls back but cancellation, a new review or logout aborts a stuck model',async t=>{
  const h=host(t);
  let active;
  const provider=async function*(_,opts){active=opts.signal;await new Promise(()=>{});};
  const v=createVision({identity:h.identity,enabled:true,provider,timeoutMs:30});
  const start=signal=>v.explain(v.inspect(notice),{confirm:true,signal});
  assert.equal((await start()).mode,'fallback');
  assert.ok(active.aborted);
  const cancel=new AbortController();
  const cancelled=start(cancel.signal);
  cancel.abort();
  await assert.rejects(cancelled,{name:'AbortError'});
  assert.ok(active.aborted);
  const stale=start();
  v.inspect(notice);
  await assert.rejects(stale,{name:'AbortError'});
  const last=start();
  h.dispose();
  await assert.rejects(last,{name:'AbortError'});
  assert.equal(v.available,false);
  assert.throws(()=>v.inspect(notice),{name:'AbortError'});
});

test('200 simultaneous inspection handles cannot mix attachments or lose independent grants',async t=>{
  const tasks=Array.from({length:200},(_,i)=>{
    const {identity}=host(t,i),grant=new AbortController();
    const session=createVision({identity,grant:grant.signal,enabled:true,provider:async function*(messages){
      const {evidence}=JSON.parse(messages[1].content);
      yield JSON.stringify({answer:evidence[0].text,refs:['L1']});
    }});
    const review=session.inspect({kind:'document',text:'private ticket '+i});
    const task=session.explain(review,yes);
    if (i%4===0) grant.abort();
    return task;
  });
  const results=await Promise.allSettled(tasks);
  results.forEach((item,i)=>{
    if (i%4===0) assert.equal(item.reason.name,'AbortError');
    else assert.equal(item.value.answer,'private ticket '+i);
  });
});

test('revalidation checks full normalized image bytes even with identical thumbnail and summary',async t=>{
  const {identity}=host(t);
  const image=red=>({kind:'image',image:{width:1,height:1,rgba:Buffer.from([red,0,0,255])}});
  let calls=0;
  const vision=createVision({identity,enabled:true,provider:async function*(_,opts) {
    calls++;
    opts.image.fill(0);
    yield '{"answer":"Dark.","refs":["IMG"]}';
  }});
  const original=image(1),changed=image(2);
  const thumbnail=vision.inspect(changed);
  const review=vision.inspect(original);
  assert.deepEqual(review,thumbnail);
  await assert.rejects(vision.explain(review,{...yes,read:()=>changed}),{code:'VISION_STALE'});
  await assert.rejects(vision.explain(review,yes),{code:'VISION_STALE'});
  assert.equal(calls,0);
  const accepted=await vision.explain(vision.inspect(original),{...yes,read:()=>original});
  assert.equal(accepted.mode,'generated');
  assert.equal(calls,1);
});

test('failed provider cannot fall back to stale evidence, and a discarded read cannot start a provider',async t=>{
  const {identity}=host(t);
  let calls=0;
  const vision=createVision({identity,enabled:true,provider:async function*() {
    calls++;
    throw Error('provider unavailable');
  }});
  await assert.rejects(vision.explain(vision.inspect(notice),{...yes,read() {
    vision.discard();
    return notice;
  }}),{name:'AbortError'});
  assert.equal(calls,0);
  await assert.rejects(vision.explain(vision.inspect(notice),{...yes,read() {
    if (calls) throw Error('private reason');
    return notice;
  }}),{code:'VISION_STALE'});
  assert.equal(calls,1);
});
