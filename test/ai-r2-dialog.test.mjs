import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as turn} from 'node:timers/promises';
import {createAI} from '@lowtolerance/taf/ai';
import {createMemoryStore} from '@lowtolerance/taf/ai/memory';
import {Assistant} from '@lowtolerance/taf/ai/ui';
import {VoiceAssistant} from '@lowtolerance/taf/ai/voice-ui';
import {Screen} from '@lowtolerance/taf/term/screen';
import {decodeCP437} from '@lowtolerance/taf/term/cp437';
import {assertCleanCapture,captureApp} from '@lowtolerance/taf/testing';
import {createElement as h,createView,runView} from '@lowtolerance/taf/ui';

const report='The ferry has just passed the outer harbor lamp.\n'+'quiet tide\n'.repeat(12)+'end of report';
const question=content=>({role:'user',content});
const failure=code=>Object.assign(Error('private failure'),{code});
function open(signal=new AbortController().signal) {
  return createMemoryStore().open({tenant:'test',user:'reader',app:'radio',signal});
}

function panel(t,render) {
  const view=createView(), screen=new Screen(40,14);
  t.after(()=>view.dispose());
  function draw() {
    screen.clear();
    view.draw(screen,render());
    assert.ok([...screen.fg,...screen.bg].every(n=>n>=-1 && n<=15));
    const text=screen.ch.join('');
    assert.match(text,/^[ -~]*$/);
    return text;
  }
  async function key(event) {
    await view.dispatch(typeof event==='string' ? {name:event} : event);
    await turn();
    return draw();
  }
  const type=text=>key({name:'paste',text});
  async function ask(text) {
    await type(text);
    return key('enter');
  }
  draw();
  return {draw,key,type,ask,screen,view};
}

for (const plain of [false,true]) {
  test('Assistant pages by whole words on '+(plain?'plain':'ANSI 16')+' output',async()=>{
    const ai=createAI({enabled:true,memory:open(),provider:async function*(){yield report;}});
    await ai.complete([question('position')]);
    const result=await captureApp(ui=>runView(ui,()=>h(Assistant,{ai})),{
      profile:'ansi',plain,cols:40,rows:14,steps:[{key:'pageup'}]});
    assertCleanCapture(result);
    assert.match(result.text,/PgUp\/PgDn +1\/2[\s\S]*You> position[\s\S]*outer *\r?\n(?:text )?harbor lamp\./);
    const wire=decodeCP437(Buffer.from(result.wireBase64,'base64'));
    assert.doesNotMatch(wire,/\x1b\[[\d;]*(?:38|48);[25];/);
    if (plain) assert.doesNotMatch(wire,/\x1b/);
  });
}

for (const Component of [Assistant,VoiceAssistant]) {
  test(Component.name+' keeps the draft through paging and resize, then sends it once',async t=>{
    const calls=[];
    const ai=createAI({enabled:true,provider:async function*(input){
      calls.push(input);
      yield calls.length===1 ? report : 'done\x1b[3J\u202e';
    }});
    const {ask,type,draw,screen,key}=panel(t,()=>h(Component,{ai}));
    assert.match(await ask('position'),/PgUp\/PgDn.*2\/2.*end of report/);
    await type('second');
    const first=await key('pageup');
    assert.match(first,/1\/2.*You> position.*outer +harbor lamp\..*second/);
    assert.equal(await key('pageup'),first);
    screen.resize(80,25);
    assert.match(draw(),/You> position.*outer harbor lamp\..*end of report.*second/);
    assert.doesNotMatch(draw(),/PgUp/);
    screen.resize(40,14);
    draw();
    assert.match(await key('pagedown'),/2\/2.*end of report.*second/);
    assert.match(await key('enter'),/You> second.*done\?\[3J\?/);
    assert.equal(calls.length,2);
    assert.deepEqual(calls[1].at(-1),question('second'));
  });
}

test('Assistant retracts interrupted text, explains the loss and never replays it',async t=>{
  let fail;
  const calls=[], memory=open();
  const ai=createAI({enabled:true,memory,provider:async function*(input){
    calls.push(input);
    if (calls.length===1) {
      yield 'provisional';
      await new Promise(resolve=>{fail=resolve;});
      throw failure('AI_TRUNCATED');
    }
    if (calls.length===2) throw failure('AI_INCOMPLETE');
    yield 'accepted';
  }});
  const {draw,ask}=panel(t,()=>h(Assistant,{ai}));
  assert.match(await ask('first'),/provisional.*Streaming/);
  fail();
  await turn();
  assert.match(draw(),/Incomplete reply discarded/);
  assert.doesNotMatch(draw(),/first|provisional|private/);
  assert.match(await ask('second'),/Incomplete reply discarded/);
  assert.deepEqual(memory.read().messages,[]);
  assert.match(await ask('third'),/AI> accepted/);
  assert.deepEqual(calls[2],[question('third')]);
  assert.equal(memory.read().messages.length,2);
});

for (const remember of [false,true]) {
  test('F4 handles one failed question locally and isolates it from '+(remember?'memory':'model history'),async t=>{
    const calls=[],local=[],memory=remember ? open() : undefined;
    memory?.remember('private note');
    const ai=createAI({enabled:true,memory,provider:async function*(input){
      calls.push(input);
      if (calls.length===2) {
        yield 'unfinished';
        throw failure('AI_TRUNCATED');
      }
      yield 'model answer';
    }});
    const {ask,key,view}=panel(t,()=>h(VoiceAssistant,{ai,reply:input=>{
      local.push(input);
      return 'lighthouse';
    }}));
    await ask('first');
    const failed=await ask('position');
    assert.match(failed,/Incomplete reply.*F4 Local reply.*position/);
    assert.doesNotMatch(failed,/unfinished|private/);
    await key({name:'f4',ctrl:true});
    await key({name:'f4',repeat:true});
    assert.deepEqual(local,[]);
    await view.dispatch({name:'f4'});
    await view.dispatch({name:'f4'});
    const recovered=await key('enter');
    assert.match(recovered,/You> position.*Local> lighthouse/);
    assert.doesNotMatch(recovered,/F4 Local/);
    assert.deepEqual(local,[[question('position')]]);
    assert.equal(calls.length,2);
    assert.match(await ask('next'),/You> next.*Desk> model answer/);
    assert.equal(calls[2].length,3);
    assert.doesNotMatch(JSON.stringify(calls[2]),/position|lighthouse|unfinished/);
    if (remember) assert.deepEqual(memory.read().messages.map(m=>m.content),['first','model answer','next','model answer']);
  });
}

test('No F4 dispatch after editing even in one paint batch, cancellation, or logout',async t=>{
  const lease=new AbortController(),memory=open(lease.signal);
  let count=0,fallback=0,finish;
  const ai=createAI({enabled:true,memory,provider:async function*(){
    if (++count===2) await new Promise(()=>{});
    throw Error();
  }});
  const {ask,draw,view,key}=panel(t,()=>h(VoiceAssistant,{ai,reply:()=>{
    fallback++;
    return new Promise(resolve=>{finish=resolve;});
  }}));
  assert.match(await ask('position'),/F4 Local/);
  await view.dispatch({name:'paste',text:' now'});
  assert.doesNotMatch(await key('f4'),/F4 Local/);
  await key('enter');
  assert.match(await key('escape'),/Cancelled.*position now/);
  await key('f4');
  assert.equal(fallback,0);
  assert.match(await key('enter'),/F4 Local/);
  await key('f4');
  await key('f4');
  assert.equal(fallback,1);
  lease.abort();
  finish('late text');
  await turn();
  assert.match(draw(),/Session ended/);
  assert.doesNotMatch(draw(),/position|late text/);
});

test('Authorization, cancellation, agent failures and memory conflicts cannot trigger a local reply',async t=>{
  let count=0;
  const memory=open();
  const ai=createAI({enabled:true,memory,provider:async function*(){
    if (++count===1) throw failure('AGENT_DENIED');
    if (count===2) throw new DOMException('stop','AbortError');
    if (count===3) throw failure('AI_STOPPED');
    if (count===4) {
      memory.remember('revision changed');
      yield 'stale';
    } else throw Error();
  }});
  let service=ai, local=0;
  const {ask,draw,key}=panel(t,()=>h(VoiceAssistant,{ai:service,reply:()=>++local}));
  await ask('test');
  for (let i=0;i<4;i++) {
    if (i) await key('enter');
    assert.doesNotMatch(draw(),/F4 Local|stale/);
    await key('f4');
  }
  assert.deepEqual(memory.read().messages,[]);
  service={...ai,signal:new AbortController().signal};
  draw();
  assert.doesNotMatch(await ask('new'),/F4 Local/);
  await key('f4');
  assert.equal(local,0);
});
