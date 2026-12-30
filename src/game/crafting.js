import {copy} from './game-data.js';
import {exchangeItems,restoreInventory} from './inventory.js';

function check(ok) {
  if (!ok) throw TypeError('Invalid crafting data');
}
const count=n=>Number.isSafeInteger(n) && n>0;
const key=k=>typeof k==='string' && /^[a-zA-Z0-9_.:/-]{1,64}$/.test(k) && !(k in Object.prototype);
const object=value=>value!==null && typeof value==='object' && !Array.isArray(value);
function materials(list) {
  check(object(list) && Object.keys(list).length>0);
  for (const [item,n] of Object.entries(list)) check(key(item) && count(n));
}
function batch(list,n) {
  return Object.fromEntries(Object.entries(list).map(([item,amount])=>{
    check(count(amount*n));
    return [item,amount*n];
  }));
}

// A workshop owns one production line. Put its entire state in the host's
// transaction. Collecting or cancelling consumes the job on that revision.
export function createWorkshop(definitions) {
  const recipes=copy(definitions);
  check(object(recipes) && Object.keys(recipes).length>0);
  for (const [name,r] of Object.entries(recipes)) {
    check(key(name) && object(r) && Object.keys(r).every(k=>['ingredients','products','ticks'].includes(k)));
    materials(r.ingredients);
    materials(r.products);
    check(r.ticks===undefined || count(r.ticks));
  }
  const owned=new WeakSet();
  function state(inventory,job=null) {
    const s=Object.freeze({version:1,inventory,job:job && Object.freeze(job)});
    owned.add(s);
    return s;
  }
  function recipe(inventory,container,id,n) {
    check(key(id) && Object.hasOwn(recipes,id) && count(n) &&
      key(container) && Object.hasOwn(inventory.stock,container));
    const r=recipes[id];
    for (const item of [...Object.keys(r.ingredients),...Object.keys(r.products)])
      check(Object.hasOwn(inventory.items,item));
    const ticks=(r.ticks??0)*n;
    check(Number.isSafeInteger(ticks));
    return {take:batch(r.ingredients,n),give:batch(r.products,n),ticks};
  }
  function restore(snapshot) {
    if (owned.has(snapshot)) return snapshot;
    // Leave room for the job around a maximum-size inventory. The inner
    // inventory still goes through its own size and structural checks.
    const s=copy(snapshot,1048576+1024);
    check(object(s) && s.version===1 && Object.keys(s).length===3);
    const inventory=restoreInventory(s.inventory),j=s.job;
    if (j!==null) {
      check(object(j) && Object.keys(j).length===4);
      const r=recipe(inventory,j.container,j.recipe,j.count);
      check(r.ticks>0 && Number.isSafeInteger(j.remaining) && j.remaining>=0 && j.remaining<=r.ticks);
      check(exchangeItems(inventory,j.container,{give:r.take}));
      check(exchangeItems(inventory,j.container,{give:r.give}));
    }
    return state(inventory,j);
  }
  function start(snapshot,container,id,n=1) {
    const s=restore(snapshot);
    if (s.job) return null;
    const {take,give,ticks}=recipe(s.inventory,container,id,n);
    // Reserve inputs only if the eventual product fits. The inventory is
    // part of this snapshot and remains locked until the work is settled.
    const result=exchangeItems(s.inventory,container,{take,give});
    if (!result || !ticks) return result && state(result);
    const reserved=exchangeItems(s.inventory,container,{take});
    return reserved && state(reserved,{container,recipe:id,count:n,remaining:ticks});
  }
  function advance(snapshot,ticks=1) {
    check(Number.isSafeInteger(ticks) && ticks>=0);
    const s=restore(snapshot),j=s.job;
    if (!j || !ticks || !j.remaining) return s;
    return state(s.inventory,{...j,remaining:Math.max(0,j.remaining-ticks)});
  }
  function settle(snapshot,cancel) {
    const s=restore(snapshot),j=s.job;
    if (!j || (j.remaining>0)!==cancel) return null;
    const {take,give}=recipe(s.inventory,j.container,j.recipe,j.count);
    const inv=exchangeItems(s.inventory,j.container,{give:cancel?take:give});
    return inv && state(inv);
  }
  return Object.freeze({recipes,open:inventory=>state(restoreInventory(inventory)),restore,start,advance,
    cancel:s=>settle(s,true),collect:s=>settle(s,false)});
}
