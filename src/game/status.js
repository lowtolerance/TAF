import {copy} from './game-data.js';

const record=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const name=s=>typeof s==='string' && /^[a-zA-Z0-9_.:/-]{1,64}$/.test(s) &&
  !Object.hasOwn(Object.prototype,s) && s!=='prototype' && s!=='toJSON';
const positive=n=>Number.isSafeInteger(n) && n>0;
// Even 64 simultaneous effects at 256 stacks each have exact per-tick
// totals. Longer accumulation still needs a safe-integer check.
const amount=n=>Number.isInteger(n) && Math.abs(n)<=0x7fffffff;
const fields=['id','duration','maxStacks','damage','healing','modifiers'];
function check(ok) {
  if (!ok) throw TypeError('Invalid game status data');
}
function exact(n) {
  if (!Number.isSafeInteger(n)) throw RangeError('Game status total out of range');
  return n;
}

function validateEffect(e) {
  check(record(e) && name(e.id) && positive(e.duration) && positive(e.maxStacks) &&
    e.maxStacks<=256 && positive(e.stacks) && e.stacks<=e.maxStacks &&
    amount(e.damage) && e.damage>=0 && amount(e.healing) && e.healing>=0 &&
    record(e.modifiers) && Object.keys(e.modifiers).length<=32);
  for (const [stat,n] of Object.entries(e.modifiers)) check(name(stat) && amount(n));
}
function validate(value) {
  const s=copy(value,262144,6);
  check(record(s) && s.version===1 && Object.keys(s).length===2 &&
    Array.isArray(s.active) && s.active.length<=64);
  const seen=new Set();
  for (const effect of s.active) {
    validateEffect(effect);
    check(Object.keys(effect).length===fields.length+1 && !seen.has(effect.id));
    seen.add(effect.id);
  }
  return s.active;
}
function seal(active) {
  return Object.freeze({version:1,active:Object.freeze(active)});
}

export function createStatuses() {
  return seal([]);
}
export function applyStatus(state,definition) {
  const active=validate(state).slice(),def=copy(definition,8192,4);
  check(record(def) && Object.keys(def).every(key=>fields.includes(key)));
  const i=active.findIndex(e=>e.id===def.id);
  if (i===-1 && active.length===64) throw RangeError('Too many active statuses');
  const effect={maxStacks:1,damage:0,healing:0,modifiers:Object.freeze({}),...def,stacks:1};
  validateEffect(effect);
  // Reapplication keeps the original slot. The latest definition governs
  // the entire stack, including duration, potency and any reduced stack cap.
  if (i>=0) effect.stacks=Math.min(active[i].stacks+1,effect.maxStacks);
  active[i<0?active.length:i]=Object.freeze(effect);
  return seal(active);
}
export function clearStatus(state,id) {
  check(name(id));
  return seal(validate(state).filter(effect=>effect.id!==id));
}
export function statusValue(state,stat,base) {
  check(name(stat) && Number.isSafeInteger(base));
  let delta=0;
  for (const {modifiers,stacks} of validate(state)) {
    if (Object.hasOwn(modifiers,stat)) delta+=modifiers[stat]*stacks;
  }
  return exact(base+delta);
}
export function advanceStatuses(state,ticks=1) {
  check(Number.isSafeInteger(ticks) && ticks>=0);
  const active=[],done=[];
  let damage=0,healing=0;
  for (const effect of validate(state)) {
    const pulses=Math.min(effect.duration,ticks);
    damage+=effect.damage*effect.stacks*pulses;
    healing+=effect.healing*effect.stacks*pulses;
    if (effect.duration<=ticks) done.push(effect);
    else active.push(Object.freeze({...effect,duration:effect.duration-ticks}));
  }
  const expired=done.sort((a,b)=>a.duration-b.duration).map(e=>e.id);
  return Object.freeze({state:seal(active),damage:exact(damage),healing:exact(healing),
    expired:Object.freeze(expired)});
}
