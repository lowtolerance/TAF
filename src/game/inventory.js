// One count per item per container. Materialize stacks for a view only.
// Equipment is a second location, so a worn item cannot also be traded.
import {copy} from './game-data.js';

const positive=n=>Number.isSafeInteger(n) && n>0;
const table=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const id=s=>typeof s==='string' && /^[a-zA-Z0-9_.:/-]{1,64}$/.test(s) &&
  !Object.hasOwn(Object.prototype,s) && s!=='prototype' && s!=='toJSON';
const fields=(x,keys)=>table(x) && Object.keys(x).every(k=>keys.includes(k));
const has=(map,key)=>id(key) && Object.hasOwn(map,key);
// Looking up ten counts for a HUD should only validate a new save once.
// Never cache caller-owned objects, even when their root is frozen.
const owned=new WeakSet();
function remember(s) {
  owned.add(s);
  return s;
}
function check(ok,what) {
  if (!ok) throw TypeError('Invalid inventory '+what);
}

function counts(items,stock) {
  return table(stock) && Object.entries(stock).every(([key,n])=>has(items,key) && positive(n));
}
function fits(s,container,stock) {
  let free=s.containers[container];
  for (const [item,n] of Object.entries(stock)) {
    free-=Math.ceil(n/(s.items[item].stack??1));
    if (free<0) return false;
  }
  return true;
}

export function restoreInventory(snapshot) {
  if (owned.has(snapshot)) return snapshot;
  const s=copy(snapshot);
  check(fields(s,['version','items','containers','stock','equipped']) && s.version===1 &&
    table(s.items) && table(s.containers) && table(s.stock) && table(s.equipped),'snapshot');
  for (const [key,item] of Object.entries(s.items)) {
    check(id(key) && fields(item,['slot','stack']) &&
      (!Object.hasOwn(item,'slot') || id(item.slot)) &&
      (!Object.hasOwn(item,'stack') || positive(item.stack)),'item definition');
  }
  const containers=Object.entries(s.containers);
  check(containers.length>0 && containers.length===Object.keys(s.stock).length,'container list');
  for (const [key,size] of containers) {
    check(id(key) && positive(size) && size<=4096 && counts(s.items,s.stock[key]) &&
      fits(s,key,s.stock[key]),'container');
  }
  for (const [slot,key] of Object.entries(s.equipped))
    check(has(s.items,key) && s.items[key].slot===slot,'equipment');
  return remember(s);
}

export function createInventory(options) {
  const config=copy(options);
  check(fields(config,['items','containers','stock']) && table(config.containers),'options');
  const {items,containers,stock={}}=config;
  check(table(stock),'stock');
  const initial={...stock};
  for (const key of Object.keys(containers))
    if (!Object.hasOwn(initial,key)) initial[key]={};
  return restoreInventory({version:1,items,containers,stock:initial,equipped:{}});
}

export function inventoryCount(state,container,item) {
  const s=restoreInventory(state);
  check(has(s.containers,container) && has(s.items,item),'lookup');
  return s.stock[container][item]??0;
}

export function inventoryStacks(state,container) {
  const s=restoreInventory(state);
  check(has(s.containers,container),'lookup');
  const stacks=[];
  for (const item of Object.keys(s.stock[container]).sort()) {
    const stack=s.items[item].stack??1;
    for (let n=s.stock[container][item];n>0;n-=stack)
      stacks.push(Object.freeze({item,count:Math.min(n,stack)}));
  }
  return Object.freeze(stacks);
}

// Debit before credit. An output can use the space freed by an input, but
// cannot count toward its own recipe. Only the completed result is visible.
function change(s,container,take,give) {
  if (!has(s.containers,container) || !counts(s.items,take) || !counts(s.items,give)) return null;
  const stock={...s.stock[container]};
  for (const [key,n] of Object.entries(take)) {
    if ((stock[key]??0)<n) return null;
    if (stock[key]===n) delete stock[key];
    else stock[key]-=n;
  }
  for (const [key,n] of Object.entries(give)) {
    const total=(stock[key]??0)+n;
    if (!positive(total)) return null;
    stock[key]=total;
  }
  return fits(s,container,stock)?stock:null;
}

function finish(s,stock,equipped=s.equipped) {
  return remember(copy({...s,stock:{...s.stock,...stock},equipped}));
}
export function exchangeItems(state,container,request) {
  const s=restoreInventory(state);
  let action;
  try { action=copy(request); } catch { return null; }
  if (!fields(action,['take','give'])) return null;
  const {take={},give={}}=action;
  const stock=change(s,container,take,give);
  if (!stock || (!Object.keys(take).length && !Object.keys(give).length)) return null;
  return finish(s,{[container]:stock});
}

export function addItem(state,container,item,count=1) {
  return exchangeItems(state,container,{give:id(item)?{[item]:count}:{}});
}
export function removeItem(state,container,item,count=1) {
  return exchangeItems(state,container,{take:id(item)?{[item]:count}:{}});
}
export function moveItem(state,from,to,item,count=1) {
  const s=restoreInventory(state);
  if (from===to || !id(item)) return null;
  const units={[item]:count};
  const left=change(s,from,units,{}),right=change(s,to,{},units);
  return left && right?finish(s,{[from]:left,[to]:right}):null;
}

export function equipItem(state,container,item) {
  const s=restoreInventory(state);
  if (!has(s.items,item)) return null;
  const slot=s.items[item].slot;
  if (!slot || s.equipped[slot]===item) return null;
  const old=s.equipped[slot];
  const stock=change(s,container,{[item]:1},old?{[old]:1}:{});
  return stock?finish(s,{[container]:stock},{...s.equipped,[slot]:item}):null;
}
export function unequipItem(state,slot,container) {
  const s=restoreInventory(state);
  if (!has(s.equipped,slot)) return null;
  const equipped={...s.equipped};
  const stock=change(s,container,{},{[equipped[slot]]:1});
  delete equipped[slot];
  return stock?finish(s,{[container]:stock},equipped):null;
}
