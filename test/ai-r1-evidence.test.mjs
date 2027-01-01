import test from 'node:test';
import assert from 'node:assert/strict';
import {createInvocation} from '@lowtolerance/taf/host';
import {memorySettings} from '@lowtolerance/taf/settings';
import {createAgent} from '@lowtolerance/taf/ai/agent';
import {createMemoryStore} from '@lowtolerance/taf/ai/memory';
import {createSearchIndex,searchTool} from '@lowtolerance/taf/ai/search';

const question = [{role:'user',content:'Where do I sit?'}];
const record = {kind:'document',id:'ticket',title:'Seating',text:'Row seven.'};
const lookup = {tool:'search',args:{query:'seating'}};
const save = {tool:'save',args:{}};
const answer = {answer:record.text};
const denied = {code:'AGENT_DENIED'};

// A late error after an already visible chunk is insufficient.
async function expectWithheld(service) {
  const stream = service.stream(question);
  try { await assert.rejects(stream.next(),denied); }
  finally { await stream.return(); }
}

async function fixture(t,{index=createSearchIndex(),store=createMemoryStore(),user='reader'}={}) {
  const host = createInvocation({tenant:'board',app:'theater',user,generation:1});
  t.after(host.dispose);
  const {identity} = host;
  const memory = store.open(identity);
  const writer = index.writer(identity);
  await writer.put(record);
  const revoked = new Set();
  const revoke = (id=record.id)=>revoked.add(id);
  const search = index.open(identity,{authorize:source=>!revoked.has(source.id)});
  const calls = [], events = [], writes = [];
  const tools = [searchTool(search),{
    name:'save',description:'Count a reservation',effect:'write',parameters:{},
    execute(){writes.push(1);return 'saved';}
  }];
  function agent(steps,options={}) {
    return createAgent({enabled:true,identity,memory,tools,authorize:()=>true,approve:()=>true,
      onEvent:event=>events.push(event),
      async *provider(messages) {
        calls.push(messages);
        const step = steps[calls.length-1];
        yield JSON.stringify(typeof step==='function' ? await step() : step);
      },...options});
  }
  return {agent,calls,events,writes,writer,memory,revoke};
}

test('current search evidence permits the answer, with no tickets in provider data or memory',async t=>{
  const {agent,calls,events,memory} = await fixture(t);
  assert.equal(await agent([lookup,answer]).complete(question),answer.answer);
  assert.equal(calls.length,2);
  const {tool,result} = JSON.parse(calls[1].at(-1).content);
  assert.equal(tool,'search');
  assert.deepEqual(JSON.parse(result),[
    {app:'theater',id:record.id,kind:record.kind,title:record.title,snippet:record.text}
  ]);
  assert.doesNotMatch(JSON.stringify(events),/seating|ticket|seven|reader|revision/i);
  assert.deepEqual(memory.read().messages,[...question,{role:'assistant',content:record.text}]);
});

for (const action of ['revoke','delete','replace','reinsert','clear']) {
  test('a pending search answer is withheld after '+action,async t=>{
    const {agent,writer,memory,revoke,calls} = await fixture(t);
    const service = agent([lookup,async()=>{
      if (action==='revoke') revoke();
      if (action==='delete'||action==='reinsert') writer.remove(record.id);
      if (action==='replace') await writer.put({...record,text:'Row eight.'});
      if (action==='reinsert') await writer.put(record); // Same ID and text, different revision.
      if (action==='clear') writer.clear();
      return answer;
    }]);
    await expectWithheld(service);
    assert.equal(calls.length,2);
    assert.equal(memory.read().revision,0);
  });
}

test('all released hits stay in scope through later searches, even without memory',async t=>{
  const {agent,writer,revoke,calls} = await fixture(t);
  await writer.put({...record,id:'other',text:'Row ten.'});
  await writer.put({...record,id:'door',title:'Entrance',text:'Left.'});
  const service = agent([lookup,{tool:'search',args:{query:'entrance'}},()=>{
    revoke('other');
    return answer;
  }],{memory:undefined});
  await assert.rejects(service.complete(question),denied);
  assert.equal(calls.length,3);
  assert.equal(JSON.parse(JSON.parse(calls[1].at(-1).content).result).length,2);
});

for (const event of ['succeeded','answered']) {
  test('revoking at the '+event+' event prevents the next use of the search result',async t=>{
    const {agent,revoke,calls,memory} = await fixture(t);
    const service = agent([lookup,answer],{onEvent:e=>{
      if (e.event===event) {
        if (event==='answered') queueMicrotask(()=>revoke());
        else revoke();
      }
    }});
    await expectWithheld(service);
    assert.equal(calls.length,event==='succeeded'?1:2);
    assert.equal(memory.read().revision,0);
  });
}

test('revoking after display prevents commit without poisoning a fresh turn',async t=>{
  const {agent,memory,revoke,calls} = await fixture(t);
  const service = agent([lookup,answer,{answer:'Ask the usher.'}]);
  const stream = service.stream(question);
  assert.deepEqual(await stream.next(),{value:record.text,done:false});
  revoke();
  await assert.rejects(stream.next(),denied);
  assert.equal(memory.read().revision,0);
  assert.equal(await service.complete(question),'Ask the usher.');
  assert.doesNotMatch(JSON.stringify(calls[2]),/seven/);
  assert.equal(memory.read().messages.length,2);
});

test('revocation during the memory adapter read prevents the final save',async t=>{
  const backing = memorySettings();
  let onLoad;
  const store = createMemoryStore({adapter:{
    load(key){onLoad?.();return backing.load(key);},
    save:backing.save
  }});
  const {agent,revoke,memory} = await fixture(t,{store});
  const stream = agent([lookup,answer]).stream(question);
  assert.equal((await stream.next()).value,record.text);
  onLoad = revoke;
  await assert.rejects(stream.next(),denied);
  assert.equal(memory.read().revision,0);
});

for (const stage of ['during approval','at dispatch','during authorization','unchanged']) {
  test('approved write checks prior search evidence / '+stage,async t=>{
    const {agent,calls,revoke,memory,writes} = await fixture(t);
    let approved = false;
    const service = agent([lookup,save,answer],{
      async approve(){
        approved = true;
        if (stage==='during approval') revoke();
        return true;
      },
      authorize({name}) {
        if (stage==='during authorization' && approved && name==='save') revoke();
        return true;
      },
      onEvent({event,tool}) {
        if (stage==='at dispatch' && tool==='save' && event==='started') revoke();
      }
    });
    if (stage==='unchanged') assert.equal(await service.complete(question),record.text);
    else await assert.rejects(service.complete(question),denied);
    assert.ok(approved);
    assert.equal(writes.length,stage==='unchanged'?1:0);
    assert.equal(calls.length,stage==='unchanged'?3:2);
    assert.equal(memory.read().messages.length,stage==='unchanged'?2:0);
  });
}

test('simultaneous callers with identical result IDs have independent grants and history',async t=>{
  const shared = {index:createSearchIndex(),store:createMemoryStore()};
  const a = await fixture(t,shared);
  const b = await fixture(t,{...shared,user:'guest'});
  const ready = Promise.withResolvers(), release = Promise.withResolvers();
  const pending = a.agent([lookup,async()=>{ready.resolve();await release.promise;return answer;}]).complete(question);
  try {
    await Promise.race([ready.promise,pending]);
    a.revoke();
    assert.equal(await b.agent([lookup,answer]).complete(question),record.text);
  } finally { release.resolve(); }
  await assert.rejects(pending,denied);
  assert.equal(a.memory.read().revision,0);
  assert.equal(b.memory.read().messages.length,2);
});

test('logout during approval stops a write even if an earlier listener consumes the abort event',async t=>{
  const host=createInvocation({tenant:'board',app:'theater',user:'reader',generation:1});
  t.after(host.dispose);
  host.identity.signal.addEventListener('abort',event=>event.stopImmediatePropagation(),{once:true});
  let calls=0,writes=0;
  const agent=createAgent({enabled:true,identity:host.identity,
    tools:[{name:'save',effect:'write',description:'Count a reservation',parameters:{},
      execute(){writes++;return 'saved';}}],
    authorize:()=>true,approve(){host.dispose();return true;},
    async *provider(){yield JSON.stringify(++calls===1?save:answer);}
  });
  await assert.rejects(agent.complete(question),{name:'AbortError'});
  assert.equal(writes,0);
  assert.equal(calls,1);
});
