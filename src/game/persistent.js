// G9. A synchronous transaction boundary shared by the headless host and
// single-device games. Only the host chooses the clock, world and principal.
import {copy} from './game-data.js';

const limit=8*1024*1024;
const name=s=>typeof s==='string' && /^[a-zA-Z0-9_.:/-]{1,128}$/.test(s);
const integer=(n,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n) && n>=min && n<=max;
const clone=data=>copy(data,limit);
const small=data=>copy(data,4096,24);
const position=n=>integer(n,-2147483648,2147483647);
const order=(a,b)=>a.at-b.at || (a.id<b.id?-1:a.id>b.id?1:0);
const find=(rows,id)=>rows.find(row=>row.id===id);
function check(ok,label) {
  if (!ok) throw TypeError('Invalid persistent world '+label);
}
function add(time,delta) {
  check(integer(time+delta),'clock overflow');
  return time+delta;
}

export function createMemoryGameStore() {
  const records=new Map();
  return Object.freeze({
    load(key) {
      check(name(key),'key');
      return records.get(key)??null;
    },
    commit(key,expected,value) {
      check(name(key) && integer(expected,0,Number.MAX_SAFE_INTEGER-1),'revision');
      if ((records.get(key)?.version??0)!==expected) return false;
      records.set(key,Object.freeze({version:expected+1,value:clone(value)}));
      return true;
    },
  });
}

function index(rows,max) {
  check(Array.isArray(rows) && rows.length<=max,'collection');
  const ids=new Set();
  for (const row of rows) {
    check(name(row.id) && !ids.has(row.id),'duplicate or missing id');
    ids.add(row.id);
  }
  return ids;
}
function event(e) {
  check(name(e.id) && integer(e.at) && integer(e.every),'event');
  small(e.data);
}

// Validate a detached record on every load. Storage may be shared by hosts
// with different versions of the rules. Never initialize over a bad record.
function restore(raw,game,validate) {
  const w=clone(raw);
  check(w.format===1 && w.game===game && integer(w.time) && integer(w.serial) &&
    Object.hasOwn(w,'state') && (!validate || validate(w.state)===true),'save or game version');
  const ids=index(w.players,4096),occupied=new Set(),notices=new Set();
  for (const p of w.players) {
    check(integer(p.session,1) && integer(p.next,1) && integer(p.until) &&
      Array.isArray(p.notices) && p.notices.length<=64,'player');
    let last=0;
    for (const n of p.notices) {
      check(integer(n.id,last+1,w.serial) && !notices.has(n.id) && integer(n.at,0,w.time) &&
        (n.from===null || ids.has(n.from)),'notice');
      small(n.data);
      notices.add(n.id);
      last=n.id;
    }
  }
  index(w.structures,4096);
  for (const s of w.structures) {
    const key=s.x+','+s.y;
    check(position(s.x) && position(s.y) && !occupied.has(key) && ids.has(s.owner) &&
      integer(s.at,0,w.time),'structure');
    small(s.data);
    occupied.add(key);
  }
  index(w.events,512);
  for (const [i,e] of w.events.entries()) {
    event(e);
    check(!i || order(w.events[i-1],e)<0,'event order');
  }
  return w;
}

export function openPersistentWorld({key,game,store,initial,update,validate,project,
  clock=Date.now,leaseMs=60000,batch=64}) {
  check(name(key) && name(game) && typeof store?.load==='function' &&
    typeof store.commit==='function' && typeof update==='function' && typeof clock==='function' &&
    [validate,project].every(fn=>fn===undefined || typeof fn==='function') &&
    integer(leaseMs,1,86400000) && integer(batch,1,512),'options');
  let busy=false,closed=false,highWater=0;

  function exclusive(fn) {
    check(!closed && !busy,'closed or reentrant operation');
    busy=true;
    try {return fn();}
    finally {busy=false;}
  }
  function load() {
    const row=store.load(key);
    if (row===null) return null;
    check(integer(row.version,1),'storage revision');
    const value=restore(row.value,game,validate);
    highWater=Math.max(highWater,value.time);
    return {version:row.version,value};
  }
  function commit(version,value) {
    const result=store.commit(key,version,value);
    check(typeof result==='boolean','store response');
    return result;
  }
  function now() {
    const t=clock();
    check(integer(t),'clock');
    highWater=Math.max(t,highWater);
    return highWater;
  }
  exclusive(()=>{
    if (load()) return;
    const first=restore({format:1,game,time:now(),serial:0,state:initial,
      players:[],structures:[],events:[]},game,validate);
    if (!commit(0,first)) check(load(),'creation');
  });

  function run(w,player,data,at,eventId=null) {
    // Stage side effects as plain data. Aborted commands must also discard
    // structures, timers and notifications, including during a CAS retry.
    const draft={...w,players:w.players.slice(),events:w.events.slice(),structures:w.structures.slice()};
    let live=true;
    const active=()=>check(live,'expired context');
    const online=id=>(find(draft.players,id)?.until??0)>at;
    const ctx=Object.freeze({player,data,at,event:eventId,online,
      structures:Object.freeze(w.structures.slice()),
      schedule(id,when,payload,every=0) {
        active();
        if (!name(id) || !integer(when,at+1) || !integer(every) || !integer(when+every) ||
            draft.events.length>=512 || find(draft.events,id)) return false;
        draft.events.push({id,at:when,every,data:small(payload)});
        return true;
      },
      cancel(id) {
        active();
        const i=draft.events.findIndex(e=>e.id===id);
        if (i<0) return false;
        draft.events.splice(i,1);
        return true;
      },
      build(id,x,y,payload) {
        active();
        if (!player || !name(id) || !position(x) || !position(y) || draft.structures.length>=4096 ||
            draft.structures.some(s=>s.id===id || (s.x===x && s.y===y))) return false;
        draft.structures.push(Object.freeze({id,x,y,at,owner:player,data:small(payload)}));
        return true;
      },
      remove(id) {
        active();
        const i=draft.structures.findIndex(s=>s.id===id && (!player || s.owner===player));
        if (i<0) return false;
        draft.structures.splice(i,1);
        return true;
      },
      encounter(target,payload) {
        active();
        const p=find(draft.players,target);
        if (!p || online(target) || target===player || p.notices.length>=64) return false;
        const note={id:++draft.serial,from:player,at,data:small(payload)};
        draft.players[draft.players.indexOf(p)]={...p,notices:[...p.notices,note]};
        return true;
      },
    });
    let next;
    try { next=update(w.state,ctx); }
    finally { live=false; }
    if (next===undefined) return false;
    draft.state=copy(next,limit,31);
    draft.events.sort(order);
    Object.assign(w,draft);
    return true;
  }

  // Drain a bounded batch before changing presence or accepting another
  // move. Events use their scheduled time, even on a much later restart.
  function transaction(operation) {
    return exclusive(()=>{
      const requested=now();
      for (let attempt=0;attempt<8;attempt++) {
        const row=load();
        check(row,'missing save');
        const saved=row.value,time=Math.max(requested,saved.time);
        const w={...saved,time,events:saved.events.slice(),players:saved.players.slice()};
        let processed=0;
        while (processed<batch && w.events[0]?.at<=time) {
          const e=w.events.shift();
          if (e.every && integer(e.at+e.every)) w.events.push({...e,at:e.at+e.every});
          check(run(w,null,e.data,e.at,e.id),'rejected event');
          processed++;
        }
        const pending=w.events[0]?.at<=time;
        const accepted=!pending && operation?.(w);
        if (processed || accepted) {
          const value=restore(w,game,validate);
          if (!commit(row.version,value)) continue;
        }
        return {accepted,processed,pending,nextAt:w.events[0]?.at??null};
      }
      throw Error('Persistent world write conflict');
    });
  }

  function connect(id) {
    check(name(id),'player id');
    let session;
    const result=transaction(w=>{
      let p=find(w.players,id);
      if (!p && w.players.length>=4096) return false;
      const i=p?w.players.indexOf(p):w.players.length;
      p??={id,session:0,next:1,notices:[]};
      session=add(p.session,1);
      w.players[i]={...p,session,until:add(w.time,leaseMs)};
      return true;
    });
    if (!result.accepted) return null;
    const active=(p,t)=>p && p.session===session && p.until>t;
    function change(fn) {
      return transaction(w=>{
        const p=find(w.players,id);
        if (!active(p,w.time)) return false;
        const changed=fn(w,p);
        if (!changed) return false;
        w.players[w.players.indexOf(p)]=changed;
        return true;
      }).accepted===true;
    }
    return Object.freeze({id,
      read:()=>exclusive(()=>{
        const row=load();
        check(row,'missing save');
        const w=row.value,p=find(w.players,id);
        if (!active(p,Math.max(w.time,now()))) return null;
        const view=project?project(w.state,{player:id,structures:w.structures}):null;
        return Object.freeze({next:p.next,notices:p.notices,view:copy(view,limit)});
      }),
      act(sequence,data) {
        if (!integer(sequence,1)) return false;
        let payload;
        try {payload=small(data);} catch {return false;}
        return change((w,p)=>{
          if (p.next!==sequence || !run(w,id,payload,w.time)) return null;
          return {...p,next:add(p.next,1),until:add(w.time,leaseMs)};
        });
      },
      ack:notice=>change((w,p)=>integer(notice,1) && p.notices[0]?.id===notice ?
        {...p,notices:p.notices.slice(1)}:null),
      renew:()=>change((w,p)=>({...p,until:add(w.time,leaseMs)})),
      disconnect:()=>change((w,p)=>({...p,until:0})),
    });
  }

  return Object.freeze({
    connect,
    read:()=>exclusive(()=>{
      const row=load();
      check(row,'missing save');
      return row.value;
    }),
    advance() {
      const {processed,pending,nextAt}=transaction();
      return {processed,pending,nextAt};
    },
    close(){check(!busy,'busy');closed=true;},
  });
}
