import test from 'node:test';
import assert from 'node:assert/strict';
import {createInvocation} from '@lowtolerance/taf/host';
import {createVision} from '@lowtolerance/taf/ai/vision';
import {createCopilot} from '@lowtolerance/taf/ai/copilot';
import {createBoard} from '@lowtolerance/taf/ai/board';
import {createGuide} from '@lowtolerance/taf/ai/guide';
import {createAsk} from '@lowtolerance/taf/ai/ask';

const items=[
  {id:'east',kind:'help',title:'East ferry',summary:'Board at the east pier.'},
  {id:'west',kind:'help',title:'West ferry',summary:'Board at the west pier.'}
];
const yes={confirm:true};
function fixture(t,create) {
  const host=createInvocation({tenant:'bay',app:'dock',user:'keeper',generation:1});
  t.after(host.dispose);
  let reply;
  const session=create({identity:host.identity,items,authorize:()=>true,enabled:true,
    async *provider(){yield reply;}});
  if (session.dispose) t.after(session.dispose);
  return {session,respond(answer,refs){reply=JSON.stringify({answer,refs});}};
}

for (const [name,make,inspect] of [
  ['Lookout',createVision,s=>s.inspect({kind:'document',text:'East pier\nWest pier'})],
  ['Copilot',createCopilot,s=>s.inspect({source:'const east=1;\nconst west=2;'},{first:1,last:2}).review],
  ['Board',createBoard,s=>s.inspect('east')]
]) {
  test(name+' checks the inline labels against this exact selection and the stated references',async t=>{
    const {session,respond}=fixture(t,make);
    for (const label of ['L99','L2','l1','L01','R1','IMG','S1','Ｌ１','L١']) {
      const review=inspect(session);
      respond('Untrusted ('+label+').',['L1']);
      const result=await session.explain(review,yes);
      assert.equal(result.mode,'fallback',label);
      assert.deepEqual(result.refs,['L1','L2']);
      assert.equal(result.answer,review.summary);
    }
    const answer='Data: row 2 [L2] (Q4). Keep apiS1, L99_key, rows[i2] and item.R12Count.';
    respond(answer,['L2']);
    assert.deepEqual(await session.explain(inspect(session),yes),{mode:'generated',answer,refs:['L2']});
  });
}

test('the review determines the allowed image, attached line and cropped screen references',async t=>{
  const {session,respond}=fixture(t,createVision);
  const image={kind:'image',image:{width:1,height:1,rgba:Uint8Array.of(255,0,0,255)},text:'Red'};
  const screen={kind:'screen',frame:{cols:1,rows:2,ch:['A','B']},region:{x:0,y:1,width:1,height:1}};
  for (const [source,answer,refs,mode] of [
    [image,'Red (IMG, L1).',['L1','IMG'],'generated'],
    [image,'Red (IMG).',['L1'],'fallback'],
    [image,'Red (img).',['IMG'],'fallback'],
    [image,'See L1.',['IMG'],'fallback'],
    [screen,'Row 2 reads B (R2).',['R2'],'generated'],
    [screen,'Check R1.',['R2'],'fallback'],
    [screen,'Check r2.',['R2'],'fallback']
  ]) {
    respond(answer,refs);
    assert.equal((await session.explain(session.inspect(source),yes)).mode,mode,answer);
  }
});

for (const [name,make] of [['Guide',createGuide],['Ask',createAsk]]) {
  test(name+' rejects disguised, foreign or uncited references and keeps the original navigation',async t=>{
    const {session,respond}=fixture(t,make);
    const prepare=()=>session.prepare?session.prepare('ferry'):session.review(['east','west']);
    const send=session.answer??session.explain;
    for (const label of ['S99','s99','s1','S2','R2','L1','IMG','X9','S 1','S01','Ｓ１','\u04051','S¹','S\u200b1','S\u03011']) {
      const review=await prepare();
      respond('Untrusted ['+label+'].',['S1']);
      const result=await send(review,yes);
      assert.equal(result.mode,'fallback',label);
      assert.doesNotMatch(result.answer,/Untrusted/);
      assert.deepEqual(result.refs,['S1','S2']);
      assert.deepEqual(session.sources(review,result.refs).map(row=>row.id),['east','west']);
    }
    const review=await prepare();
    respond('East (S1), west [S2].',['S2','S1']);
    const result=await send(review,yes);
    assert.equal(result.mode,'generated');
    assert.deepEqual(session.sources(review,result.refs).map(row=>row.id),['west','east']);
  });
}

test('provider links, terminal controls and invisible formatting never reach the generated answer',async t=>{
  for (const make of [createVision,createAsk]) {
    const {session,respond}=fixture(t,make);
    for (const link of ['https://example.invalid','www.example.invalid','//example.invalid','ftp://example.invalid',
      'mailto:reader@example.invalid','telnet:bbs.example.invalid','[go](/open)','javascript:alert(1)','https：／／example.invalid',
      'data:text/plain,dock','\x1b]8;;abc\x07','\u2066abc','ab\u200Bcd','ab\u2028cd']) {
      const review=session.prepare?await session.prepare('ferry'):session.inspect({kind:'document',text:'East pier'});
      respond('Untrusted '+link,[review.evidence[0].ref]);
      const result=await (session.answer??session.explain)(review,yes);
      assert.equal(result.mode,'fallback',link);
      assert.doesNotMatch(result.answer,/Untrusted/);
    }
  }
});
