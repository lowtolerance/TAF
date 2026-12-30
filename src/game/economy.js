// Quotes belong to the host. A buyer or seller supplies only item, quantity
// and container IDs. No price or account balance is accepted in a request.
import {copy} from './game-data.js';
import {exchangeItems,restoreInventory} from './inventory.js';

const table=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const fields=(x,keys)=>table(x) && Object.keys(x).every(k=>keys.includes(k));
const id=s=>typeof s==='string' && /^[a-zA-Z0-9_.:/-]{1,64}$/.test(s) &&
  !Object.hasOwn(Object.prototype,s) && s!=='prototype' && s!=='toJSON';
const has=(map,key)=>id(key) && Object.hasOwn(map,key);
const positive=n=>Number.isSafeInteger(n) && n>0;
const owned=new WeakMap();
function remember(s,vendor) {
  owned.set(s,vendor);
  return s;
}
function check(ok,what) {
  if (!ok) throw TypeError('Invalid economy '+what);
}
function read(input,vendor) {
  if (owned.get(input)===vendor) return input;
  const s=copy(input);
  check(fields(s,vendor?['version','inventory','balances','prices']:['version','inventory','balances']) &&
    s.version===1 && table(s.balances),'account');
  const inventory=restoreInventory(s.inventory);
  for (const [key,balance] of Object.entries(s.balances))
    check(id(key) && Number.isSafeInteger(balance) && balance>=0,'balance');
  if (vendor) {
    check(table(s.prices),'price list');
    for (const [item,p] of Object.entries(s.prices)) {
      check(has(s.inventory.items,item) && fields(p,['currency','buy','sell']) &&
        has(s.balances,p.currency) && (Object.hasOwn(p,'buy') || Object.hasOwn(p,'sell')) &&
        (!Object.hasOwn(p,'buy') || positive(p.buy)) &&
        (!Object.hasOwn(p,'sell') || positive(p.sell)),'price');
    }
  }
  return remember(Object.freeze({...s,inventory}),vendor);
}
export function createTrader(options) {
  const config=copy(options);
  check(fields(config,['inventory','balances']),'trader options');
  return read({version:1,...config},false);
}
export function createVendor(options) {
  const config=copy(options);
  check(fields(config,['inventory','balances','prices']),'vendor options');
  return read({version:1,...config},true);
}
export function restoreTrader(value) { return read(value,false); }
export function restoreVendor(value) { return read(value,true); }

function command(request,keys) {
  try {
    const input=copy(request,65536);
    return fields(input,keys)?input:null;
  } catch { return null; }
}
function offer(value) {
  if (!fields(value,['container','items','money'])) return null;
  const {container,items={},money={}}=value;
  if (!id(container) || !table(items) || !table(money) ||
    !Object.values(items).every(positive) || !Object.values(money).every(positive)) return null;
  return {container,items,money};
}

function settle(account,send,receive,goods) {
  if (!has(account.inventory.containers,send.container)) return null;
  const balances={...account.balances};
  for (const [key,n] of Object.entries(send.money)) {
    if (!has(balances,key) || balances[key]<n) return null;
    balances[key]-=n;
  }
  for (const [key,n] of Object.entries(receive.money)) {
    if (!has(balances,key) || !positive(balances[key]+n)) return null;
    balances[key]+=n;
  }
  const inventory=goods?exchangeItems(account.inventory,send.container,
    {take:send.items,give:receive.items}):account.inventory;
  if (!inventory) return null;
  const next=copy({...account,inventory,balances});
  // Keep the immutable inventory's identity for immediate count queries.
  return remember(Object.freeze({...next,inventory}),owned.get(account));
}
function exchange(left,right,a,b) {
  if (!a || !b) return null;
  const goods=[...Object.keys(a.items),...Object.keys(b.items)];
  if (!goods.length && !Object.keys(a.money).length && !Object.keys(b.money).length) return null;
  for (const item of goods) {
    if (!has(left.inventory.items,item) || !has(right.inventory.items,item) ||
      left.inventory.items[item].slot!==right.inventory.items[item].slot) return null;
  }
  const nextLeft=settle(left,a,b,goods.length);
  if (!nextLeft) return null;
  const nextRight=settle(right,b,a,goods.length);
  return nextRight?Object.freeze({left:nextLeft,right:nextRight}):null;
}

export function trade(left,right,request) {
  if (left===right) return null;
  const a=restoreTrader(left),b=restoreTrader(right);
  const c=command(request,['left','right']);
  return c?exchange(a,b,offer(c.left),offer(c.right)):null;
}

function shop(hero,vendor,request,direction) {
  const a=restoreTrader(hero),b=restoreVendor(vendor);
  const input=command(request,['item','count','container','store']);
  if (!input) return null;
  const {item,count=1,container,store}=input;
  if (!has(b.prices,item) || !positive(count)) return null;
  const price=b.prices[item];
  if (!Object.hasOwn(price,direction)) return null;
  const total=count*price[direction];
  if (!positive(total)) return null;
  const payment={money:{[price.currency]:total}},goods={items:{[item]:count}};
  const result=exchange(a,b,
    offer({container,...(direction==='buy'?payment:goods)}),
    offer({container:store,...(direction==='buy'?goods:payment)}));
  return result?Object.freeze({hero:result.left,vendor:result.right}):null;
}
export function buyItem(hero,vendor,request) { return shop(hero,vendor,request,'buy'); }
export function sellItem(hero,vendor,request) { return shop(hero,vendor,request,'sell'); }
