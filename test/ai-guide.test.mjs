import test from 'node:test';
import assert from 'node:assert/strict';
import {createInvocation} from '@lowtolerance/taf/host';
import {createGuide} from '@lowtolerance/taf/ai/guide';

const items=[
  {id:'local.101',title:'Day sail',kind:'post',summary:'Ferry to Cove at noon.',priority:94},
  {id:'local.102',title:'Evening sail',kind:'event',summary:'Ferry to Bay at six.',priority:37},
  {id:'local.103',title:'Harbor charts',kind:'file',summary:'Printable map of both routes.'},
  {id:'local.104',title:'Private listing',kind:'app',summary:'Do not include.'}
];
const pair=['local.101','local.102'];
const confirm={confirm:true};
const good='{"answer":"S1 sails at noon. S2 sails at six.","refs":["S2","S1"]}';
function host(t) {
  const h=createInvocation({tenant:'testorg',app:'testapp',user:'testperson',generation:12});
  t.after(h.dispose);
  return h;
}
function setup(t,options={}) {
  const defaults={identity:host(t).identity,items,authorize:id=>id!=='local.104'};
  const guide=createGuide(Object.defineProperties(defaults,Object.getOwnPropertyDescriptors(options)));
  t.after(guide.dispose);
  return guide;
}

test('local comparison works without provider access and follows the latest authorized search',async t=>{
  const guide=setup(t,{get provider(){assert.fail('provider accessed');}});
  assert.equal(guide.available,false);
  assert.equal(guide.signal,guide.board.signal);
  for (const ids of [null,[],[null],['local.101','local.101'],[...pair,'local.103','local.104']])
    assert.throws(()=>guide.review(ids),{code:'GUIDE_SELECTION'});
  assert.throws(()=>guide.review(['local.104']),{code:'GUIDE_DENIED'});
  const records=await guide.board.search('sail');
  assert.throws(()=>guide.review(['local.103']),{code:'GUIDE_DENIED'});
  const preview=guide.review(pair);
  assert.deepEqual(guide.sources(preview),records);
  const local=await guide.explain(preview);
  assert.equal(local.mode,'offline');
  assert.match(local.answer,/Day sail.*Cove.*Evening sail.*Bay/);
  assert.deepEqual(local.refs,['S1','S2']);
  await assert.rejects(guide.explain(preview),{code:'GUIDE_STALE'});
  await guide.board.search('charts');
  assert.deepEqual(guide.sources(preview),[]);
  assert.throws(()=>guide.review(pair),{code:'GUIDE_DENIED'});
});

test('a reviewed comparison sends exactly the frozen public entries and resolves citations locally',async t=>{
  const calls=[];
  const guide=setup(t,{enabled:true,provider:async function*(messages,opts){
    calls.push({messages,opts});
    yield good.slice(0,9);
    yield good.slice(9);
  }});
  const other=setup(t);
  await guide.board.search('sail ferry');
  const ids=pair.slice();
  const preview=guide.review(ids);
  ids[0]='local.104';
  assert.throws(()=>{preview.evidence[0].text='forged';},TypeError);
  assert.deepEqual(preview.evidence,[
    {ref:'S1',text:'post / Day sail / Ferry to Cove at noon.'},
    {ref:'S2',text:'event / Evening sail / Ferry to Bay at six.'}
  ]);
  await assert.rejects(guide.explain(preview,{confirm:1}),{code:'GUIDE_CONFIRM'});
  await assert.rejects(guide.explain({...preview},confirm),{code:'GUIDE_STALE'});
  await assert.rejects(other.explain(preview,confirm),{code:'GUIDE_STALE'});
  assert.equal(calls.length,0);
  const pending=guide.explain(preview,confirm);
  await assert.rejects(guide.explain(preview,confirm),{code:'GUIDE_STALE'});
  const reply=await pending;
  assert.deepEqual(reply,{mode:'generated',...JSON.parse(good)});
  assert.equal(calls.length,1);
  const [{messages,opts}]=calls;
  assert.deepEqual(messages.map(m=>m.role),['system','user']);
  assert.deepEqual(JSON.parse(messages[1].content),{evidence:preview.evidence});
  assert.deepEqual(Object.keys(opts),['signal']);
  assert.doesNotMatch(JSON.stringify(messages),/sail ferry|local\.10|Harbor charts|Private listing|priority|testorg|testapp|testperson/);
  assert.deepEqual(guide.sources(preview,reply.refs),[items[1],items[0]]);
  for (const refs of [[],['S0'],['S1','S3'],['S1','S1'],['local.101'],'S1'])
    assert.deepEqual(guide.sources(preview,refs),[]);
  assert.deepEqual(other.sources(preview),[]);
  assert.throws(()=>reply.refs.reverse(),TypeError);
  guide.discard();
  assert.deepEqual(guide.sources(preview),[]);
});

test('three full-length entries retain all evidence including escaped and non-ASCII characters',async t=>{
  const batch=items.slice(0,3).map((item,i)=>({...item,title:'"'.repeat(96),summary:'\\'.repeat(381)+'🌊'+i}));
  let sent;
  const guide=setup(t,{items:batch,enabled:true,provider:async function*(messages){
    sent=JSON.parse(messages[1].content);
    yield '{"answer":"Three entries","refs":["S1","S2","S3"]}';
  }});
  const review=guide.review(batch.map(row=>row.id));
  const reply=await guide.explain(review,confirm);
  assert.equal(reply.mode,'generated');
  assert.deepEqual(sent.evidence,batch.map(({kind,title,summary},i)=>({ref:'S'+(i+1),text:kind+' / '+title+' / '+summary})));
});

test('bad citations, control codes, forged commands and ambiguous replies fall back to public evidence',async t=>{
  for (const raw of [
    '{"answer":"unlisted S3","refs":["S1"]}',
    '{"answer":"unacknowledged S2","refs":["S1"]}',
    '{"answer":"text","refs":["S3"]}',
    '{"answer":"text","refs":["S1","S1"]}',
    '{"answer":"text","refs":[]}',
    '{"answer":"text","refs":["S1"],"open":"local.104"}',
    '{"answer":"text","refs":["S1"],"action":{"type":"open"}}',
    '{"answer":"ignored","answer":"text","refs":["S1"]}',
    JSON.stringify({answer:'\x1b[2J',refs:['S1']}),
    JSON.stringify({answer:'\u202etext',refs:['S1']}),
    JSON.stringify({answer:'a'.repeat(1025),refs:['S1']}),
    'not JSON'
  ]) {
    const guide=setup(t,{enabled:true,provider:async function*(){yield raw;}});
    const review=guide.review(pair);
    const result=await guide.explain(review,confirm);
    assert.equal(result.mode,'fallback',raw);
    assert.deepEqual(result.refs,['S1','S2']);
    assert.match(result.answer,/Day sail.*Evening sail/);
    assert.doesNotMatch(result.answer,/text|\x1b|open|unlisted/);
  }
});

test('single and multiple reviews invalidate each other and a new search removes consent',async t=>{
  const guide=setup(t,{enabled:true,provider:async function*(){assert.fail('unexpected call');}});
  const one=guide.board.inspect(pair[0]);
  const many=guide.review(pair);
  await assert.rejects(guide.board.explain(one,confirm),{code:'BOARD_STALE'});
  guide.board.inspect(pair[1]);
  await assert.rejects(guide.explain(many,confirm),{code:'GUIDE_STALE'});
  const old=guide.review(pair);
  const next=guide.review(pair);
  await assert.rejects(guide.explain(old,confirm),{code:'GUIDE_STALE'});
  await guide.board.search('sail');
  await assert.rejects(guide.explain(next,confirm),{code:'GUIDE_STALE'});
  const last=guide.review(pair);
  guide.board.discard();
  await assert.rejects(guide.explain(last,confirm),{code:'GUIDE_STALE'});
});

test('losing even an uncited source blocks dispatch, delivery and subsequent navigation',async t=>{
  for (const phase of ['early','during','after']) {
    let revoked=false,calls=0;
    const guide=setup(t,{enabled:true,authorize:id=>id!==pair[1] || !revoked,
      provider:async function*(){
        calls++;
        if (phase==='during') revoked=true;
        yield '{"answer":"Morning","refs":["S1"]}';
      }});
    const review=guide.review(pair);
    if (phase==='early') revoked=true;
    const pending=guide.explain(review,confirm);
    if (phase==='after') {
      assert.equal((await pending).mode,'generated');
      revoked=true;
    } else await assert.rejects(pending,{code:'GUIDE_DENIED'});
    assert.equal(calls,phase==='early'?0:1);
    assert.deepEqual(guide.sources(review,['S1']),[]);
    revoked=false;
    assert.deepEqual(guide.sources(review),[]);
    await assert.rejects(guide.explain(review,confirm),{code:'GUIDE_STALE'});
  }
});

test('grant withdrawal, logout, request cancellation, replacement and timeout stop a blocked provider',async t=>{
  for (const reason of ['grant','logout','cancel','discard','replace','dispose','timeout']) {
    const grant=new AbortController(),cancel=new AbortController(),caller=host(t);
    let active;
    const guide=setup(t,{identity:caller.identity,enabled:true,grant:grant.signal,timeoutMs:reason==='timeout'?20:5000,
      provider:async function*(_,{signal}){
        active=signal;
        await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
        yield good;
      }});
    const review=guide.review(pair);
    const turn=guide.explain(review,{confirm:true,signal:cancel.signal});
    assert.equal(active.aborted,false);
    if (reason==='timeout') assert.equal((await turn).mode,'fallback');
    else {
      const stop={grant:()=>grant.abort(),logout:caller.dispose,cancel:()=>cancel.abort(),discard:guide.discard,
        replace:()=>guide.review([pair[0]]),dispose:guide.dispose};
      stop[reason]();
      await assert.rejects(turn,{name:'AbortError'});
    }
    assert.equal(active.aborted,true);
    if (['logout','grant','dispose'].includes(reason)) assert.equal(guide.available,false);
    if (reason==='replace') assert.deepEqual(guide.sources(review),[]);
  }
});
