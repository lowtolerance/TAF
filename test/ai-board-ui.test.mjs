import test from 'node:test';
import assert from 'node:assert/strict';
import {createInvocation} from '@lowtolerance/taf/host';
import {runBoard} from '@lowtolerance/taf/ai/board-ui';
import {decodeCP437} from '@lowtolerance/taf/term/cp437';
import {captureApp,assertAccessible,assertCleanCapture} from '@lowtolerance/taf/testing';
import {runDemo} from '../examples/ai-board/app.js';

async function capture(keys=[],config={},app=ui=>runDemo(ui)) {
  const result=await captureApp(app,{profile:'ansi',cols:40,rows:14,reducedMotion:true,
    ...config,steps:keys.map(key=>typeof key==='string'?{key}:key)});
  assertCleanCapture(result);
  assertAccessible(result);
  return result;
}
function fixture(options) {
  return async ui=>{
    const host=createInvocation({tenant:'bay',app:'board',user:'guest',generation:1});
    try {
      return await runBoard(ui,{identity:host.identity,
        items:[{id:'app1',kind:'app',title:'Beacon',summary:'Sail by night.'}],
        authorize:()=>true,enabled:true,...options});
    } finally { host.dispose(); }
  };
}

for (const [profile,plain] of [['ansi',false],['web',false],['ansi',true]]) {
  test('Daybreak is readable with AI off on '+(plain?'plain text':profile),async()=>{
    const wide=await capture([],{profile,plain,cols:80,rows:25});
    assert.match(wide.text,/DAYBREAK/);
    assert.match(wide.text,/AI OFF/);
    assert.match(wide.text,/Morning ferry/);
    assertAccessible(wide,{labels:['Selected','Morning ferry moves to Pier 6']});
    if (plain) assert.doesNotMatch(wide.text,/[▄▀█]/);
    else if (profile==='ansi') {
      const wire=decodeCP437(Buffer.from(wide.wireBase64,'base64'));
      assert.match(wire,/[▄▀]/);
      assert.doesNotMatch(wire,/\x1b\[[\d;]*(?:38|48);[25];/);
    }
    const compact=await capture([{resize:[40,14]},'/',{text:'ferry'},'enter','down'],{profile,plain,cols:80,rows:25});
    assert.match(compact.text,/SEARCH RESULTS/);
    assert.match(compact.text,/Sunday radio swap/);
    assertAccessible(compact,{labels:['Selected','Sunday radio swap']});
    const open=await capture(['/',{text:'ferry'},'enter','down','enter','f3','enter'],{profile,plain});
    assert.equal(open.result,'swap');
    assert.doesNotMatch(open.text,/F3 AI|REVIEW/);
  });
}

test('no matches cannot open, empty search restores the briefing and Esc leaves without selection',async()=>{
  const none=['/',{text:'zzz'},'backspace','enter','enter'];
  const result=await capture(none);
  assert.match(result.text,/No matches/);
  assert.equal(result.exited,false);
  const restored=await capture([...none,'/','enter','pagedown','enter','escape']);
  assert.match(restored.text,/YOUR BRIEFING/);
  assert.match(restored.text,/> FILE +LIGHTS/);
  assert.equal((await capture(['/','x','escape','enter','escape','escape'])).result,null);
  const small=await capture([{resize:[32,10]},'enter']);
  assert.match(small.text,/Resize to 40x14/);
});

test('only Y on the final review page sends evidence and the answer cannot select an ID',async()=>{
  const calls=[];
  const app=fixture({items:[{id:'long',kind:'file',title:'Log',summary:'x'.repeat(350)+'End of text'}],
    async *provider(messages) {calls.push(messages);yield '{"answer":"Open app1","refs":["L3"]}';}});
  const first=['enter','f3','y'];
  const review=await capture(first,{},app);
  assert.match(review.text,/REVIEW +1 \/ 2/);
  assert.match(review.text,/PgDn Next/);
  assert.equal(calls.length,0);
  const last=[...first,'pagedown','ctrl-y','enter'];
  const ready=await capture(last,{},app);
  assert.match(ready.text,/L3/);
  assert.match(ready.text,/End\s+of text/);
  assert.match(ready.text,/Y Send/);
  assert.equal(calls.length,0);
  const cancelled=await capture([...last,{resize:[80,25]},'y'],{},app);
  assert.match(cancelled.text,/Cancelled/);
  assert.equal(calls.length,0);
  const answer=await capture([...last,'Y','enter'],{},app);
  assert.match(answer.text,/Model \/ L3/);
  assert.match(answer.text,/Open app1/);
  assert.equal(answer.exited,false);
  assert.equal(calls.length,1);
});

test('review cancellation and malformed replies preserve local details and keyboard control',async()=>{
  let calls=0;
  const app=fixture({async *provider(){calls++;yield '{"open":"app1"}';}});
  const decline=await capture(['enter','f3','n'],{},app);
  assert.match(decline.text,/Cancelled/);
  assert.equal(calls,0);
  const fallback=await capture(['enter','f3','y'],{},app);
  assert.match(fallback.text,/Model unavailable/);
  assert.match(fallback.text,/Sail by night/);
  assert.equal(calls,1);
  assert.equal(fallback.exited,false);
});

test('Esc cancels a blocked turn and returns to the same local record',async()=>{
  let active;
  const app=fixture({async *provider(_,{signal}){
    active=signal;
    await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
  }});
  const result=await capture(['enter','f3','y','escape','enter'],{},app);
  assert.equal(active.aborted,true);
  assert.equal(result.result,'app1');
  assert.match(result.text,/Cancelled/);
});

test('grant loss exits asynchronously and discards the model reply',async()=>{
  const grant=new AbortController();
  const app=fixture({grant:grant.signal,async *provider(){
    queueMicrotask(()=>grant.abort());
    yield '{"answer":"Hidden after revocation","refs":["L1"]}';
  }});
  const result=await capture(['enter','f3','y'],{},app);
  assert.equal(result.result,null);
  assert.doesNotMatch(result.text,/Hidden after revocation/);
});
