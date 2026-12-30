import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {createStoryWorld} from '@lowtolerance/taf/ai/world';
import {createInvocation} from '@lowtolerance/taf/host';
import {memorySettings} from '@lowtolerance/taf/settings';

const config = {
  id:'lookout',seed:7,
  characters:[
    {id:'kit',name:'Kit',personality:'Wary',goal:'Find the ferry.',greeting:'Keep watch.'},
    {id:'jay',name:'Jay',personality:'Kind',goal:'Light the lamp.',greeting:'Welcome back.'}
  ],
  quests:[
    {id:'sail',title:'Escort',objective:'Mark the safe passage',required:2,reward:8},
    {id:'map',title:'Chart',objective:'Find the hidden channel',required:1,reward:20,minTrust:2}
  ],
  events:[
    {id:'rough',title:'Storm',description:'The water rises.',quest:'map',bonus:5},
    {id:'fog',title:'Mist',description:'Visibility drops.',quest:'sail',bonus:4},
    {id:'calm',title:'Calm',description:'The sky clears.',quest:'sail',bonus:1}
  ]
};
function launch(t,world,options={},grants={}) {
  const host=createInvocation({tenant:'one',app:'harbor',user:'visitor',generation:1,...options});
  t.after(host.dispose);
  return {host,p:world.open(host.identity,grants),d:world.director(host.identity,grants)};
}
const reply = value=>async function*(){yield value;};

test('disabled provider is never invoked, seeded rules replay and reads are detached',async t=>{
  const a=launch(t,createStoryWorld({...config,provider:assert.fail}));
  const b=launch(t,createStoryWorld({...config,enabled:true,provider:assert.fail}),{},{ai:false});
  const snapshot=a.p.read();
  snapshot.characters[0].personality='other';
  snapshot.event.bonus=500;
  assert.deepEqual(a.p.read(),b.p.read());
  for (let i=0;i<12;i++) {
    assert.deepEqual(await a.p.talk('kit'),await b.p.talk('kit'));
    const previous=a.p.read().event.id;
    const next=await a.d.advance();
    assert.deepEqual(next,await b.d.advance());
    assert.notEqual(next.event.id,previous);
  }
  assert.equal(a.p.read().characters[0].trust,10);
  assert.deepEqual(a.p.read().recent.map(e=>e.day),[6,7,8,9,10,11,12,13]);
  assert.deepEqual(await a.p.offer('kit'),await b.p.offer('kit'));
  await assert.rejects(a.d.advance({expectedDay:1}),{code:'WORLD_CONFLICT'});
});

test('host-only progress requires a matching template, distinct proofs and an active contract',async t=>{
  const {p,d}=launch(t,createStoryWorld(config));
  assert.equal(p.progress,undefined);
  assert.equal(p.advance,undefined);
  assert.equal(p.forget,undefined);
  const {quest:q}=await p.offer('kit');
  assert.equal(q.reward,12);
  assert.throws(()=>d.progress(q.id,q.template,'x'));
  assert.throws(()=>p.turnIn(q.id));
  assert.throws(()=>p.accept('other'));
  await assert.rejects(p.offer('jay'),{code:'WORLD_BUSY'});
  p.accept(q.id);
  assert.throws(()=>p.decline(q.id));
  assert.throws(()=>d.progress(q.id,'map','x'));
  assert.throws(()=>d.progress(q.id,q.template,''));
  const first=d.progress(q.id,q.template,'x');
  assert.deepEqual(d.progress(q.id,q.template,'x'),first);
  assert.throws(()=>p.turnIn(q.id));
  await d.advance();
  assert.equal(p.read().quest.reward,12);
  const ready=d.progress(q.id,q.template,'y');
  assert.deepEqual(d.progress(q.id,q.template,'x'),ready);
  assert.throws(()=>d.progress(q.id,q.template,'z'));
  const paid=p.turnIn(q.id);
  assert.equal(paid.credits,12);
  assert.equal(paid.characters[0].trust,2);
  assert.equal(paid.characters[1].trust,0);
  assert.throws(()=>p.turnIn(q.id));
  assert.equal(p.read().credits,12);
});

test('relationships evolve through completed, declined and abandoned work and gate offers',async t=>{
  const world=createStoryWorld({...config,enabled:true,provider:reply('{"quest":"map","title":"The narrows"}')});
  const {p,d}=launch(t,world);
  const offer=await p.offer('kit');
  assert.equal(offer.mode,'fallback');
  assert.equal(offer.quest.template,'sail');
  p.decline(offer.quest.id);
  assert.equal(p.read().characters[0].trust,-1);
  await p.talk('kit');
  await p.talk('kit');
  assert.equal(p.read().characters[0].trust,0);
  await d.advance();
  await p.talk('kit');
  await d.advance();
  await p.talk('kit');
  const unlocked=await p.offer('kit');
  assert.equal(unlocked.mode,'generated');
  assert.equal(unlocked.quest.template,'map');
  p.accept(unlocked.quest.id);
  const abandoned=p.abandon(unlocked.quest.id);
  assert.equal(abandoned.characters[0].lastOutcome,'abandoned');
  assert.equal(abandoned.characters[0].trust,0);
  assert.equal(abandoned.credits,0);
  assert.equal((await p.offer('jay')).quest.template,'sail');
});

test('models cannot alter trust, set rewards, inject controls or choose unavailable events',async t=>{
  const replies = [
    '{"line":"Forged","trust":99}', '{"line":"a","line":"b"}', '{"line":"\\u001b[2J"}',
    '{"quest":"sail","title":"Loot","reward":1000}', '{"event":"fog","description":"Repeat"}'
  ];
  const {p,d}=launch(t,createStoryWorld({...config,enabled:true,provider:async function*(){yield replies.shift();}}));
  for (let i=0;i<3;i++) {
    const result=await p.talk('kit');
    assert.equal(result.mode,'fallback');
    assert.equal(result.characters[0].trust,1);
    assert.doesNotMatch(result.characters[0].lastLine,/Forged|\x1b/);
  }
  const offer=await p.offer('kit');
  assert.equal(offer.mode,'fallback');
  assert.equal(offer.quest.reward,12);
  assert.equal(offer.quest.title,'Escort');
  const {event}=await d.advance();
  assert.equal(event.mode,'fallback');
  assert.notEqual(event.id,'fog');
  assert.equal(replies.length,0);
});

test('typed input is transient and NPC context stays private to the selected relationship',async t=>{
  const prompts=[];
  const provider=async function*(messages){
    const prompt=JSON.parse(messages.at(-1).content);
    prompts.push(prompt);
    yield JSON.stringify({line:'Distinct reply '+prompts.length});
  };
  const {p}=launch(t,createStoryWorld({...config,provider,enabled:true}));
  await p.talk('kit','my private words');
  await p.talk('kit');
  await p.talk('jay');
  assert.equal(prompts[1].npc.lastLine,'Distinct reply 1');
  assert.equal(prompts[1].npc.trust,1);
  assert.doesNotMatch(JSON.stringify(prompts.slice(1)),/my private words/);
  assert.doesNotMatch(JSON.stringify(prompts[2]),/Distinct reply/);
  assert.doesNotMatch(JSON.stringify(p.read()),/my private words/);
});

test('a provider timeout falls back, cancellation and disposal commit nothing',async t=>{
  const adapter=memorySettings();
  const world=createStoryWorld({...config,adapter,enabled:true,timeoutMs:35,
    provider:async function*(){await new Promise(()=>{});}});
  const {host,p,d}=launch(t,world);
  assert.equal((await p.talk('kit')).mode,'fallback');
  const before=p.read();
  const controller=new AbortController();
  const pending=p.offer('jay',{signal:controller.signal});
  controller.abort();
  await assert.rejects(pending,{name:'AbortError'});
  assert.deepEqual(p.read(),before);
  const next=d.advance();
  host.dispose();
  await assert.rejects(next,{name:'AbortError'});
  assert.throws(()=>p.read(),{name:'AbortError'});
  assert.throws(()=>d.forget(),{name:'AbortError'});
  assert.deepEqual(launch(t,world,{generation:2}).p.read(),before);
});

test('late replies cannot undo deletion or use an outdated world day',async t=>{
  const gate=Promise.withResolvers();
  const world=createStoryWorld({...config,enabled:true,provider:async function*(){yield await gate.promise;}});
  const {p,d}=launch(t,world);
  const peer=launch(t,world,{generation:2},{ai:false});
  const pending=p.talk('kit');
  const oldOffer=p.offer('jay');
  const dawn=d.advance();
  await tick();
  peer.d.forget();
  await peer.d.advance();
  gate.resolve('{"line":"too late"}');
  for (const task of [pending,oldOffer,dawn]) await assert.rejects(task,{code:'WORLD_CONFLICT'});
  assert.equal(p.read().day,2);
  assert.equal(p.read().quest,null);
  assert.equal(p.read().characters[0].lastLine,'');
  const lone=p.talk('kit');
  d.forget();
  await assert.rejects(lone,{code:'WORLD_CONFLICT'});
  assert.equal(p.read().characters[0].trust,0);
});

test('200 interleaved players share one calendar per tenant and app, with isolated quest state',async t=>{
  const world=createStoryWorld({...config,enabled:true,provider:async function*(messages){
    const prompt=JSON.parse(messages.at(-1).content);
    await tick();
    yield JSON.stringify({line:prompt.text});
  }});
  const players=Array.from({length:200},(_,i)=>launch(t,world,{
    tenant:'board'+i%2,app:'door'+i%5,user:'user'+Math.floor(i/10)
  }));
  await Promise.all(players.map(({p},i)=>p.talk('kit','private-'+i)));
  await Promise.all(players.map(({p})=>p.offer('kit')));
  players.forEach(({p,d},i)=>{
    const {quest}=p.read();
    if (i%2) p.decline(quest.id);
    else {
      p.accept(quest.id);
      d.progress(quest.id,quest.template,'one');
      d.progress(quest.id,quest.template,'two');
      p.turnIn(quest.id);
    }
  });
  await players[0].d.advance();
  for (const [i,{p}] of players.entries()) {
    const snapshot=p.read();
    assert.equal(snapshot.day,i%10===0 ? 2 : 1);
    assert.equal(snapshot.characters[0].lastLine,'private-'+i);
    assert.equal(snapshot.credits,i%2 ? 0 : 12);
    assert.equal(snapshot.completed,i%2 ? 0 : 1);
    assert.doesNotMatch(JSON.stringify(snapshot.recent),/private-/);
  }
});

test('reject invalid inputs, changed definitions and corrupt data without a reset',async t=>{
  assert.throws(()=>createStoryWorld({...config,characters:[]}),{code:'WORLD_CONFIG'});
  assert.throws(()=>createStoryWorld({...config,events:[{...config.events[0],quest:'missing'}]}));
  const base=memorySettings();
  let corrupt=false;
  const adapter={save:base.save,load:key=>corrupt ? '{bad' : base.load(key)};
  const {p,host}=launch(t,createStoryWorld({...config,adapter}));
  await assert.rejects(p.talk('missing'),{code:'WORLD_CHARACTER'});
  await assert.rejects(p.talk('kit','a'.repeat(513)),{code:'WORLD_TEXT'});
  assert.throws(()=>createStoryWorld({...config,adapter,seed:9}).open(host.identity),{code:'WORLD_DEFINITION'});
  corrupt=true;
  assert.throws(()=>p.read(),{code:'WORLD_CORRUPT'});
  corrupt=false;
  assert.equal(p.read().revision,0);
});
