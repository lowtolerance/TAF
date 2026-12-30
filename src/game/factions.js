import {copy} from './game-data.js';

const name=s=>typeof s==='string' && /^[a-zA-Z0-9_.:/-]{1,128}$/.test(s) &&
  !['__proto__','constructor','prototype','toJSON'].includes(s);
const record=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const scoreValue=n=>Number.isInteger(n) && n>=-100 && n<=100;
const pair=(a,b)=>a<b?a+'|'+b:b+'|'+a;
function check(ok,what) {
  if (!ok) throw TypeError('Invalid faction '+what);
}

// A player's reputation and treaties between groups are independent. Never
// infer a third alliance or silently penalize a player's other standings.
export function createFactions(ids,options={}) {
  const roster=copy(ids,16384);
  check(Array.isArray(roster) && roster.length>0 && roster.length<=64 &&
    roster.every(name) && new Set(roster).size===roster.length,'roster');
  const settings=copy(options,1024);
  check(record(settings) && Object.keys(settings).every(k=>k==='alliedAt' || k==='hostileAt'),'settings');
  const {alliedAt=25,hostileAt=-25}=settings;
  check(scoreValue(alliedAt) && scoreValue(hostileAt) && alliedAt>0 && hostileAt<0,'thresholds');
  const members=new Set(roster);
  const snapshots=new WeakSet();
  function snapshot(scores,relations) {
    const value=Object.freeze({version:1,scores:Object.freeze(scores),relations:Object.freeze(relations)});
    snapshots.add(value);
    return value;
  }
  function start() {
    return snapshot(Object.fromEntries(roster.map(id=>[id,0])),{});
  }
  function restore(value) {
    if (snapshots.has(value)) return value;
    const s=copy(value);
    check(record(s) && Object.keys(s).length===3 && s.version===1 && record(s.scores) &&
      record(s.relations),'save');
    check(Object.keys(s.scores).length===roster.length && roster.every(id=>
      Object.hasOwn(s.scores,id) && scoreValue(s.scores[id])),'scores');
    for (const [key,stance] of Object.entries(s.relations)) {
      const [a,b]=key.split('|');
      check(members.has(a) && members.has(b) && a<b && key===pair(a,b) &&
        (stance==='allied' || stance==='hostile'),'treaty');
    }
    snapshots.add(s);
    return s;
  }
  function score(value,id) {
    check(members.has(id),'id');
    return restore(value).scores[id];
  }
  function stance(value,id) {
    const n=score(value,id);
    return n>=alliedAt?'allied':n<=hostileAt?'hostile':'neutral';
  }
  function adjust(value,id,delta) {
    const prior=restore(value),before=score(prior,id);
    check(Number.isSafeInteger(delta),'change');
    const after=Math.max(-100,Math.min(100,before+delta));
    return before===after?prior:snapshot({...prior.scores,[id]:after},prior.relations);
  }
  function relation(value,a,b) {
    check(members.has(a) && members.has(b),'pair');
    const {relations}=restore(value);
    return a===b?'allied':relations[pair(a,b)]??'neutral';
  }
  function relate(value,a,b,stance) {
    const prior=restore(value);
    check(a!==b && ['allied','neutral','hostile'].includes(stance),'stance');
    if (relation(prior,a,b)===stance) return prior;
    const next={...prior.relations},key=pair(a,b);
    if (stance==='neutral') delete next[key];
    else next[key]=stance;
    return snapshot(prior.scores,next);
  }
  return Object.freeze({start,restore,score,stance,adjust,relation,relate});
}
