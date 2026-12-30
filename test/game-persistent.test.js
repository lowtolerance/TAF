import test from 'node:test';
import assert from 'node:assert/strict';
import {openPersistentWorld,createMemoryGameStore} from '@lowtolerance/taf/game/persistent';

function fixture(options={}) {
  let time=100;
  const store=createMemoryGameStore();
  const rules={key:'coast',game:'harbor/1',store,clock:()=>time,leaseMs:50,
    initial:{hits:0,log:[],secret:'host'},validate:s=>Number.isSafeInteger(s.hits),
    project:(s,{player})=>({hits:s.hits,player}),
    update:(s,c)=>{
      if (c.event) {
        if (c.at===130) c.cancel('pulse');
        const heard=c.online('Jo');
        if (!heard) c.encounter('Jo',{alarm:c.event});
        return {...s,log:[...s.log,[c.event,c.at,heard]]};
      }
      if (c.data==='pier') return c.build('p',0,1,{type:'pier'})?s:undefined;
      if (c.data==='demolish') return c.remove('p')?s:undefined;
      if (c.data==='clock') {
        assert.ok(c.schedule('pulse',110,'water',10));
        assert.equal(c.schedule('pulse',115,null),false);
        assert.equal(c.schedule('overdue',c.at,null),false);
        assert.ok(c.schedule('bell',110,'ring'));
        return s;
      }
      if (c.data==='visit') return c.encounter('Jo',{kind:'trade'})?s:undefined;
      if (c.data==='hit') return {...s,hits:s.hits+1};
    },...options};
  return {rules,store,open:()=>openPersistentWorld(rules),time:t=>{time=t;}};
}

test('durable ownership, duplicate moves and private encounters survive a world restart',()=>{
  const f=fixture(),world=f.open(),jo=world.connect('Jo'),kai=world.connect('Kai');
  assert.ok(jo.act(1,'pier'));
  assert.equal(jo.act(1,'hit'),false);
  assert.equal(kai.act(1,'visit'),false);
  assert.ok(jo.disconnect());
  assert.ok(kai.act(1,'visit'));
  assert.equal(kai.act(2,'pier'),false);
  assert.equal(kai.act(2,'demolish'),false);
  assert.deepEqual(kai.read(),{next:2,view:{hits:0,player:'Kai'},notices:[]});
  world.close();
  assert.throws(()=>jo.read());
  const host=f.open(),back=host.connect('Jo');
  assert.equal(back.read().next,2);
  assert.deepEqual(host.read().structures,[{id:'p',x:0,y:1,data:{type:'pier'},owner:'Jo',at:100}]);
  assert.deepEqual(back.read().notices,[{from:'Kai',at:100,id:1,data:{kind:'trade'}}]);
  assert.ok(back.ack(1));
  assert.equal(back.ack(1),false);
  assert.ok(back.act(2,'demolish'));
  assert.equal(host.read().structures.length,0);
});

test('scheduled events preserve due time, recurrence and deterministic ties across bounded catch-up',()=>{
  const f=fixture({batch:2,leaseMs:15}),w=f.open();
  w.connect('Jo').act(1,'clock');
  w.close();
  f.time(99999);
  const b=f.open();
  assert.deepEqual(b.advance(),{processed:2,pending:true,nextAt:120});
  assert.deepEqual(b.advance(),{processed:2,pending:false,nextAt:null});
  assert.deepEqual(b.read().state.log,[['bell',110,true],['pulse',110,true],['pulse',120,false],['pulse',130,false]]);
  const jo=b.connect('Jo');
  assert.equal(jo.read().notices.length,2);
  assert.equal(jo.ack(2),false);
  assert.ok(jo.ack(1));
  assert.equal(jo.read().notices[0].from,null);
  f.time(0);
  assert.ok(jo.act(2,'hit'));
  assert.equal(b.read().time,99999);
  assert.equal(b.advance().processed,0);
});

test('moves cannot overtake due events and leases expire even after an unclean exit',()=>{
  const f=fixture({batch:1}),w=f.open(),j=w.connect('Jo');
  assert.ok(j.act(1,'clock'));
  f.time(130);
  assert.equal(j.act(2,'hit'),false);
  assert.equal(w.connect('Kai'),null);
  assert.equal(j.read().next,2);
  assert.equal(j.act(2,'hit'),false);
  assert.equal(j.act(2,'hit'),true);
  assert.equal(w.read().state.log.length,4);
  f.time(180);
  assert.equal(j.renew(),false);
  assert.equal(j.read(),null);
  const newer=f.open().connect('Jo');
  assert.equal(j.act(3,'hit'),false);
  assert.equal(newer.read().next,3);
});

test('two hosts race on the same key, retry against the winner and revoke superseded logins',()=>{
  const f=fixture(),first=f.open(),jo=first.connect('Jo');
  let race=true;
  const store={load:f.store.load,commit(key,expected,value) {
    if (race) {race=false; assert.ok(jo.act(1,'hit'));}
    return f.store.commit(key,expected,value);
  }};
  const other=openPersistentWorld({...f.rules,store}),kai=other.connect('Kai');
  assert.ok(kai.act(1,'hit'));
  assert.equal(first.read().state.hits,2);
  assert.equal(other.connect('Jo').read().next,2);
  assert.equal(jo.read(),null);
  assert.equal(jo.disconnect(),false);
  assert.equal(jo.act(2,'hit'),false);
});

test('an aborted transaction leaves no structure, notice, timer or partial change',()=>{
  let captured,mode;
  const f=fixture({update:(s,c)=>{
    captured=c;
    c.build('home',0,0,{color:'red'});
    c.schedule('visit',105,null);
    c.encounter('Jo','hello');
    if (mode===1) throw Error('simulation');
    if (mode===2) return {hits:'bad'};
    if (mode===3) return s;
  }}),w=f.open();
  w.connect('Jo').disconnect();
  const p=w.connect('Kai'),before=w.read();
  assert.equal(p.act(1,'abort'),false);
  assert.throws(()=>captured.build('later',1,2,{}));
  for (mode of [1,2]) assert.throws(()=>p.act(1,'abort'));
  assert.deepEqual(w.read(),before);
  mode=3;
  assert.ok(p.act(1,'ok'));
  assert.equal(w.read().structures.length,1);
  assert.equal(w.read().serial,1);
  assert.equal(w.read().events.length,1);
});

test('fail closed on malformed saves, invalid actions, wrong rules and repeated storage conflicts',()=>{
  const f=fixture(),world=f.open(),p=world.connect('Kai');
  for (const v of [NaN,{get value(){assert.fail();}},'x'.repeat(4097)]) assert.equal(p.act(1,v),false);
  assert.throws(()=>openPersistentWorld({...f.rules,game:'harbor/2'}));
  assert.throws(()=>openPersistentWorld({...f.rules,store:{load:f.store.load,commit:()=>false}}).connect('Jo'),/conflict/);
  assert.equal(p.read().next,1);
  const {version,value}=f.store.load('coast');
  f.store.commit('coast',version,{...value,players:[...value.players,...value.players]});
  assert.throws(()=>f.open(),/duplicate/);
  assert.throws(()=>p.act(1,'hit'));
  assert.throws(()=>world.read());
});

test('failed scheduled update leaves the event due and its effects unapplied until retry',()=>{
  let broken=true;
  const f=fixture({update:(state,c)=>{
    if (!c.event) {c.schedule('flare',101,null);return state;}
    if (broken) return;
    return {...state,hits:state.hits+1};
  }}),w=f.open();
  w.connect('Jo').act(1,'arm');
  f.time(101);
  assert.throws(()=>w.advance(),/rejected event/);
  assert.equal(w.read().events.length,1);
  broken=false;
  assert.equal(w.advance().processed,1);
  assert.equal(w.read().state.hits,1);
  assert.equal(w.advance().processed,0);
});

test('recurrence exhausts representable time safely and a non-boolean CAS cannot acknowledge a move',()=>{
  const end=Number.MAX_SAFE_INTEGER;
  const f=fixture({update:(s,c)=>{
    if (!c.event) {
      assert.equal(c.schedule('overflow',200,null,end),false);
      assert.ok(c.schedule('sunset',end-1,null,1));
    }
    return s;
  }}),world=f.open();
  assert.ok(world.connect('Jo').act(1,'begin'));
  f.time(end);
  assert.deepEqual(world.advance(),{processed:2,pending:false,nextAt:null});
  assert.throws(()=>fixture({store:{load:()=>null,commit:()=>({})}}).open(),/store response/);
});

test('a clock rollback cannot revive a lease already observed expired on this host',()=>{
  const f=fixture(),w=f.open(),p=w.connect('Jo');
  f.time(180);
  assert.equal(p.read(),null);
  f.time(100);
  assert.equal(p.act(1,'hit'),false);
  assert.equal(p.renew(),false);
  assert.equal(p.read(),null);
});
