import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as drain} from 'node:timers/promises';
import {createInvocation} from '@lowtolerance/taf/host';
import {createAgent} from '@lowtolerance/taf/ai/agent';
import {createOrchestrator} from '@lowtolerance/taf/ai/orchestration';

function scope(t) {
  const host=createInvocation({tenant:'test',user:'local',app:'crew',generation:1});
  t.after(host.dispose);
  return host.identity;
}
const local={id:'local',run:({input})=>input};
const single={input:'sample',steps:[{id:'answer',worker:'local'}]};

test('offline bindings do not touch the optional agent, even when a task is scheduled',async t=>{
  const identity=scope(t);
  let accessed=false;
  const desk=createOrchestrator({identity,workers:[{...local,get agent(){accessed=true;throw Error();}}]});
  const job=desk.submit(single);
  assert.equal(job.snapshot().status,'queued');
  assert.deepEqual((await job.done).steps,[{id:'answer',worker:'local',status:'succeeded',mode:'local',output:'sample'}]);
  assert.equal(accessed,false);
});

test('a bounded plan cannot schedule an unknown binding, cycle or ambiguous time',async t=>{
  const identity=scope(t);
  for (const workers of [[],[local,local],[{id:'../path',run(){}}],[{id:'valid'}]]) {
    assert.throws(()=>createOrchestrator({identity,workers}));
  }
  const desk=createOrchestrator({identity,workers:[local]});
  const step=single.steps[0];
  for (const changes of [{steps:[]},{steps:[step,step]},{steps:[{...step,id:'__proto__'}]},
    {steps:[{...step,worker:'notHere'}]},{steps:[{...step,needs:['missing']}]},
    {steps:[{...step,needs:['next']},{...step,id:'next',needs:['answer']}]},
    {steps:[step,{...step,id:'next',needs:['answer','answer']}]},
    {steps:Array.from({length:33},(_,i)=>({...step,id:'s'+i}))},{input:'x'.repeat(2049)},
    {at:-1},{delayMs:0,at:1},{delayMs:2147483648},{delayMs:null},{repeat:{count:2,everyMs:0}},
    {repeat:{count:Infinity,everyMs:10}},{signal:{}}]) assert.throws(()=>desk.submit({...single,...changes}));
  assert.equal((await desk.submit(single).done).status,'succeeded');
});

test('absolute time and bounded repeats use fresh dependency outputs and wait for prior completion',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000});
  const identity=scope(t), calls=[];
  const gate=Promise.withResolvers();
  const desk=createOrchestrator({identity,workers:[{id:'local',async run({run,step,results}){
    calls.push([run,step,results]);
    if (step==='first' && run===1) await gate.promise;
    return 'run '+run;
  }}]});
  const job=desk.submit({input:'',at:1100,repeat:{everyMs:25,count:2},steps:[
    {id:'second',worker:'local',needs:['first']},{id:'first',worker:'local'}]});
  t.mock.timers.tick(99);
  await drain();
  assert.equal(calls.length,0);
  t.mock.timers.tick(1);
  await drain();
  t.mock.timers.tick(400);
  await drain();
  assert.deepEqual(calls,[[1,'first',{}]]);
  gate.resolve();
  await drain();
  assert.equal(job.snapshot().dueAt,1525);
  assert.equal(job.snapshot().status,'scheduled');
  assert.ok(job.snapshot().steps.every(s=>s.output===undefined));
  t.mock.timers.tick(25);
  assert.equal((await job.done).run,2);
  assert.deepEqual(calls,[[1,'first',{}],[1,'second',{first:'run 1'}],[2,'first',{}],[2,'second',{first:'run 2'}]]);
  t.mock.timers.tick(1000);
  await drain();
  assert.equal(calls.length,4);
});

test('cooperating A5 agents receive only their direct inputs and metadata events contain no messages',async t=>{
  const identity=scope(t), events=[], prompts=[];
  function worker(id,answer) {
    const agent=createAgent({identity,enabled:true,provider:async function*(messages) {
      const data=JSON.parse(messages.at(-1).content);
      prompts.push([id,data]);
      yield JSON.stringify({answer:answer(data.results)});
    }});
    return {id,agent,instructions:'Report '+id,run:assert.fail};
  }
  const desk=createOrchestrator({identity,enabled:true,onEvent(e){events.push(e);throw Error('ignore');},
    workers:[worker('clock',()=>'21:45'),worker('dock',()=>'Pier 2'),worker('edit',r=>r.clock+' '+r.dock),local]});
  const plan={input:'private schedule',steps:[
    {id:'clock',worker:'clock'},{id:'dock',worker:'dock'},{id:'other',worker:'local'},
    {id:'post',worker:'edit',needs:['clock','dock']}]};
  const job=desk.submit(plan);
  plan.steps[3].needs.push('other');
  plan.input='changed';
  const state=await job.done;
  assert.equal(state.status,'succeeded');
  assert.equal(state.steps.at(-1).mode,'agent');
  assert.equal(state.steps.at(-1).output,'21:45 Pier 2');
  assert.deepEqual(prompts.at(-1),['edit',{input:'private schedule',results:{clock:'21:45',dock:'Pier 2'}}]);
  assert.equal(prompts.length,3);
  assert.equal(events.at(-1).status,'succeeded');
  assert.ok(events.every(Object.isFrozen));
  assert.doesNotMatch(JSON.stringify(events),/private schedule|Pier 2|21:45/);
});

test('agents cannot cross invocations or occupy two binding slots',t=>{
  const identity=scope(t);
  const agent=createAgent({identity,enabled:true,provider:async function*(){}});
  const row={...local,agent,instructions:'Inspect'};
  for (const config of [{identity:scope(t),workers:[row]},{identity,workers:[row,{...row,id:'second'}]},
    {identity,workers:[{...row,instructions:''}]}])
    assert.throws(()=>createOrchestrator({...config,enabled:true}),/scoped/);
});

test('a scheduled agent write still requires A5 approval and cannot silently fall back or repeat',async t=>{
  const identity=scope(t);
  let approvals=0, writes=0, next=0;
  const agent=createAgent({identity,enabled:true,provider:async function*(){
    yield '{"tool":"publish","args":{}}';
  },tools:[{name:'publish',description:'Send bulletin',effect:'write',parameters:{},
    execute(){writes++;return 'saved';}}],authorize:()=>true,approve(){approvals++;return false;}});
  const desk=createOrchestrator({identity,enabled:true,workers:[
    {id:'editor',agent,instructions:'Draft only',run(){next++;return 'offline';}},
    {id:'next',run(){next++;return 'published';}}]});
  const job=desk.submit({input:'review',delayMs:1,repeat:{count:2,everyMs:1},steps:[
    {id:'draft',worker:'editor'},{id:'publish',worker:'next',needs:['draft']}]});
  const state=await job.done;
  assert.equal(state.status,'failed');
  assert.equal(state.run,1);
  assert.equal(state.steps[1].status,'cancelled');
  assert.deepEqual([approvals,writes,next],[1,0,0]);
});

test('failed and oversized workers leave no earlier output or exception text in the final report',async t=>{
  for (const reply of [()=>{throw Error('private description');},()=>42,()=>'x'.repeat(2049)]) {
    const desk=createOrchestrator({identity:scope(t),workers:[local,{id:'bad',run:reply}]});
    const state=await desk.submit({input:'private input',steps:[
      {id:'read',worker:'local'},{id:'format',worker:'bad',needs:['read']}]}).done;
    assert.equal(state.status,'failed');
    assert.doesNotMatch(JSON.stringify(state),/private|output/);
  }
});

test('each repeated run releases its signal, and cleanup can cancel the next run',async t=>{
  const signals=[];
  const desk=createOrchestrator({identity:scope(t),workers:[{id:'local',run({signal,run}){
    assert.ok(!signal.aborted);
    signals.push(signal);
    if (run===2) signal.addEventListener('abort',()=>job.cancel(),{once:true});
    return 'ok';
  }}]});
  const job=desk.submit({...single,repeat:{count:3,everyMs:1}});
  assert.equal((await job.done).status,'cancelled');
  assert.equal(signals.length,2);
  assert.ok(signals.every(s=>s.aborted));
  assert.notEqual(signals[0],signals[1]);
});
