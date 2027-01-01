import test from 'node:test';
import assert from 'node:assert/strict';
import {createInvocation} from '@lowtolerance/taf/host';
import {createAsk} from '@lowtolerance/taf/ai/ask';
import {createGuide} from '@lowtolerance/taf/ai/guide';

const items=[
  {id:'entry.1',kind:'post',title:'Radio towers',summary:'Gallery of radio stations.',priority:99},
  {id:'entry.2',kind:'event',title:'Sunday radio swap',summary:'At the old ferry terminal from nine to noon.',priority:38},
  {id:'entry.3',kind:'post',title:'Morning ferry',summary:'The first departure is from Pier 6.',priority:82},
  {id:'entry.4',kind:'help',title:'House rules',summary:'Private radio swap registration.',priority:100}
];
const confirm={confirm:true};
const good='{"answer":"The swap starts at nine (S1).","refs":["S1"]}';
const when='When is the radio swap?';
function host(t) {
  const caller=createInvocation({tenant:'testorg',app:'testapp',user:'testuser',generation:123});
  t.after(caller.dispose);
  return caller;
}
function setup(t,options={}) {
  const defaults={identity:host(t).identity,items,authorize:id=>id!=='entry.4'};
  const ask=createAsk(Object.defineProperties(defaults,Object.getOwnPropertyDescriptors(options)));
  t.after(ask.dispose);
  return ask;
}

test('Ask ranks distinct words locally, prefers titles and returns authorized originals',async t=>{
  const ask=setup(t,{get provider(){assert.fail('AI is disabled');}});
  assert.equal(ask.available,false);
  assert.equal(ask.signal,ask.board.signal);
  const first=await ask.prepare('When is the radio radio radio swap?');
  assert.deepEqual(ask.sources(first),[items[1]]);
  assert.deepEqual(await ask.answer(first),{mode:'offline',refs:['S1'],
    answer:'S1 event / Sunday radio swap / At the old ferry terminal from nine to noon.'});
  const next=await ask.prepare('Where does the ferry leave?');
  assert.deepEqual(ask.sources(first),[]);
  assert.deepEqual(ask.sources(next),[items[2],items[1]]);
  assert.deepEqual(ask.sources(next,['S2','S1']),[items[1],items[2]]);
  for (const refs of [[],['S3'],['S1','S1'],['entry.2'],Array(1),false])
    assert.deepEqual(ask.sources(next,refs),[]);
  assert.deepEqual((await ask.answer(next)).refs,['S1','S2']);
  await assert.rejects(ask.answer(next),{code:'ASK_STALE'});
});

test('Ask normalizes Unicode for matching only and limits evidence to three records',async t=>{
  const entries=[1,2,3,4,5].map(i=>({id:'c'+i,kind:'file',title:'Café №'+i,
    summary:'Mañana',priority:i}));
  const ask=setup(t,{items:entries});
  const question='  Where is the ＣＡＦＥ\u0301?  ';
  const review=await ask.prepare(question);
  assert.equal(review.question,question);
  assert.equal(review.evidence.length,3);
  assert.deepEqual(ask.sources(review),entries.slice(2).reverse());
  assert.equal(review.evidence[0].text,'file / Café №5 / Mañana');
  assert.deepEqual(ask.sources(await ask.prepare('mana')),[]);
});

test('Ask never sends an unmatched question, even after explicit confirmation',async t=>{
  let calls=0;
  const ask=setup(t,{enabled:true,async *provider(){calls++;yield good;}});
  for (const question of ['What is it?', 'Registration?', '???', 'Astronomy?']) {
    const review=await ask.prepare(question);
    assert.deepEqual(review.evidence,[]);
    assert.deepEqual(ask.sources(review),[]);
    const result=await ask.answer(review,confirm);
    assert.deepEqual(result,{mode:'offline',answer:'No matching board entries.',refs:[]});
    await assert.rejects(ask.answer(review,confirm),{code:'ASK_STALE'});
  }
  assert.equal(calls,0);
});

test('Ask rejects controls, empty and invalid questions and invalidates earlier consent',async t=>{
  const ask=setup(t);
  const review=await ask.prepare(when);
  for (const invalid of [undefined,null,false,{},[],1,'','   ','no\n','\u007f','\x1b[0m','\udfff',
    'x\u2028y','\u2029','left\u202eright','\u200b','x'.repeat(81)]) {
    await assert.rejects(ask.prepare(invalid),{code:'ASK_QUESTION'});
  }
  assert.deepEqual(ask.sources(review),[]);
  await assert.rejects(ask.answer(review),{code:'ASK_STALE'});
});

test('Ask requires a single authenticated review and sends exactly its question and evidence',async t=>{
  const calls=[];
  const ask=setup(t,{enabled:true,async *provider(messages,options) {
    calls.push({messages,options});
    yield good.slice(0,11);
    yield good.slice(11);
  }});
  const other=setup(t);
  await ask.board.search('Gallery');
  const review=await ask.prepare(when);
  assert.equal(ask.available,true);
  assert.equal(review.question,when);
  assert.deepEqual(review.evidence,[{ref:'S1',text:'event / Sunday radio swap / At the old ferry terminal from nine to noon.'}]);
  assert.throws(()=>{review.question='Replace';},TypeError);
  assert.throws(()=>review.evidence.pop(),TypeError);
  assert.throws(()=>{review.evidence[0].text='Replace';},TypeError);
  await assert.rejects(ask.answer(review),{code:'ASK_CONFIRM'});
  await assert.rejects(ask.answer(review,{confirm:'yes'}),{code:'ASK_CONFIRM'});
  await assert.rejects(ask.answer({...review},confirm),{code:'ASK_STALE'});
  await assert.rejects(other.answer(review,confirm),{code:'ASK_STALE'});
  assert.deepEqual(other.sources(review),[]);
  assert.equal(calls.length,0);
  const turn=ask.answer(review,confirm);
  await assert.rejects(ask.answer(review,confirm),{code:'ASK_STALE'});
  const result=await turn;
  assert.deepEqual(result,{mode:'generated',...JSON.parse(good)});
  assert.throws(()=>result.refs.push('S2'),TypeError);
  assert.deepEqual(ask.sources(review,result.refs),[items[1]]);
  assert.equal(calls.length,1);
  const [{messages,options}]=calls;
  assert.deepEqual(messages.map(m=>m.role),['system','user']);
  assert.deepEqual(JSON.parse(messages[1].content),{question:when,evidence:review.evidence});
  assert.deepEqual(Object.keys(options),['signal']);
  assert.doesNotMatch(JSON.stringify(messages),/entry\.|testorg|testuser|testapp|Gallery|priority|Pier 6|registration/);
});

test('Ask preserves three maximum length escaped entries and the full question',async t=>{
  const records=items.slice(0,3).map((row,i)=>({...row,title:'"'.repeat(96),summary:'🚢'+String(i)+' '+ '\\'.repeat(380)}));
  let payload;
  const ask=setup(t,{items:records,enabled:true,async *provider(messages){
    payload=JSON.parse(messages[1].content);
    yield good;
  }});
  const question='post event '+'"'.repeat(69);
  const review=await ask.prepare(question);
  assert.equal((await ask.answer(review,confirm)).mode,'generated');
  assert.equal(review.evidence.length,3);
  assert.deepEqual(payload,{question,evidence:review.evidence});
  assert.ok(review.evidence.every(e=>e.text.includes('"'.repeat(96)) && e.text.endsWith('\\'.repeat(380))));
});

test('Ask falls back to local evidence on malformed answers, invalid refs or attempted actions',async t=>{
  for (const invalid of [
    '{"answer":"Unsafe","refs":["S2"]}',
    '{"answer":"Unsafe S2","refs":["S1"]}',
    '{"answer":"Unsafe","refs":["S1","S1"]}',
    '{"answer":"Unsafe","refs":[]}',
    '{"answer":"Unsafe","refs":["S1"],"open":"entry.4"}',
    '{"answer":"Unsafe","answer":"Other","refs":["S1"]}',
    JSON.stringify({answer:'Unsafe\x1b[2J',refs:['S1']}),
    JSON.stringify({answer:'x'.repeat(1025),refs:['S1']}),
    'Malformed'
  ]) {
    const ask=setup(t,{enabled:true,async *provider(){yield invalid;}});
    const review=await ask.prepare(when);
    const result=await ask.answer(review,confirm);
    assert.equal(result.mode,'fallback',invalid);
    assert.deepEqual(result.refs,['S1']);
    assert.match(result.answer,/Sunday radio swap/);
    assert.doesNotMatch(result.answer,/Unsafe|Other|Malformed/);
  }
});

test('Ask supersedes pending searches and invalidates conflicting board reviews in both directions',async t=>{
  const ask=setup(t);
  const before=ask.prepare('ferry');
  const next=ask.prepare(when);
  await assert.rejects(before,{code:'ASK_STALE'});
  assert.deepEqual(ask.sources(await next),[items[1]]);
  const pending=ask.prepare('radio');
  ask.discard();
  await assert.rejects(pending,{code:'ASK_STALE'});
  const single=ask.board.inspect(items[0].id);
  const many=await ask.prepare(when);
  await assert.rejects(ask.board.explain(single,confirm),{code:'BOARD_STALE'});
  ask.board.inspect(items[2].id);
  await assert.rejects(ask.answer(many),{code:'ASK_STALE'});
  const again=await ask.prepare(when);
  await ask.board.search('terminal');
  await assert.rejects(ask.answer(again),{code:'ASK_STALE'});
});

test('Ask blocks even an uncited revoked record before, during and after generation',async t=>{
  for (const phase of ['early','during','after']) {
    let allowed=true,calls=0;
    const ask=setup(t,{enabled:true,authorize:id=>id!=='entry.4' && (allowed || id!=='entry.2'),
      async *provider(){
        calls++;
        if (phase==='during') allowed=false;
        yield '{"answer":"From Pier 6.","refs":["S1"]}';
      }});
    const review=await ask.prepare('ferry');
    assert.equal(review.evidence.length,2);
    if (phase==='early') allowed=false;
    const turn=ask.answer(review,confirm);
    if (phase==='after') {
      assert.equal((await turn).mode,'generated');
      allowed=false;
    } else await assert.rejects(turn,{code:'ASK_DENIED'});
    assert.equal(calls,phase==='early'?0:1);
    assert.deepEqual(ask.sources(review,['S1']),[]);
    allowed=true;
    assert.deepEqual(ask.sources(review),[]);
    await assert.rejects(ask.answer(review,confirm),{code:'ASK_STALE'});
  }
});

test('Ask stops blocked providers on cancel, grant withdrawal, logout, replacement and timeout',async t=>{
  for (const reason of ['logout','grant','cancel','replace','discard','dispose','timeout']) {
    const caller=host(t),grant=new AbortController(),cancel=new AbortController();
    let active;
    const ask=setup(t,{identity:caller.identity,enabled:true,grant:grant.signal,timeoutMs:reason==='timeout'?20:5000,
      async *provider(_,{signal}){
        active=signal;
        await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
        yield good;
      }});
    const review=await ask.prepare(when);
    const turn=ask.answer(review,{confirm:true,signal:cancel.signal});
    assert.equal(active.aborted,false);
    if (reason==='timeout') assert.equal((await turn).mode,'fallback');
    else {
      const stop={logout:caller.dispose,grant:()=>grant.abort(),cancel:()=>cancel.abort(),
        replace:()=>ask.prepare('ferry'),discard:ask.discard,dispose:ask.dispose};
      const stopped=stop[reason]();
      await assert.rejects(turn,{name:'AbortError'});
      await stopped;
    }
    assert.equal(active.aborted,true);
    if (['logout','grant','dispose'].includes(reason)) assert.equal(ask.available,false);
    if (reason==='replace') assert.deepEqual(ask.sources(review),[]);
  }
});

test('guide comparisons cannot receive caller question text through extra arguments',async t=>{
  let sent;
  const guide=createGuide({identity:host(t).identity,items,authorize:()=>true,enabled:true,
    async *provider(messages){sent=JSON.parse(messages[1].content);yield good;}});
  t.after(guide.dispose);
  const review=guide.review([items[1].id],when);
  assert.equal('question' in review,false);
  assert.equal('prepare' in guide,false);
  assert.equal((await guide.explain(review,confirm)).mode,'generated');
  assert.deepEqual(sent,{evidence:review.evidence});
});
