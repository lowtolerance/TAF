import test from 'node:test';
import assert from 'node:assert/strict';
import {createInvocation} from '@lowtolerance/taf/host';
import {createBoard} from '@lowtolerance/taf/ai/board';
import {createGuide} from '@lowtolerance/taf/ai/guide';
import {createAsk} from '@lowtolerance/taf/ai/ask';

const items=[
  {id:'west',kind:'event',title:'West ferry',summary:'Departs at nine. 09:00 on 2027-01-05. $50, 15% off or 500 points.'},
  {id:'east',kind:'event',title:'East ferry',summary:'Sails at noon. A ticket costs $5.'}
];
const confirm={confirm:true};

function setup(t,create,entries=items) {
  const host=createInvocation({tenant:'bay',app:'board',user:'guest',generation:1});
  let granted=true,response;
  const service=create({identity:host.identity,items:entries,authorize:()=>granted,
    enabled:true,async *provider(){yield JSON.stringify(response);}});
  t.after(()=>{service.dispose();host.dispose();});
  return {service,send(answer,...refs){response={answer,refs};},revoke(){granted=false;}};
}

test('Ask refuses the audit substitution of noon for nine even with the correct reference',async t=>{
  const {service,send}=setup(t,createAsk,[{...items[0],title:'Ferry',summary:'Departs at nine.'}]);
  send('The ferry leaves at noon.','S1');
  const review=await service.prepare('Ferry?');
  const result=await service.answer(review,confirm);
  assert.equal(result.mode,'fallback');
  assert.match(result.answer,/Departs at nine/);
  assert.doesNotMatch(result.answer,/noon/);
  assert.deepEqual(service.sources(review,result.refs).map(s=>s.id),['west']);
  await assert.rejects(service.answer(review,confirm),{code:'ASK_STALE'});
});

test('Guide checks complete values against cited entries only and keeps original source IDs',async t=>{
  const {service,send,revoke}=setup(t,createGuide);
  const review=()=>service.review(['west','east']);
  for (const changed of ['09:01','9 am','noon','midnight','2027-01-06','$5','＄５','5%','50 points','-$50']) {
    send('West ferry: '+changed,'S1');
    assert.equal((await service.explain(review(),confirm)).mode,'fallback',changed);
  }
  const preview=review();
  send('S1: 09:00 on 2027-01-05. $50 or 500 points. S2: NOON, $5.','S2','S1');
  const result=await service.explain(preview,confirm);
  assert.equal(result.mode,'generated');
  assert.deepEqual(service.sources(preview,result.refs).map(s=>s.id),['east','west']);
  revoke();
  assert.deepEqual(service.sources(preview,result.refs),[]);
});

test('Board explanations cannot borrow an uncited time from another excerpt',async t=>{
  const {service,send}=setup(t,createBoard);
  for (const [answer,ref,mode] of [['09:00','L2','generated'],['09:00','L1','fallback'],['$5','L2','fallback']]) {
    const preview=service.inspect('west');
    send(answer,ref);
    const result=await service.explain(preview,confirm);
    assert.equal(result.mode,mode);
    if (mode==='fallback') assert.equal(result.answer,preview.summary);
  }
});
