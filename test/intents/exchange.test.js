import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {test} from 'node:test';
import {createExchange,validMediaType} from '../../src/intents/exchange.js';

const scope = ()=>({tenant:'club',user:'reader',source:'office.grid',target:'office.deck',
  signal:new AbortController().signal});
const mime = 'application/json';
const note = ()=>({revision:3,type:mime,data:{items:['blue']}});
const allow = ()=>{};
const unavailable = fn=>assert.throws(fn,{message:'Document unavailable'});
const listeners = caller=>getEventListeners(caller.signal,'abort').length;

test('issue exposes metadata only, one handoff yields fresh read-only copies',()=>{
  const caller = scope(), value = note(), calls = [];
  const exchange = createExchange({read(identity,ref) {
    calls.push({identity,ref});
    return value;
  }});
  const ticket = exchange.issue(caller,'weekly-report');
  assert.ok(Object.isFrozen(ticket));
  assert.deepEqual(Object.keys(ticket),['type','revision','revoke']);
  assert.deepEqual(JSON.parse(JSON.stringify(ticket)),{type:mime,revision:3});
  let checks = 0;
  const document = exchange.redeem(ticket,{...caller},['text/plain',mime],()=>{ checks++; });
  assert.ok(Object.isFrozen(document));
  assert.deepEqual(Object.keys(document),['type','revision','read']);
  assert.equal(checks,2);
  const first = document.read();
  first.items.push('changed');
  assert.deepEqual(document.read(),note().data);
  assert.deepEqual(value,note());
  assert.equal(checks,6);
  assert.equal(calls.length,4);
  for (const {identity,ref} of calls) {
    assert.ok(Object.isFrozen(identity));
    assert.notEqual(identity,caller);
    assert.deepEqual(identity,caller);
    assert.equal(ref,'weekly-report');
  }
  unavailable(()=>exchange.redeem(ticket,caller,[mime],allow));
  ticket.revoke();
  ticket.revoke();
  unavailable(document.read);
  assert.equal(listeners(caller),0);
});

test('tickets bind host, tenant, user, app pair, action version, lifetime and accepted media type',()=>{
  const caller = {...scope(),action:'paste-clipboard',version:2}, exchange = createExchange({read:note});
  const ticket = exchange.issue(caller,'memo');
  const foreign = createExchange({read:note});
  let touched = false;
  const forged = new Proxy(ticket,{get(){ touched=true; }});
  const guard = ()=>{ touched=true; };
  for (const fake of [{...ticket},JSON.parse(JSON.stringify(ticket)),forged,{},null])
    unavailable(()=>exchange.redeem(fake,caller,[mime],guard));
  unavailable(()=>foreign.redeem(ticket,caller,[mime],guard));
  for (const changes of [{tenant:'other'},{user:'other'},{source:'office.write'},{target:'office.write'},
    {signal:new AbortController().signal},{version:1},{action:'view-document'},{action:undefined},{version:undefined}])
    unavailable(()=>exchange.redeem(ticket,{...caller,...changes},[mime],guard));
  for (const accepts of [[],['*/*'],['text/plain'],[mime,'*'],[mime,,],mime])
    unavailable(()=>exchange.redeem(ticket,caller,accepts,guard));
  assert.equal(touched,false);
  assert.deepEqual(exchange.redeem(ticket,caller,[mime],allow).read(),note().data);
  ticket.revoke();
});

test('stale, missing or substituted data invalidates a ticket at delivery or later access',()=>{
  for (const next of [undefined,{...note(),revision:4},{...note(),type:'image/png'},
      {...note(),data:{items:['different']}}]) {
    for (const stage of ['delivery','read']) {
      const caller = scope();
      let value = note();
      const exchange = createExchange({read:()=>value});
      const ticket = exchange.issue(caller,'memo');
      const deliver = ()=>exchange.redeem(ticket,caller,[mime],allow);
      const access = stage==='delivery' ? deliver : deliver().read;
      value = next;
      unavailable(access);
      value = note();
      unavailable(access);
      assert.equal(listeners(caller),0);
    }
  }
});

test('recheck both sides before and after the provider on redeem and read, including synchronous withdrawal',()=>{
  for (const stage of ['delivery','read']) {
    for (const cause of ['before','during','revoke','disconnect','error']) {
      const controller = new AbortController();
      const caller = {...scope(),signal:controller.signal};
      let fault, ticket, allowed = true, calls = 0;
      const exchange = createExchange({read(){
        calls++;
        if (fault==='during') allowed=false;
        if (fault==='revoke') ticket.revoke();
        if (fault==='disconnect') controller.abort(Error('private'));
        if (fault==='error') throw Error('private');
        return note();
      }});
      ticket = exchange.issue(caller,'memo');
      const deliver = ()=>exchange.redeem(ticket,caller,[mime],()=>{
        if (!allowed) throw Error('private');
      });
      const access = stage==='delivery' ? deliver : deliver().read;
      const before = calls;
      fault = cause;
      allowed = cause!=='before';
      unavailable(access);
      assert.equal(calls,before+Number(cause!=='before'));
      allowed = true;
      unavailable(access);
      assert.equal(listeners(caller),0);
    }
  }
});

test('budget counts issued and redeemed slots across recipients and frees them on expiry or abort',t=>{
  let now = 0;
  t.mock.method(performance,'now',()=>now);
  const controller = new AbortController(), caller = {...scope(),signal:controller.signal};
  const other = {...caller,target:'office.write'};
  const exchange = createExchange({read:note,ttlMs:100,maxHandles:2});
  const first = exchange.issue(caller,'one');
  const second = exchange.issue(other,'two');
  const read = exchange.redeem(first,caller,[mime],allow).read;
  assert.equal(listeners(caller),1);
  unavailable(()=>exchange.issue(other,'three'));
  const separate = exchange.issue(scope(),'three');
  separate.revoke();
  now = 99;
  assert.deepEqual(read(),note().data);
  now = 100;
  const fresh = exchange.issue(caller,'three');
  unavailable(read);
  unavailable(()=>exchange.redeem(second,other,[mime],allow));
  const kept = exchange.redeem(fresh,caller,[mime],allow);
  const pending = exchange.issue(caller,'four');
  assert.equal(listeners(caller),1);
  controller.abort(Error('private'));
  assert.equal(listeners(caller),0);
  unavailable(kept.read);
  unavailable(()=>exchange.redeem(pending,caller,[mime],allow));
  unavailable(()=>exchange.issue(caller,'five'));
});

test('synchronous expiry during a provider call suppresses results',t=>{
  let now = 0;
  t.mock.method(performance,'now',()=>now);
  const caller = scope();
  const exchange = createExchange({ttlMs:30,read(){ now+=10; return note(); }});
  const ticket = exchange.issue(caller,'memo');
  const shared = exchange.redeem(ticket,caller,[mime],allow);
  unavailable(shared.read);
  assert.equal(listeners(caller),0);
});

test('asset data must be bounded JSON and MIME types must be explicit',()=>{
  const caller = scope(), type = 'image/png';
  let data = 'AQI=';
  const exchange = createExchange({maxBytes:6,read:()=>({type,revision:1,data})});
  const ticket = exchange.issue(caller,'icon');
  assert.equal(exchange.redeem(ticket,caller,[type],allow).read(),data);
  ticket.revoke();
  for (data of [Buffer.from([1,2]),new Uint8Array([1,2]),'界界','toolong',undefined,NaN,[,,]])
    unavailable(()=>exchange.issue(caller,'icon'));
  assert.equal(listeners(caller),0);
  for (const value of ['text/plain','application/vnd.example+json','image/png']) assert.ok(validMediaType(value));
  for (const value of ['*/*','text/plain; charset=utf-8','Image/PNG','https://host','x/'+ 'a'.repeat(95),{}])
    assert.equal(validMediaType(value),false);
});

test('invalid configuration, scope, ref and provider records fail without evaluating accessors',()=>{
  let touched = false;
  const trap = ()=>{ touched=true; };
  for (const options of [null,{}, {read:42},{read:note,maxBytes:1048577},{read:note,ttlMs:0},
    {read:note,maxHandles:257},{read:note,ttlMs:1.5},{read:note,unknown:true},
    {get read(){ trap(); }},new Proxy({read:note},{getPrototypeOf:trap})])
    assert.throws(()=>createExchange(options),TypeError);
  const caller = scope(), exchange = createExchange({read:trap});
  for (const ref of ['','/tmp/file','../secret','file.csv','https://a','C:\\note','memo?secret','X','a'.repeat(65),null])
    unavailable(()=>exchange.issue(caller,ref));
  for (const bad of [{...caller,source:'src'},{...caller,tenant:'/'},{...caller,signal:{}},
    {...caller,get user(){return trap();}},new Proxy(caller,{ownKeys:trap})])
    unavailable(()=>exchange.issue(bad,'memo'));
  for (const result of [{...note(),get type(){return trap();}},{...note(),data:{get secret(){return trap();}}},
    {...note(),revision:0},{...note(),revision:1.1},{...note(),type:'text/*'},{...note(),extra:true},
    {...note(),data:new Proxy({},{ownKeys:trap})},new Proxy(note(),{get:trap})]) {
    unavailable(()=>createExchange({read:()=>result}).issue(caller,'memo'));
  }
  assert.equal(touched,false);
  assert.equal(listeners(caller),0);
});

test('faults, promises and reentrant redemption fail closed and cannot leak private details',()=>{
  const caller = scope();
  for (const read of [()=>{throw Error('private');},async()=>note(),async()=>{throw Error('private');},
    ()=>({...note(),data:Promise.reject(Error('private'))})])
    unavailable(()=>createExchange({read}).issue(caller,'memo'));
  const exchange = createExchange({read:note,maxHandles:1});
  for (const guard of [()=>false,async()=>{},async()=>{throw Error('private');}]) {
    const ticket = exchange.issue(caller,'memo');
    unavailable(()=>exchange.redeem(ticket,caller,[mime],guard));
  }
  const ticket = exchange.issue(caller,'memo');
  let nested;
  const shared = exchange.redeem(ticket,caller,[mime],()=>{
    try { nested=exchange.redeem(ticket,caller,[mime],allow); } catch {}
  });
  assert.deepEqual(shared.read(),note().data);
  assert.equal(nested,undefined);
  ticket.revoke();
  assert.equal(listeners(caller),0);
});

test('an opaque revision is preserved and changes invalidate even an identical Office export',()=>{
  const caller=scope();
  let revision='a746e320-f864-4195-b209-91439b68eb77';
  const exchange=createExchange({read:()=>({...note(),revision})});
  const ticket=exchange.issue(caller,'report');
  assert.equal(ticket.revision,revision);
  const shared=exchange.redeem(ticket,caller,[mime],allow);
  assert.equal(shared.revision,revision);
  assert.deepEqual(shared.read(),note().data);
  revision='7a5d7782-48df-4d31-957a-8925312c9914';
  unavailable(shared.read);
  for (revision of ['123','',ticket.revision.toUpperCase(),ticket.revision+'\n','../../secret',-1,1.2])
    unavailable(()=>exchange.issue(caller,'report'));
  assert.equal(listeners(caller),0);
});
