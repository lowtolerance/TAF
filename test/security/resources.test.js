import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {test} from 'node:test';
import {setImmediate as turn} from 'node:timers/promises';
import {memorySettings} from '@lowtolerance/taf/settings';
import {createResources} from '../../src/security/resources.js';

const principal = {tenant:'club',user:'amy',app:'demo.reader',generation:1};
const service = 'network', operation = 'fetch-catalog';
const route = handle=>({service,operation,handle});
function open(host,grants=[service],scope={},check=()=>{}) {
  const controller = new AbortController(), denials = [];
  const services = host.open({...principal,...scope,signal:controller.signal},grants,check,
    (name,method,reason)=>{
      denials.push({name,method,reason});
      throw Error(reason);
    });
  return {controller,services,denials};
}

test('one bounded record per tenant, app, caller and kind survives generation changes',()=>{
  const adapter = memorySettings();
  const host = createResources({adapter,limits:{storageBytes:96,maxCalls:9}});
  const {services,controller} = open(host,['data','preferences']);
  const {data} = services;
  assert.equal(Object.getPrototypeOf(services),null);
  assert.ok(Object.isFrozen(services) && Object.isFrozen(data));
  assert.deepEqual(Object.keys(data),['read','update']);
  assert.equal(data.update(1,()=>({note:'hello'})),1);
  const copy = data.read();
  copy.data.note = 'mutated';
  assert.equal(services.preferences.read().revision,0);
  for (const change of [{user:'bob'},{app:'demo.chat'},{tenant:'other'}])
    assert.equal(open(host,['data'],change).services.data.read().revision,0);
  assert.throws(()=>data.update(1,()=>'界'.repeat(40)),/STORAGE_LIMIT/);
  assert.throws(()=>data.update(1,()=>null,{expectedRevision:0}),/STORAGE_FAILED/);
  assert.throws(()=>data.update(1,()=>{ throw Error('private-sentinel'); }),/STORAGE_FAILED/);
  assert.throws(()=>data.update(1,async()=>{ throw Error('private-sentinel'); }),/STORAGE_FAILED/);
  controller.abort(Error('private-sentinel'));
  assert.throws(()=>data.read(),/REVOKED/);
  assert.throws(()=>data.update(1,()=>false),/REVOKED/);
  const again = open(createResources({adapter}),['data'],{generation:2}).services;
  assert.deepEqual(again.data.read(),{data:{note:'hello'},schema:1,revision:1});
});

test('revocation during update or cancellation in a callback leaves original data intact',()=>{
  let allowed = true;
  const host = createResources();
  const phases = [];
  const {services,controller,denials} = open(host,['data'],{},(service,operation,phase)=>{
    phases.push([operation,phase]);
    if (!allowed) throw Error('revoked by host');
  });
  assert.throws(()=>services.data.update(1,()=>{ allowed = false; return 7; }),/revoked by host/);
  assert.deepEqual(denials,[]);
  allowed = true;
  assert.equal(services.data.read().revision,0);
  assert.deepEqual(phases,[['update',undefined],['update','commit'],['read',undefined],['read','return']]);
  assert.throws(()=>services.data.update(1,()=>{ controller.abort(); return 8; }),/REVOKED/);
  const peer = open(host,['data']).services.data;
  assert.equal(peer.read().revision,0);
  assert.throws(()=>peer.update(1,()=>{
    open(host,['data']).services.data.update(1,()=>9);
    return 10;
  }),/STORAGE_FAILED/);
  assert.equal(peer.read().data,9);
});

test('storage rejects oversized existing records, malformed values and raw provider errors',()=>{
  const adapter = memorySettings();
  open(createResources({adapter}),['data']).services.data.update(1,()=>'x'.repeat(128));
  const data = open(createResources({adapter,limits:{storageBytes:64}}),['data']).services.data;
  assert.throws(()=>data.read(),/STORAGE_LIMIT/);
  assert.throws(()=>data.update(2,()=>1),/STORAGE_LIMIT/);
  const faulty = createResources({adapter:{
    load:()=>{throw Error('private-sentinel');},
    save:()=>false,
  }});
  assert.throws(()=>open(faulty,['data']).services.data.read(),{message:'STORAGE_FAILED'});
});

test('only named operations cross the broker with detached bounded inputs and outputs',async()=>{
  let called = 0, received;
  const result = {items:['a']};
  const entry = route((scope,input)=>{
    called++;
    received = scope;
    input.items.push('b');
    return result;
  });
  const host = createResources({operations:[entry]});
  entry.handle = ()=>{throw Error('mutated')};
  const {services,denials} = open(host,[service],{secret:'private-sentinel'});
  assert.equal(host.supports('network'),true);
  assert.equal(host.supports('file'),false);
  assert.equal(host.supports('data'),true);
  assert.equal(services.data,undefined);
  const {call} = services.network, input = {items:[]};
  const reply = await call(operation,input);
  assert.deepEqual(input.items,[]);
  assert.deepEqual(reply,result);
  reply.items.pop();
  assert.deepEqual(result.items,['a']);
  assert.deepEqual({...received,signal:undefined},{...principal,signal:undefined});
  assert.ok(Object.isFrozen(received));
  for (const bad of ['constructor','__proto__','https://private-sentinel','\x1bsecret',{}])
    await assert.rejects(call(bad,null),/UNKNOWN_OPERATION/);
  assert.equal(called,1);
  assert.ok(denials.every(d=>d.method==='unknown'));
});

test('strict JSON values, message size and per-invocation call budgets apply across grants',async()=>{
  let touched = false, calls = 0;
  const secret = {get token(){ touched = true; }};
  const proxy = new Proxy({},{getPrototypeOf(){ touched = true; }});
  const inherited = Object.setPrototypeOf([],{toJSON(){ touched = true; }});
  const host = createResources({limits:{maxBytes:16,maxCalls:10},operations:[route((_,value)=>{
    calls++;
    return value===1 ? secret : value===2 ? '界'.repeat(8) : value;
  })]});
  const {network,data} = open(host,['data',service]).services;
  for (const input of [secret,proxy,inherited,[,,],NaN])
    await assert.rejects(network.call(operation,input),/INVALID_MESSAGE/);
  assert.equal(touched,false);
  assert.equal(calls,0);
  await assert.rejects(network.call(operation,'界'.repeat(8)),/MESSAGE_LIMIT/);
  await assert.rejects(network.call(operation,1),/INVALID_MESSAGE/);
  await assert.rejects(network.call(operation,2),/MESSAGE_LIMIT/);
  assert.throws(()=>data.update(1,()=>secret),/STORAGE_FAILED/);
  assert.equal(touched,false);
  assert.equal(await network.call(operation,0),0);
  assert.throws(()=>data.read(),/CALL_LIMIT/);
  await assert.rejects(network.call(operation,0),/CALL_LIMIT/);
  assert.equal(calls,3);
  assert.equal(await open(host).services.network.call(operation,3),3);
});

test('pending work checks authorization again, suppresses errors, releases listeners and loses access on exit',async()=>{
  let allowed = true, running;
  const host = createResources({operations:[route(async (scope,input)=>{
    if (input==='fault') throw Error('private-sentinel');
    running = scope.signal;
    await turn();
    return 'private result';
  })]});
  const {controller,services:{network}} = open(host,[service],{},(name,method,phase)=>{
    if (!allowed && phase==='return') throw Error('DENIED');
  });
  await assert.rejects(network.call(operation,'fault'),{message:'SERVICE_FAILED'});
  const late = network.call(operation,null);
  allowed = false;
  await assert.rejects(late,{message:'DENIED'});
  assert.equal(getEventListeners(controller.signal,'abort').length,0);
  allowed = true;
  const stopped = network.call(operation,null);
  controller.abort(Error('private-sentinel'));
  assert.equal(running.aborted,true);
  await assert.rejects(stopped,{message:'REVOKED'});
  await assert.rejects(network.call(operation,null),{message:'REVOKED'});
  assert.equal(getEventListeners(controller.signal,'abort').length,0);
});

test('timeouts retain local and host capacity until an uncooperative handler settles',async()=>{
  const pending = [];
  const host = createResources({limits:{maxPending:1,maxPendingTotal:2,timeoutMs:40},
    operations:[route(({signal},wait)=>wait ? new Promise(resolve=>pending.push({signal,resolve})) : 3)]});
  const first = open(host), second = open(host), third = open(host);
  const one = first.services.network.call(operation,true);
  const two = second.services.network.call(operation,true);
  const expired = assert.rejects(one,/TIMEOUT/);
  const revoked = assert.rejects(two,/REVOKED/);
  await assert.rejects(first.services.network.call(operation,true),/PENDING_LIMIT/);
  second.controller.abort();
  await Promise.all([expired,revoked]);
  assert.equal(pending.length,2);
  assert.ok(pending.every(item=>item.signal.aborted));
  await assert.rejects(third.services.network.call(operation,false),/PENDING_LIMIT/);
  for (const task of pending) task.resolve(null);
  await turn();
  assert.equal(await third.services.network.call(operation,false),3);
});

test('host configuration fails closed on unknown fields, invalid limits and ambiguous handlers',()=>{
  let touched = false;
  const op = route(()=>null);
  for (const options of [{get adapter(){touched=true;}},{limits:{unknown:1}},
    {limits:{maxPending:0}},{limits:{maxCalls:Infinity}},{limits:{timeoutMs:3600001}},
    {limits:{storageBytes:31}},{limits:{maxBytes:0}},{adapter:{}},{operations:[op,op]},
    {operations:[{...op,service:'data'}]},{operations:[{...op,operation:'a.b'}]},
    {operations:[{...op,get handle(){touched=true;}}]}])
    assert.throws(()=>createResources(options),TypeError);
  assert.equal(touched,false);
  assert.throws(()=>open(createResources(),['network']),TypeError);
});
