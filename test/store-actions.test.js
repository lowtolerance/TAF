import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createStoreActions,createStoreHost,createStoreReplica,createStorePrediction,
  createStoreSelector,frameStore,storeFrames,
} from '@lowtolerance/taf/store';

const allow = () => true;
const add = (n,action) => n+action.delta;
const plus = delta => ({type:'add',delta});

test('reducers see immutable actions and state. The actor stays on the host', () => {
  const seed = {rows:[]}, incoming = {type:'insert',row:{name:'first'}};
  const actor = {id:1};
  const store = createStoreActions({initial:seed,allow,reduce:(state,action) => {
    assert.ok(Object.isFrozen(state.rows));
    assert.ok(Object.isFrozen(action.row));
    return {rows:[...state.rows,action.row]};
  }});
  seed.rows.push('after creation');
  store.dispatch(actor,incoming);
  incoming.row.name = 'changed';
  assert.deepEqual(store.state,{rows:[{name:'first'}]});
  assert.ok(Object.isFrozen(store.state.rows[0]));
  assert.deepEqual(Object.keys(store.history[0]),['revision','action','state']);
  assert.throws(() => store.history.pop());
});

test('permission is mandatory and precedes synchronous middleware, reduction and publication', () => {
  const events = [], session = {role:'moderator'};
  const initial = 0, reduce = (n,a) => { events.push('reduce'); return add(n,a); };
  const policy = ({actor}) => { events.push('auth'); return actor === session && actor.role === 'moderator'; };
  const store = createStoreActions({initial,reduce,allow:policy,
    middleware:[
      ({action}) => { events.push('type'); return action.type === 'add'; },
      ({action,state}) => { events.push('quota'); return state+action.delta <= 5; },
    ],publish:({actor,state,previous,revision}) => {
      assert.equal(actor,session); assert.deepEqual([previous,state,revision],[0,4,1]); events.push('sent');
    }});
  assert.throws(() => createStoreActions({initial,reduce}).dispatch(session,plus(1)),/denied/);
  assert.throws(() => store.dispatch({}, {...plus(1),actor:session}),/denied/);
  assert.throws(() => store.dispatch(session,{type:'other'}),/denied/);
  assert.throws(() => store.dispatch(session,plus(9)),/denied/);
  assert.equal(store.revision,0);
  store.dispatch(session,plus(4));
  session.role = 'caller';
  assert.throws(() => store.dispatch(session,plus(1)),/denied/);
  assert.deepEqual(events,['auth','auth','type','auth','type','quota','auth','type','quota','reduce','sent','auth']);
  assert.equal(store.state,4);
  for (const permission of [undefined,1,'yes',Promise.resolve(true)]) {
    const guarded = createStoreActions({initial,reduce,allow:() => permission});
    assert.throws(() => guarded.dispatch(session,plus(1)),/denied/);
  }
});

test('invalid actions, invalid results and nested dispatch preserve the previous commit', () => {
  let touched = false;
  const store = createStoreActions({initial:1,allow,reduce:(state,action) => {
    if (action.type === 'reenter') store.dispatch(null,plus(1));
    return state+action.delta;
  }});
  for (const action of [null,[],{}, {type:' '},{type:'a'.repeat(129)},plus(NaN),
      {type:'bad result'}, {type:'reenter'},{type:'too big',s:'a'.repeat(17000)},
      {get type(){touched=true; return 'read';}}]) {
    assert.throws(() => store.dispatch(null,action));
  }
  assert.equal(touched,false);
  assert.deepEqual([store.state,store.revision,store.history.length],[1,0,0]);
  assert.equal(store.dispatch(null,plus(5)),6);
});

test('a publisher observes the committed value even if external delivery fails', () => {
  const store = createStoreActions({initial:0,reduce:add,allow,publish:() => {
    assert.equal(store.state,1); throw Error('send failed');
  }});
  assert.throws(() => store.dispatch(null,plus(1)),/send failed/);
  assert.equal(store.revision,1); assert.equal(store.replay(),1);
});

test('selector projections are shared across 200 consumers and unrelated updates', () => {
  const store = createStoreActions({initial:{room:{online:2},clock:0},allow,
    reduce:(s,a) => a.type === 'tick'? {...s,clock:s.clock+1} : {...s,room:{online:3}}});
  const select = createStoreSelector([s => s.room,s => s.room.online],(room,n) => room.online+n);
  const before = store.state.room;
  for (let i = 0; i < 200; i++) assert.equal(select(store.state),4);
  store.dispatch(null,{type:'tick'});
  assert.equal(store.state.room,before);
  assert.equal(select(store.state),4);
  assert.equal(select.recomputations,1);
  store.dispatch(null,{type:'join'});
  assert.equal(select(store.state),6);
  assert.equal(select.recomputations,2);
});

test('a failed selector does not cache partial work', () => {
  let fail = true;
  const selector = createStoreSelector([x=>x],x => { if(fail) throw Error('again'); return x; });
  assert.throws(() => selector(1),/again/);
  fail = false;
  assert.equal(selector(1),1); assert.equal(selector.recomputations,1);
});

test('bounded history replays from its checkpoint without side effects or editing live state', () => {
  let sends = 0, checks = 0;
  const store = createStoreActions({initial:0,reduce:add,allow:() => {checks++;return true;},
    limit:2,publish:() => sends++});
  for(const n of [1,2,3,4])store.dispatch(null,plus(n));
  assert.deepEqual(store.history.map(e=>e.revision),[3,4]);
  assert.equal(store.oldest,2);
  assert.equal(store.at(2),3);
  assert.equal(store.replay(3),6);
  assert.equal(store.replay(),10);
  for(const n of [1,5,2.1])assert.throws(()=>store.replay(n),RangeError);
  assert.deepEqual([store.state,store.revision,sends,checks],[10,4,4,4]);
  const privateStore = createStoreActions({initial:0,reduce:add,allow,limit:0});
  privateStore.dispatch(null,plus(8));
  assert.deepEqual(privateStore.history,[]);
  assert.throws(()=>privateStore.at(0),RangeError);
  assert.equal(privateStore.replay(),8);
});

test('replay reports the first non-deterministic transition', () => {
  let n = 0;
  const store = createStoreActions({initial:0,allow,reduce:()=>++n});
  store.dispatch(null,plus(1));
  assert.throws(()=>store.replay(),/diverged at revision 1/);
  assert.equal(store.state,1);
});

test('optimistic queue is bounded. Invalid or late authority cannot roll it back', () => {
  const p = createStorePrediction({initial:1,reduce:add,limit:2});
  const first = p.predict(plus(1)), second = p.predict(plus(2));
  assert.deepEqual([first.id,second.id,p.state,p.confirmed],[1,2,4,1]);
  assert.throws(()=>p.predict(plus(3)),/full/);
  assert.throws(()=>p.reconcile({state:9,revision:1,ack:3}),/acknowledgement/);
  assert.throws(()=>p.reconcile({state:2,revision:0,ack:1}),/Conflicting/);
  assert.ok(p.reconcile({state:5,revision:1,ack:1}));
  assert.equal(p.state,7);
  assert.equal(p.reconcile({state:9,revision:0,ack:2}),false);
  assert.equal(p.reconcile({state:9,revision:2,ack:0}),false);
  assert.equal(p.reconcile({state:5,revision:1,ack:1}),false);
  assert.ok(p.reconcile({state:5,revision:1,ack:2}));
  assert.deepEqual([p.state,p.ack,p.pending.length,p.predict(plus(1)).id],[5,2,0,3]);
});

test('failed rebase preserves confirmed and predicted state and pending requests', () => {
  const p = createStorePrediction({initial:0,reduce:(n,a) => {
    if (n+a.delta>4) throw Error('full'); return n+a.delta;
  }});
  const request = p.predict(plus(3));
  assert.throws(()=>p.reconcile({state:3,revision:2,ack:0}),/full/);
  assert.deepEqual([p.confirmed,p.state,p.revision,p.ack,p.pending],[0,3,0,0,[request]]);
  assert.ok(p.reconcile({state:3,revision:2,ack:1}));
  assert.equal(p.pending.length,0);
});

test('TAFS1 private draft carries ordered acknowledgements, correction, rejection and catch-up', () => {
  const host = createStoreHost({verifyEvery:1}), actor = {};
  const scope = host.scope('me',{draft:'value',ack:'value',revision:'value'},{draft:'',ack:0,revision:0});
  const reducer = (s,a)=>s+a.text;
  const client = createStorePrediction({initial:'',reduce:reducer});
  const authority = createStoreActions({initial:'',allow:r=>r.actor===actor,
    middleware:[({action})=>action.text!=='!'],reduce:(s,a)=>reducer(s,a).toUpperCase()});
  const replica = createStoreReplica({onChange:name=>{
    const read = replica.get(name);
    client.reconcile({state:read.get('draft'),ack:read.get('ack'),revision:read.get('revision')});
  }});
  const take = storeFrames(t=>assert.ok(replica.receive(t)));
  let writable = true;
  const link = host.connect({allow:n=>n==='me',write:t=>{take(frameStore(t));return writable;}});
  link.subscribe('me');
  function submit(request) {
    assert.equal(request.id,scope.get('ack')+1);
    try { authority.dispatch(actor,request.action); }
    catch(e) { if(e.message!=='Store action denied') throw e; }
    scope.commit(tx=>{
      tx.set('draft',authority.state); tx.set('revision',authority.revision); tx.set('ack',request.id);
    });
  }
  const requests = [...'a!bc'].map(text=>client.predict({type:'append',text}));
  assert.equal(client.state,'a!bc');
  submit(requests[0]);
  assert.equal(client.state,'A!bc');
  writable = false;
  submit(requests[1]);
  assert.equal(client.state,'Abc');
  submit(requests[2]); submit(requests[3]);
  assert.equal(client.confirmed,'A');
  writable = true; link.drain();
  assert.deepEqual([client.confirmed,client.state,client.pending.length,client.ack],['ABC','ABC',0,4]);
  assert.equal(host.counters.catchups,1);
});
