import {copy} from './game-data.js';

const natural=n=>Number.isSafeInteger(n) && n>=0;
const record=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const name=s=>typeof s==='string' && /^[a-zA-Z0-9_.:/-]{1,64}$/.test(s) &&
  !Object.hasOwn(Object.prototype,s) && s!=='prototype' && s!=='toJSON';
function check(ok) {
  if (!ok) throw TypeError('Invalid game ability data');
}
function amounts(map,known) {
  check(record(map));
  const keys=Object.keys(map);
  check(keys.length<=256);
  for (const k of keys) check(name(k) && natural(map[k]) && (!known || Object.hasOwn(known,k)));
  return keys;
}

function validate(value) {
  const s=copy(value,131072,4);
  check(record(s) && s.version===1 && Object.keys(s).length===4);
  const keys=amounts(s.maximum);
  check(amounts(s.resources,s.maximum).length===keys.length);
  for (const k of keys) check(s.resources[k]<=s.maximum[k]);
  for (const id of amounts(s.cooldowns)) check(s.cooldowns[id]>0);
  return s;
}
function seal(maximum,resources,cooldowns) {
  return Object.freeze({version:1,maximum,resources:Object.freeze(resources),cooldowns:Object.freeze(cooldowns)});
}

export function createAbilities(maximum,initial={}) {
  const limits=copy(maximum,32768),values=copy(initial,32768);
  amounts(limits);
  for (const k of amounts(values,limits)) check(values[k]<=limits[k]);
  return seal(limits,{...limits,...values},{});
}

function prepare(s,input) {
  const def=copy(input,65536,10);
  check(record(def) && Object.keys(def).every(k=>['id','cooldown','cost','effects'].includes(k)));
  const {id,cost={},cooldown=0,effects}=def;
  check(name(id) && natural(cooldown) && Array.isArray(effects) && effects.length<=128 &&
    effects.every(e=>record(e) && name(e.kind)));
  const missing={};
  for (const k of amounts(cost,s.maximum)) {
    if (cost[k]>s.resources[k]) missing[k]=cost[k]-s.resources[k];
  }
  const left=Object.hasOwn(s.cooldowns,id)?s.cooldowns[id]:0;
  if (cooldown && !left && Object.keys(s.cooldowns).length>=256)
    throw RangeError('Too many ability timers');
  return {id,cost,cooldown,effects,left,missing,ready:left===0 && !Object.keys(missing).length};
}
export function checkAbility(state,definition) {
  const {ready,left,missing}=prepare(validate(state),definition);
  return Object.freeze({ready,cooldown:left,missing:Object.freeze(missing)});
}
export function useAbility(state,definition) {
  const s=validate(state);
  const {id,cost,cooldown,effects,ready}=prepare(s,definition);
  if (!ready) return null;
  const resources={...s.resources},cooldowns={...s.cooldowns};
  for (const [k,n] of Object.entries(cost)) resources[k]-=n;
  if (cooldown) cooldowns[id]=cooldown;
  return Object.freeze({state:seal(s.maximum,resources,cooldowns),effects});
}

export function advanceAbilities(state,regen={},ticks=1) {
  const s=validate(state),rates=copy(regen,32768);
  check(natural(ticks));
  const resources={...s.resources},cooldowns={};
  for (const k of amounts(rates,s.maximum)) {
    // Any product larger than a safe integer necessarily fills this pool.
    resources[k]+=Math.min(s.maximum[k]-resources[k],rates[k]*ticks);
  }
  for (const [id,left] of Object.entries(s.cooldowns)) if (left>ticks) cooldowns[id]=left-ticks;
  return seal(s.maximum,resources,cooldowns);
}
