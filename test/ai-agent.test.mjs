import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as tick} from 'node:timers/promises';
import {createInvocation} from '@lowtolerance/taf/host';
import {createAgent} from '@lowtolerance/taf/ai/agent';
import {createMemoryStore} from '@lowtolerance/taf/ai/memory';

const principal = {tenant:'board',app:'library',user:'caller',generation:2};
const task = [{role:'user',content:'my private task'}];
const lookup = {tool:'lookup',args:{id:17}};
const change = {tool:'save',args:{label:'private text',flag:true}};
const done = {answer:'Finished.'};

function fixture(t,steps,options={}) {
  const host = createInvocation(principal);
  t.after(host.dispose);
  const calls = [], executed = [], approvals = [], events = [];
  const tools = [
    {name:'lookup',description:'Look up a book',effect:'read',parameters:{id:'number'},
      validate:args=>Number.isSafeInteger(args.id) && args.id > 0,
      execute(args,context){executed.push({args,context});return 'private result';}},
    {name:'save',description:'Save a label',effect:'write',parameters:{label:'string',flag:'boolean'},
      execute(args,context){executed.push({args,context});return 'ok';}}
  ];
  const config = {
    enabled:true,identity:host.identity,tools,
    provider:async function*(messages) {
      calls.push(messages);
      const step = steps[calls.length-1];
      const text = typeof step === 'string' ? step : JSON.stringify(step);
      yield text.slice(0,4);
      yield text.slice(4);
    },
    authorize:()=>true,
    approve(request){approvals.push(request);return true;},
    onEvent:event=>events.push(event),
    ...options
  };
  const agent = createAgent(config);
  return {agent,host,config,calls,executed,approvals,events};
}

test('disabled is inert and an enabled agent requires a live identity and bounded settings',async t=>{
  const idle = createAgent({provider:assert.fail,tools:[null]});
  assert.equal(idle.available,false);
  assert.equal(await idle.complete(task),'AI is off.');
  const {host,config} = fixture(t,[]);
  for (const change of [{identity:null},{maxSteps:0},{maxSteps:9},{tools:[...config.tools,...config.tools]},
    {tools:[{...config.tools[0],effect:'automatic'}]},{tools:[{...config.tools[0],name:'constructor'}]},
    {tools:[{...config.tools[0],parameters:{id:'object'}}]}])
    assert.throws(()=>createAgent({...config,...change}));
  host.dispose();
  assert.throws(()=>createAgent(config),{name:'AbortError'});
});

test('autonomous reads and an approved write bind the same exact input and redact diagnostics',async t=>{
  const {agent,config,calls,executed,approvals,events} = fixture(t,[lookup,change,done]);
  config.tools[1].execute = assert.fail;
  config.tools[1].parameters.label = 'number';
  const chunks = [];
  for await (const chunk of agent.stream(task)) chunks.push(chunk);
  assert.deepEqual(chunks,['Finished.']);
  assert.equal(calls.length,3);
  assert.equal(approvals.length,1);
  assert.ok(Object.isFrozen(approvals[0]) && Object.isFrozen(approvals[0].args));
  assert.equal(approvals[0].args,executed[1].args);
  assert.deepEqual(executed.map(e=>e.args),[lookup.args,change.args]);
  assert.equal(executed[1].context.identity.user,'caller');
  assert.equal(executed[1].context.step,2);
  assert.deepEqual(JSON.parse(calls[1].at(-1).content),{tool:'lookup',result:'private result'});
  assert.equal(calls[1].at(-1).role,'user');
  assert.deepEqual(events.map(e=>e.event),[
    'requested','started','succeeded','requested','approved','started','succeeded','answered'
  ]);
  assert.doesNotMatch(JSON.stringify(events),/private|caller|Finished/);
});

test('deny by default, require strict grants, never dispatch an unknown tool',async t=>{
  for (const authorize of [undefined,()=>false,()=>1,async()=>true,()=>{throw Error('secret');}]) {
    const {agent,executed,approvals} = fixture(t,[change],{authorize});
    await assert.rejects(agent.complete(task),{code:'AGENT_DENIED'});
    assert.deepEqual([executed,approvals],[[],[]]);
  }
  for (const approve of [undefined,()=>false,()=>1,()=>Promise.reject(Error('secret'))]) {
    const {agent,executed} = fixture(t,[change],{approve});
    await assert.rejects(agent.complete(task),{code:'AGENT_DENIED'});
    assert.deepEqual(executed,[]);
  }
  const {agent,executed} = fixture(t,[{tool:'unregistered',args:{}}]);
  await assert.rejects(agent.complete(task),{code:'AGENT_DENIED'});
  assert.deepEqual(executed,[]);
});

test('reject malformed, duplicate, extra, mistyped, unsafe and semantically invalid fields',async t=>{
  const bad = [
    {},'[]','null','{"answer":false}',{answer:' '},
    {...change,answer:'two decisions'},{...change,approved:true},
    '{"tool":"save","tool":"lookup","args":{"id":17}}',
    '{"tool":"lookup","args":{"id":1,"\\u0069d":17}}',
    '{"tool":"lookup","args":{"id":1e999}}',
    '{"tool":"lookup","args":{"__proto__":42}}',
    ...[null,{},[],{id:0},{id:'17'},{id:17,more:true},{id:[1]}].map(args=>({...lookup,args})),
    {...change,args:{label:'x'.repeat(513),flag:true}}
  ];
  for (const value of bad) {
    const {agent,executed,approvals} = fixture(t,[value]);
    await assert.rejects(agent.complete(task),{code:'AGENT_INVALID'});
    assert.deepEqual([executed,approvals],[[],[]]);
  }
});

test('write permission must still hold after approval and on release of a tool result',async t=>{
  let grant = true;
  const first = fixture(t,[change],{authorize:()=>grant,approve(){grant=false;return true;}});
  await assert.rejects(first.agent.complete(task),{code:'AGENT_DENIED'});
  assert.deepEqual(first.executed,[]);
  grant = true;
  const second = fixture(t,[lookup,done],{authorize:()=>grant,
    onEvent:({event})=>{if (event==='succeeded') grant=false;}});
  await assert.rejects(second.agent.complete(task),{code:'AGENT_DENIED'});
  assert.equal(second.executed.length,1);
  assert.equal(second.calls.length,1);
});

test('deadline, cancellation and logout invalidate pending approval, late approval does nothing',async t=>{
  for (const mode of ['timeout','cancel','dispose']) {
    const pending = Promise.withResolvers();
    const ready = Promise.withResolvers();
    const {host,agent,executed} = fixture(t,[change,done],{
      approve(){ready.resolve();return pending.promise;},
      timeoutMs:mode==='timeout'?100:5000
    });
    const job = new AbortController();
    const result = agent.complete(task,{signal:job.signal});
    await ready.promise;
    await assert.rejects(agent.complete(task),{code:'AGENT_BUSY'});
    if (mode === 'cancel') job.abort();
    if (mode === 'dispose') host.dispose();
    await assert.rejects(result,{name:mode==='timeout'?'TimeoutError':'AbortError'});
    pending.resolve(true);
    await tick();
    assert.deepEqual(executed,[]);
    if (mode === 'dispose') await assert.rejects(agent.complete(task),{name:'AbortError'});
    else assert.equal(await agent.complete(task),'Finished.');
  }
});

test('late results from cancelled tools never reach the planner',async t=>{
  const ready = Promise.withResolvers(), end = Promise.withResolvers();
  const {agent,host,calls} = fixture(t,[lookup,done],{tools:[
    {name:'lookup',description:'Wait',effect:'read',parameters:{id:'number'},
      execute(args,{signal}){ready.resolve(signal);return end.promise;}}
  ]});
  const taskResult = agent.complete(task);
  const signal = await ready.promise;
  host.dispose();
  await assert.rejects(taskResult,{name:'AbortError'});
  assert.ok(signal.aborted);
  end.resolve('late');
  await tick();
  assert.equal(calls.length,1);
});

test('bounded tool calls, distinct approvals, and no identical write twice per task',async t=>{
  const reads = fixture(t,[lookup,lookup,lookup],{maxSteps:2});
  await assert.rejects(reads.agent.complete(task),{code:'AGENT_LIMIT'});
  assert.equal(reads.executed.length,2);
  const writes = fixture(t,[change,{tool:'save',args:{flag:true,label:'private text'}}]);
  await assert.rejects(writes.agent.complete(task),{code:'AGENT_REPEAT'});
  assert.equal(writes.approvals.length,1);
  assert.equal(writes.executed.length,1);
  const two = fixture(t,[change,{tool:'save',args:{flag:false,label:'private text'}},done]);
  assert.equal(await two.agent.complete(task),'Finished.');
  assert.equal(two.approvals.length,2);
});

test('oversized results and thrown tool errors never enter model context or diagnostics',async t=>{
  for (const execute of [()=>({}),()=>'x'.repeat(2049),()=>{throw Error('secret');}]) {
    const {agent,calls,events} = fixture(t,[lookup],{tools:[
      {name:'lookup',description:'Read',effect:'read',parameters:{id:'number'},execute}
    ]});
    await assert.rejects(agent.complete(task),/AGENT_(RESULT|TOOL_FAILED)/);
    assert.equal(calls.length,1);
    assert.doesNotMatch(JSON.stringify(events),/secret/);
  }
});

test('A4 records only final completed turns under the same invocation',async t=>{
  const store = createMemoryStore();
  const {config,host} = fixture(t,[lookup,done,change],{approve:()=>false});
  const other = createInvocation(principal);
  t.after(other.dispose);
  assert.throws(()=>createAgent({...config,memory:store.open(other.identity)}),/invocation/);
  const memory = store.open(host.identity);
  const agent = createAgent({...config,memory});
  assert.equal(await agent.complete(task),'Finished.');
  await assert.rejects(agent.complete(task),{code:'AGENT_DENIED'});
  assert.deepEqual(memory.read().messages,[...task,{role:'assistant',content:'Finished.'}]);
});
