import {copy} from './game-data.js';

const name=s=>typeof s==='string' && /^[a-zA-Z0-9_.:/-]{1,128}$/.test(s);
const record=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const positive=n=>Number.isSafeInteger(n) && n>0;
function check(ok,what) {
  if (!ok) throw TypeError('Invalid quest '+what);
}

// Each key in objectives is a host event. Only accepted quests record it.
// Availability and completion are derived, never saved as separate flags.
export function createQuests(definitions) {
  const book=copy(definitions);
  check(record(book),'book');
  const ids=Object.keys(book);
  check(ids.length>0 && ids.length<=256,'count');
  const known=id=>name(id) && Object.hasOwn(book,id);
  const listeners=new Map();
  let count=0;
  for (const [id,quest] of Object.entries(book)) {
    check(name(id) && record(quest) &&
      Object.keys(quest).every(k=>k==='requires' || k==='objectives'),'definition');
    const {requires=[],objectives}=quest;
    check(Array.isArray(requires) && requires.every(known) &&
      new Set(requires).size===requires.length,'prerequisites');
    check(record(objectives) && Object.keys(objectives).length>0,'objectives');
    for (const [event,goal] of Object.entries(objectives)) {
      check(name(event) && positive(goal) && ++count<=4096,'objective');
      if (!listeners.has(event)) listeners.set(event,[]);
      listeners.get(event).push(id);
    }
  }
  const path=new Set(),visited=new Set();
  function visit(id) {
    if (visited.has(id)) return;
    check(!path.has(id),'dependency cycle');
    path.add(id);
    for (const parent of book[id].requires??[]) visit(parent);
    path.delete(id);
    visited.add(id);
  }
  for (const id of ids) visit(id);

  const complete=(progress,id)=>Object.hasOwn(progress,id) &&
    Object.entries(book[id].objectives).every(([event,goal])=>progress[id][event]===goal);
  const unlocked=(progress,id)=>(book[id].requires??[]).every(parent=>complete(progress,parent));
  const snapshots=new WeakSet();
  function snapshot(progress) {
    const log=Object.freeze({version:1,progress:Object.freeze(progress)});
    snapshots.add(log);
    return log;
  }
  function restore(value) {
    if (snapshots.has(value)) return value;
    const log=copy(value);
    check(record(log) && log.version===1 && record(log.progress) && Object.keys(log).length===2,'save');
    const {progress}=log;
    for (const [id,row] of Object.entries(progress)) {
      check(known(id) && record(row),'entry');
      const goals=book[id].objectives;
      check(Object.keys(row).length===Object.keys(goals).length &&
        Object.entries(goals).every(([event,n])=>Object.hasOwn(row,event) &&
          Number.isSafeInteger(row[event]) && row[event]>=0 && row[event]<=n),'counters');
    }
    check(Object.keys(progress).every(id=>unlocked(progress,id)),'locked entry');
    snapshots.add(log);
    return log;
  }
  function status(value,id) {
    const {progress}=restore(value);
    check(known(id),'id');
    if (Object.hasOwn(progress,id)) return complete(progress,id)?'complete':'active';
    return unlocked(progress,id)?'available':'locked';
  }
  function accept(value,id) {
    const log=restore(value);
    check(status(log,id)==='available','acceptance');
    const row=Object.fromEntries(Object.keys(book[id].objectives).map(event=>[event,0]));
    return snapshot({...log.progress,[id]:Object.freeze(row)});
  }
  function trigger(value,event,amount=1) {
    const log=restore(value);
    check(name(event) && positive(amount),'event');
    let next;
    for (const id of listeners.get(event)??[]) {
      if (!Object.hasOwn(log.progress,id)) continue;
      const row=log.progress[id],left=book[id].objectives[event]-row[event];
      if (!left) continue;
      next??={...log.progress};
      next[id]=Object.freeze({...row,[event]:row[event]+Math.min(amount,left)});
    }
    return next?snapshot(next):log;
  }
  function objectives(value,id) {
    const {progress}=restore(value);
    check(known(id),'id');
    return Object.freeze(Object.entries(book[id].objectives).map(([event,goal])=>
      Object.freeze({event,goal,count:Object.hasOwn(progress,id)?progress[id][event]:0})));
  }
  return Object.freeze({start:()=>snapshot({}),restore,status,accept,trigger,objectives});
}
