import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as turn} from 'node:timers/promises';
import {createAI} from '@lowtolerance/taf/ai';
import {createVoice} from '@lowtolerance/taf/ai/voice';
import {VoiceAssistant} from '@lowtolerance/taf/ai/voice-ui';
import {createInvocation} from '@lowtolerance/taf/host';
import {Screen} from '@lowtolerance/taf/term/screen';
import {createView,createElement as h} from '@lowtolerance/taf/ui';
import {createDemo} from '../examples/ai-voice/app.js';

function render(t,tree,cols=40,rows=14) {
  const screen=new Screen(cols,rows);
  const view=createView();
  t.after(()=>view.dispose());
  function draw() {
    screen.clear();
    view.draw(screen,tree());
    assert.ok([...screen.fg,...screen.bg].every(n=>n>=-1 && n<=15));
    const text=screen.ch.join('');
    assert.match(text,/^[ -~]*$/);
    return text;
  }
  async function key(name) {
    await view.dispatch(name.length===1 ? {name:'char',ch:name} : {name});
    await turn();
    return draw();
  }
  async function type(s) {
    for (const ch of s) await key(ch);
    return draw();
  }
  draw();
  return {view,key,draw,type};
}

function caller(t,user='one') {
  const host=createInvocation({tenant:'test',app:'radio',user,generation:1});
  t.after(host.dispose);
  return host;
}

for (const [cols,rows] of [[40,14],[80,25]]) {
  test('Channel 8 plays the full keyboard conversation with AI and voice off at '+cols+'x'+rows,async t=>{
    const demo=createDemo();
    t.after(demo.dispose);
    const {draw,key,type}=render(t,demo.render,cols,rows);
    assert.match(draw(),/CHANNEL 8.*KEYBOARD.*OFFLINE STORY/);
    assert.doesNotMatch(draw(),/F2 Mic|F3 Read/);
    await type('position');
    assert.match(await key('enter'),/east of the reef/);
    await type('two flashes');
    assert.match(await key('enter'),/Two flashes!/);
    await type('follow the beacon');
    assert.match(await key('enter'),/All lines fast/);
  });
  test('ANSI 16 voice drafts require review, can be edited and read aloud on demand at '+cols+'x'+rows,async t=>{
    const said=[],requests=[];
    const ai=createAI({enabled:true,provider:async function*(messages){
      requests.push(messages);
      yield 'Fog\non the water.';
    }});
    let count=0;
    const demo=createDemo({ai,mode:'FIXTURE',bindings:{
      recognize:async()=>{ count++;return 'clou'; },
      speak:async text=>{said.push(text);}
    }});
    t.after(demo.dispose);
    const {draw,key,type}=render(t,demo.render,cols,rows);
    assert.match(draw(),/F2 Mic.*F3 Read.*Enter Send.*Esc Clear/);
    await key('f3');
    assert.match(await key('f2'),/Review or edit.*clou/);
    await key('f2');
    assert.equal(count,1);
    assert.deepEqual(requests,[]);
    await type('dy');
    assert.match(await key('enter'),/You> cloudy.*Iva> Fog.*on the water/);
    assert.deepEqual(requests,[[{role:'user',content:'cloudy'}]]);
    assert.deepEqual(said,[]);
    await key('f3');
    assert.deepEqual(said,['Fog on the water.']);
    await key('f2');
    await key('escape');
    await key('enter');
    assert.equal(requests.length,1);
  });
}

test('Esc stops listening and speaking, failed devices leave the text path usable',async t=>{
  const {identity}=caller(t);
  let delayed,recording,playing;
  const voice=createVoice({enabled:true,identity,
    recognize:({signal})=>{
      if (recording) throw Error('private recording');
      recording=signal;
      return new Promise(resolve=>{ delayed=resolve; });
    },
    speak:async(text,{signal})=>{playing=signal;await new Promise(()=>{});}
  });
  const {draw,key,type}=render(t,()=>h(VoiceAssistant,{voice,reply:()=> 'Howdy'}));
  assert.match(await key('f2'),/Listening.*Esc Cancel/);
  await key('enter');
  await key('escape');
  assert.equal(recording.aborted,true);
  delayed('discarded');
  await turn();
  assert.doesNotMatch(draw(),/discarded/);
  assert.match(await key('f2'),/No transcript/);
  await type('hi');
  assert.match(await key('enter'),/Desk> Howdy/);
  assert.match(await key('f3'),/Reading aloud/);
  await key('escape');
  assert.equal(playing.aborted,true);
  assert.match(draw(),/Howdy.*Cancelled/);
});

test('withdrawing audio keeps typing enabled and a caller change drops captions and pending requests',async t=>{
  const a=caller(t), b=caller(t,'two'), grant=new AbortController();
  let mic,job,late;
  let voice=createVoice({enabled:true,identity:a.identity,grant:grant.signal,
    recognize:async({signal})=>{mic=signal;await new Promise(()=>{});}});
  const reply=async(messages,{signal})=>{
    if (messages.length===1) return 'A private line';
    job=signal;
    return new Promise(resolve=>{late=resolve;});
  };
  const {draw,key,type}=render(t,()=>h(VoiceAssistant,{voice,reply}));
  await key('f2');
  grant.abort();
  assert.equal(mic.aborted,true);
  assert.doesNotMatch(draw(),/F2 Mic/);
  await type('private');
  assert.match(await key('enter'),/A private line/);
  await type('pending');
  await key('enter');
  voice=createVoice({identity:b.identity});
  assert.doesNotMatch(draw(),/private|pending/);
  assert.equal(job.aborted,true);
  late('leaked');
  await turn();
  assert.doesNotMatch(draw(),/leaked/);
  b.dispose();
  assert.match(draw(),/Session ended/);
});

test('raw paste and Enter in the same paint batch cannot send hidden direction controls',async t=>{
  let sent;
  const {view,key}=render(t,()=>h(VoiceAssistant,{reply:messages=>{sent=messages[0].content;return 'OK';}}));
  await view.dispatch({name:'paste',text:'yes\u202eno'});
  await key('enter');
  assert.equal(sent,'yes?no');
});

test('a cancelled or failed reply leaves the draft, omits failed turns and never auto-plays',async t=>{
  const history=[];
  const ai=createAI({enabled:true,provider:async function*(messages){
    history.push(messages);
    if (history.length===1) await new Promise(()=>{});
    if (history.length===2) throw Error('private');
    yield 'Ready';
  }});
  const {key,type}=render(t,()=>h(VoiceAssistant,{ai}));
  await type('try');
  assert.match(await key('enter'),/Waiting for reply/);
  assert.match(await key('escape'),/Cancelled.*try/);
  assert.match(await key('enter'),/No reply.*try/);
  assert.match(await key('enter'),/Desk> Ready/);
  assert.deepEqual(history.map(h=>h.length),[1,1,1]);
});

test('narrow captions wrap words and expose earlier pages without altering the draft',async t=>{
  const long='The ferry has just passed the outer harbor lamp.\n'+'quiet tide\n'.repeat(12)+'end of report';
  const {key,type}=render(t,()=>h(VoiceAssistant,{reply:()=>long}));
  await type('position');
  const recent=await key('enter');
  assert.match(recent,/PgUp\/PgDn.*2\/2.*end of report/);
  await type('draft');
  const first=await key('pageup');
  assert.match(first,/1\/2.*You> position.*outer +harbor lamp\..*draft/);
  assert.equal(await key('pageup'),first);
  assert.match(await key('pagedown'),/2\/2.*end of report.*draft/);
});
