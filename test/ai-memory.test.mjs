import test from 'node:test';
import assert from 'node:assert/strict';
import {createInvocation} from '@lowtolerance/taf/host';
import {memorySettings} from '@lowtolerance/taf/settings';
import {createMemoryStore} from '@lowtolerance/taf/ai/memory';
import {createAI} from '@lowtolerance/taf/ai';

const principal = {tenant:'alpha',app:'help',user:'guest1',generation:1};
const identity = {...principal,signal:new AbortController().signal};
const ask = (content='hello') => [{role:'user',content}];
function service(memory,calls=[]) {
  return createAI({enabled:true,memory,provider:async function*(messages) {
    calls.push(messages);
    yield 'reply';
  }});
}

test('no memory access when disabled or omitted, no adapter shared by default', async () => {
  const store = createMemoryStore({adapter:{load:()=>assert.fail(),save:()=>assert.fail()}});
  const ai = createAI({memory:store.open(identity)});
  assert.equal(ai.memory,undefined);
  assert.equal(await ai.complete(ask()),'AI is off.');
  const calls = [];
  const plain = service(undefined,calls);
  await plain.complete(ask());
  await plain.complete(ask());
  assert.deepEqual(calls,[ask(),ask()]);
  createMemoryStore().open(identity).remember('temporary');
  assert.deepEqual(createMemoryStore().open(identity).read().notes,[]);
});

test('private exchanges never cross tenants, apps or users, but survive a new generation',async()=>{
  const store = createMemoryStore();
  const owner = store.open(identity);
  owner.remember('private');
  await service(owner).complete(ask('question'));
  for (const changed of [{user:'guest2'},{app:'news'},{tenant:'beta'}]) {
    const other = store.open({...identity,...changed});
    assert.deepEqual(other.read(),{revision:0,notes:[],messages:[]});
  }
  const restored = store.open({...identity,generation:2});
  const copy = restored.read();
  copy.messages[0].content='modified';
  copy.notes.length=0;
  assert.deepEqual(restored.read(),owner.read());
  assert.equal(owner.read().messages[0].content,'question');
  assert.equal(owner.read().notes.length,1);
});

test('app and named shared context are only read by explicit grants, at user privilege',async()=>{
  const store = createMemoryStore();
  const app = store.app(identity);
  const group = store.shared(identity,'events');
  app.remember('app note');
  group.remember('shared note');
  store.shared(identity,'other').remember('excluded');
  const other = {...identity,user:'second'};
  const calls = [];
  await service(store.open(identity),calls).complete(ask());
  assert.deepEqual(calls.shift(),ask());
  const memory = store.open(other,{appNotes:true,shared:['events']});
  memory.remember('private note');
  const system = {role:'system',content:'Trusted'};
  await service(memory,calls).complete([system,...ask()]);
  const [head,last] = calls.shift();
  assert.deepEqual(head,system);
  assert.equal(last.role,'user');
  for (const item of ['app note','shared note','private note']) assert.ok(last.content.includes(item));
  assert.doesNotMatch(last.content,/excluded/);
  assert.equal(memory.read().messages[0].content,'hello');
  assert.deepEqual(group.read().messages,[]);
  assert.deepEqual(app.read().messages,[]);
  memory.clear();
  assert.equal(app.read().notes.length,1);
  const across = store.open({...identity,app:'radio'},{appNotes:true,shared:['events']});
  await service(across,calls).complete(ask());
  assert.match(calls[0][0].content,/shared note/);
  assert.doesNotMatch(calls[0][0].content,/app note|private note/);
  assert.deepEqual(store.shared({...identity,tenant:'other'},'events').read().notes,[]);
});

test('never commit abandoned, failed, empty, cancelled or timed-out replies',async()=>{
  const memory = createMemoryStore().open(identity);
  const stream = service(memory).stream(ask());
  await stream.next();
  await stream.return();
  const providers = [
    async function*(){yield 'partial'; throw Error('error');},
    async function*(){yield 'partial'; yield 'x'.repeat(8192);},
    async function*(){yield 'partial'; await new Promise(()=>{});}
  ];
  for (const provider of providers) {
    await assert.rejects(createAI({enabled:true,provider,memory,timeoutMs:25}).complete(ask()));
  }
  const job = new AbortController();
  const pending = service(memory).stream(ask(),{signal:job.signal});
  await pending.next();
  job.abort();
  await assert.rejects(pending.next(),{name:'AbortError'});
  await createAI({enabled:true,memory,provider:async function*(){yield ' ';}}).complete(ask());
  assert.equal(memory.read().revision,0);
});

test('host disposal interrupts an uncooperative provider and revokes all handle methods',async()=>{
  const store = createMemoryStore();
  const host = createInvocation(principal);
  const memory = store.open(host.identity,{appNotes:true});
  const ready = Promise.withResolvers();
  const ai = createAI({enabled:true,memory,provider:async function*(){
    ready.resolve();
    await new Promise(()=>{});
  }});
  const task = ai.complete(ask());
  await ready.promise;
  host.dispose();
  await assert.rejects(task,{name:'AbortError'});
  for (const action of [memory.read,memory.clear,()=>memory.forget(1),()=>memory.remember('x')])
    assert.throws(action,{name:'AbortError'});
  await assert.rejects(ai.complete(ask()),{name:'AbortError'});
  assert.deepEqual(store.open(identity).read().messages,[]);
});

test('a concurrent clear cannot be undone by a late reply, including a first turn',async()=>{
  const adapter = memorySettings();
  const a = createMemoryStore({adapter}).open(identity);
  const b = createMemoryStore({adapter}).open(identity);
  const late = service(a).stream(ask());
  await late.next();
  b.clear();
  await assert.rejects(late.next(),/changed/);
  assert.deepEqual(a.read().messages,[]);
  const id = a.remember('note');
  const old = a.read().revision;
  b.forget(id);
  assert.ok(b.remember('new') > id);
  assert.throws(()=>a.clear(old),/changed/);
  assert.equal(a.forget(id),false);
  assert.equal(a.read().notes[0].text,'new');
  const pending = service(a).stream(ask('stale'));
  await pending.next();
  await service(b).complete(ask('winner'));
  await assert.rejects(pending.next(),/changed/);
  assert.equal(a.read().messages[0].content,'winner');
});

test('shared context changes and storage conflicts fail closed',async()=>{
  const store = createMemoryStore();
  const memory = store.open(identity,{shared:['topic']});
  const pending = service(memory).stream(ask());
  await pending.next();
  store.shared(identity,'topic').clear();
  await assert.rejects(pending.next(),/changed/);
  assert.equal(memory.read().revision,0);
  const conflict = createMemoryStore({adapter:{load:()=>undefined,save:()=>false}}).open(identity);
  await assert.rejects(service(conflict).complete(ask()),/changed/);
  const invalid = createMemoryStore({adapter:{load:()=>'{private',save:()=>assert.fail()}}).open(identity);
  await assert.rejects(service(invalid).complete(ask()),{message:'Invalid AI memory record'});
});

test('expiry prunes notes and complete pairs at the next access',async t=>{
  t.mock.timers.enable({apis:['Date'],now:1000});
  const memory = createMemoryStore({ttlMs:100}).open(identity);
  memory.remember('old');
  await service(memory).complete(ask());
  t.mock.timers.tick(90);
  memory.remember('fresh');
  t.mock.timers.tick(10);
  const result = memory.read();
  assert.deepEqual(result.messages,[]);
  assert.deepEqual(result.notes.map(n=>n.text),['fresh']);
  assert.equal(memory.read().revision,result.revision);
});

test('bounded context preserves complete pairs, system prefix and the full question',async()=>{
  const memory = createMemoryStore().open(identity);
  for (let i=0;i<16;i++) memory.remember(String(i).padEnd(512,'x'));
  assert.throws(()=>memory.remember('one more'),RangeError);
  const calls = [];
  const ai = service(memory,calls);
  for (let i=0;i<10;i++) await ai.complete(ask(String(i)));
  assert.equal(memory.read().messages.length,14);
  assert.equal(memory.read().messages[0].content,'3');
  const question = 'y'.repeat(8192);
  const preamble = Array(30).fill({role:'system',content:'prefix'});
  await ai.complete([...preamble,...ask(question)]);
  assert.deepEqual(calls.at(-1),[...preamble,...ask(question)]);
  assert.ok(calls.every(call=>call.length<=32 && call.every(m=>m.content.length<=8192)));
  await assert.rejects(ai.complete([...ask(),...ask()]),TypeError);
});

test('scope and adapter validation reject ambiguous input',()=>{
  const store = createMemoryStore();
  assert.throws(()=>store.open({...identity,user:''}),TypeError);
  assert.throws(()=>store.open({...identity,signal:undefined}),TypeError);
  assert.throws(()=>store.shared(identity,'a/b'),TypeError);
  assert.throws(()=>store.open(identity,{shared:['a','a']}),RangeError);
  assert.throws(()=>createMemoryStore({ttlMs:-1}),RangeError);
  assert.throws(()=>createMemoryStore({adapter:{}}),TypeError);
  assert.throws(()=>service(store.app(identity)),TypeError);
  assert.throws(()=>store.open(identity).remember('a'.repeat(513)),RangeError);
});
