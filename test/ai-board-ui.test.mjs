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

for (const [profile,plain] of [['ansi',false],['web',false],['ansi',true]]) {
  test('A13 compares the current search offline and opens only an inspected source on '+(plain?'plain':profile),async()=>{
    const config={profile,plain};
    const search=['/',{text:'ferry'},'enter','c'];
    const panel=await capture(search,config);
    assert.match(panel.text,/COMPARE/);
    assert.match(panel.text,/S1 +POST/);
    assert.match(panel.text,/S2 +EVENT/);
    assert.doesNotMatch(panel.text,/F3 AI/);
    const details=await capture([...search,'2'],config);
    assert.match(details.text,/SOURCE S2/);
    assert.match(details.text,/Sunday radio swap/);
    assert.equal(details.exited,false);
    const opened=await capture([...search,'2','escape','1','enter'],config);
    assert.equal(opened.result,'tide-42');
  });
}

test('marks respect selection order, capacity and the current search',async()=>{
  const keys=['m','down','down','m','down','m','down','m'];
  const full=await capture(keys);
  assert.match(full.text,/Three marked/);
  const selected=await capture([...keys,'c','2','enter']);
  assert.equal(selected.result,'tower');
  const one=await capture(['m','c']);
  assert.match(one.text,/at least two/);
  const empty=await capture([...keys,'/',{text:'nothing'},'enter','c']);
  assert.match(empty.text,/No matches/);
  assert.doesNotMatch(empty.text,/Beacon keeper/);
  const two=await capture(['m','down','m','home','m','down','down','m','c','1','enter']);
  assert.equal(two.result,'jam');
});

test('comparison reviews every page, never sends search terms, and requires a caller to follow a source',async()=>{
  const calls=[];
  const items=['one','two','three'].map((id,i)=>({id,kind:'help',title:'Tips '+i,summary:'x'.repeat(80)+i}));
  const app=fixture({items,async *provider(messages){
    calls.push(messages);
    yield '{"answer":"Try S2 first.","refs":["S2"]}';
  }});
  const open=['/',{text:'TIPs'},'enter','m','down','m','c','f3'];
  const initial=await capture([...open,'y'],{},app);
  assert.match(initial.text,/REVIEW +1 \/ 2/);
  const declined=await capture([...open,'pagedown','n'],{},app);
  assert.match(declined.text,/Cancelled/);
  const resized=await capture([...open,'pagedown',{resize:[80,25]},'y'],{},app);
  assert.match(resized.text,/Cancelled/);
  assert.equal(calls.length,0);
  const answer=await capture([...open,'pagedown','Y','enter'],{},app);
  assert.equal(answer.exited,false);
  assert.match(answer.text,/AI COMPARISON/);
  assert.match(answer.text,/Try S2 first/);
  assert.equal(calls.length,1);
  assert.doesNotMatch(JSON.stringify(calls[0]),/TIPs|Tips 2/);
  const selected=await capture([...open,'pagedown','y','1','enter'],{},app);
  assert.equal(selected.result,'one');
});

test('A13 falls back to local entries after a bad citation or cancelled request',async()=>{
  const items=['first','second'].map(id=>({id,kind:'help',title:id,summary:'Help'}));
  const fallback=fixture({items,async *provider(){yield '{"answer":"Use S3","refs":["S3"]}';}});
  const local=await capture(['c','f3','y'],{},fallback);
  assert.match(local.text,/Model unavailable/);
  assert.match(local.text,/S2 +HELP/);
  assert.doesNotMatch(local.text,/Use S3/);
  let request;
  const blocked=fixture({items,async *provider(_,{signal}){
    request=signal;
    await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
  }});
  const result=await capture(['c','f3','y','escape','2','enter'],{},blocked);
  assert.equal(request.aborted,true);
  assert.equal(result.result,'second');
});

const question=['?',{text:'When is the radio swap?'},'enter'];
for (const [profile,plain] of [['ansi',false],['web',false],['ansi',true]]) {
  test('A14 shows matching originals without AI on '+(plain?'plain':profile),async()=>{
    const config={profile,plain};
    const drafting=await capture(['?',{text:'When is the radio'}],config);
    assert.match(drafting.text,/ASK DAYBREAK/);
    assert.match(drafting.text,/When is the radio_/);
    const answer=await capture([...question,'f3','y'],config);
    assert.match(answer.text,/LOCAL SOURCES/);
    assert.match(answer.text,/Sunday radio swap/);
    assert.match(answer.text,/09:00/);
    // Plain mode appends a transcript, including the earlier briefing.
    assert.doesNotMatch(answer.text.slice(answer.text.lastIndexOf('LOCAL SOURCES')),/F3 AI|Gallery picks|REVIEW/);
    if (profile==='ansi' && !plain)
      assert.doesNotMatch(decodeCP437(Buffer.from(answer.wireBase64,'base64')),/\x1b\[[\d;]*(?:38|48);[25];/);
    assert.equal((await capture([...question,'1','escape','1','enter'],config)).result,'swap');
    const prior=['/',{text:'beacon'},'enter'];
    const back=await capture([...prior,...question,'escape'],config);
    assert.match(back.text,/SEARCH RESULTS/);
    assert.match(back.text,/Beacon keeper/);
    assert.doesNotMatch(back.text.slice(back.text.lastIndexOf('SEARCH RESULTS')),/radio swap/);
  });
}

test('A14 retains the question to edit when it finds nothing and clips new input at 80 characters',async()=>{
  const blank=await capture(['?','enter']);
  assert.match(blank.text,/Type a question/);
  const empty=await capture(['?',{text:'xyz'},'enter']);
  assert.match(empty.text,/No matches/);
  const edit=await capture(['?',{text:'xyz'},'enter','backspace','backspace','backspace',{text:'ferry'},'enter','2','enter']);
  assert.equal(edit.result,'swap');
  const long=await capture(['?',{text:'x'.repeat(79)+'ab'}]);
  assert.match(long.text,/80 \/ 80/);
  assert.match(long.text,/xa_/);
  assert.doesNotMatch(long.text,/ab_/);
});

const askKeys=['?',{text:'What is Beacon?'},'enter'];
test('existing explanation permission does not opt callers into sending questions',async()=>{
  let calls=0;
  const app=fixture({async *provider(){calls++;}});
  const result=await capture([...askKeys,'f3','y','enter'],{},app);
  assert.equal(calls,0);
  assert.match(result.text,/Sail by night/);
  assert.doesNotMatch(result.text,/F3 AI|REVIEW/);
  assert.equal(result.exited,false);
});

test('A14 reviews caller text plus the matching source before a single approved request',async()=>{
  const calls=[];
  const app=fixture({allowQuestionText:true,async *provider(messages){
    calls.push(messages);
    yield '{"answer":"A night sailing game (S1).","refs":["S1"]}';
  }});
  const open=[...askKeys,'f3'];
  const preview=await capture(open,{},app);
  assert.match(preview.text,/Q +"What is Beacon\?"/);
  assert.match(preview.text,/S1 +"app \/ Beacon \/ Sail by night\."/);
  for (const decline of [['n'],['escape'],[{resize:[80,25]},'y']]) {
    const cancelled=await capture([...open,...decline],{},app);
    assert.match(cancelled.text,/Cancelled/);
  }
  assert.equal(calls.length,0);
  const panel=await capture([...open,'n','f3','y','enter'],{},app);
  assert.match(panel.text,/night sailing game/);
  assert.equal(panel.exited,false);
  assert.equal(calls.length,1);
  assert.deepEqual(JSON.parse(calls[0][1].content),{question:'What is Beacon?',
    evidence:[{ref:'S1',text:'app / Beacon / Sail by night.'}]});
  assert.equal((await capture([...open,'y','1','enter'],{},app)).result,'app1');
});

test('A14 requires the last page and retains sources after a bad citation or an abort',async()=>{
  let calls=0;
  const app=fixture({allowQuestionText:true,items:[{id:'b',kind:'app',title:'Beacon',summary:'m'.repeat(353)}],
    async *provider(){calls++;yield '{"answer":"Hidden S2","refs":["S2"]}';}});
  const open=[...askKeys,'f3'];
  const partial=await capture([...open,'y'],{},app);
  assert.match(partial.text,/PgDn Next/);
  assert.equal(calls,0);
  const bad=await capture([...open,'pagedown','pagedown','y'],{},app);
  assert.equal(calls,1);
  assert.doesNotMatch(bad.text,/Hidden/);
  assert.match(bad.text,/Model unavailable/);
  let pending;
  const slow=fixture({allowQuestionText:true,async *provider(_,{signal}) {
    pending=signal;
    await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
  }});
  const aborted=await capture([...open,'y','escape','1','enter'],{},slow);
  assert.ok(pending.aborted);
  assert.equal(aborted.result,'app1');
});

test('A14 hides a withdrawn source and refuses to follow it after dispatch',async()=>{
  let granted=true;
  const app=fixture({allowQuestionText:true,authorize:()=>granted,async *provider(){
    granted=false;
    yield '{"answer":"Secret answer","refs":["S1"]}';
  }});
  const withdrawn=await capture([...askKeys,'f3','y','1','enter'],{},app);
  assert.doesNotMatch(withdrawn.text,/Secret answer|Sail by night/);
  assert.equal(withdrawn.exited,false);
});
