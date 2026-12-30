import test from 'node:test';
import assert from 'node:assert/strict';
import {createInventory,equipItem} from '@lowtolerance/taf/game/inventory';
import {createTrader,restoreTrader,createVendor,restoreVendor,buyItem,sellItem,trade}
  from '@lowtolerance/taf/game/economy';

const inventory=(bag={},space=2)=>createInventory({
  items:{mail:{slot:'body'},ore:{stack:4},gem:{}},containers:{bag:space},stock:{bag},
});
const player=(bag={},gold=20,space=2)=>createTrader({inventory:inventory(bag,space),balances:{gold,salt:5}});
const prices={mail:{currency:'gold',buy:8,sell:4},ore:{currency:'salt',buy:2}};
const shop=(gold=0)=>createVendor({inventory:inventory({mail:1,ore:4},3),balances:{gold,salt:0},prices});
const order={item:'mail',container:'bag',store:'bag'};

test('the shop conserves balances and stock across partial sales, buyback and JSON reload',()=>{
  const first=buyItem(player(),shop(),order);
  assert.deepEqual(first.hero.balances,{gold:12,salt:5});
  assert.deepEqual(first.vendor.balances,{gold:8,salt:0});
  assert.deepEqual(first.hero.inventory.stock.bag,{mail:1});
  assert.equal(buyItem(first.hero,first.vendor,order),null);
  const hero=restoreTrader(JSON.parse(JSON.stringify(first.hero)));
  const vendor=restoreVendor(JSON.parse(JSON.stringify(first.vendor)));
  const second=buyItem(hero,vendor,{...order,item:'ore',count:2});
  assert.deepEqual(second.vendor.inventory.stock.bag,{ore:2});
  assert.deepEqual(second.hero.inventory.stock.bag,{mail:1,ore:2});
  assert.deepEqual(second.hero.balances,{gold:12,salt:1});
  assert.equal(sellItem(second.hero,second.vendor,{...order,item:'ore'}),null);
  const last=sellItem(second.hero,second.vendor,order);
  assert.deepEqual(last.hero.balances,{gold:16,salt:1});
  assert.deepEqual(last.vendor.balances,{gold:4,salt:4});
  assert.deepEqual(last.vendor.inventory.stock.bag,{ore:2,mail:1});
  assert.equal(last.vendor.prices.mail.buy,8);
});

test('a denied vendor command cannot invent stock, quote, room, equipment or funds',()=>{
  const hero=player(),vendor=shop();
  for (const bad of [{count:0},{count:-1},{count:.5},{count:2},{count:2**51},
    {container:'nowhere'},{store:'none'},{item:'gem'},{item:'constructor'},{buy:0},
    {currency:'salt'},{balances:{gold:999}},{price:1}])
    assert.equal(buyItem(hero,vendor,{...order,...bad}),null);
  assert.equal(buyItem(player({},7),vendor,order),null);
  assert.equal(buyItem(player({ore:8}),vendor,order),null);
  assert.equal(sellItem(player({mail:1}),vendor,order),null);
  const worn=equipItem(player({mail:1}).inventory,'bag','mail');
  assert.equal(sellItem({...hero,inventory:worn},shop(100),order),null);
  assert.equal(buyItem(hero,shop(Number.MAX_SAFE_INTEGER),order),null);
  assert.equal(vendor.inventory.stock.bag.mail,1);
  assert.equal(hero.balances.gold,20);
});

test('peer trading supports mixed currencies, barter and full containers',()=>{
  const a=player({ore:4},10,1),b=player({gem:1},2,1);
  const left={container:'bag',items:{ore:4},money:{gold:4}};
  const right={container:'bag',items:{gem:1},money:{salt:3}};
  const t=trade(a,b,{left,right});
  assert.ok(Object.isFrozen(t.left.inventory.stock.bag));
  assert.deepEqual(t.left.inventory.stock.bag,{gem:1});
  assert.deepEqual(t.right.inventory.stock.bag,{ore:4});
  assert.deepEqual(t.left.balances,{gold:6,salt:8});
  assert.deepEqual(t.right.balances,{gold:6,salt:2});
  const transfer=trade(t.left,t.right,{left:{container:'bag'},right:{container:'bag',money:{gold:6}}});
  assert.equal(transfer.left.balances.gold,12);
  assert.equal(transfer.right.balances.gold,0);
  assert.equal(trade(a,b,{left:{...left,items:{ore:3}},right}),null);
  assert.equal(trade(a,b,{left,right:{...right,money:{gold:3}}}),null);
  assert.equal(trade(a,b,{left,right:{...right,money:{clay:1}}}),null);
  assert.equal(trade(a,a,{left,right}),null);
  assert.equal(trade(a,b,{left:{container:'bag'},right:{container:'bag'}}),null);
  assert.equal(trade(a,b,{left,right:{...right,money:{salt:-2}}}),null);
  assert.equal(a.balances.gold,10);
  assert.equal(b.balances.gold,2);
});

test('vendor prices and accepted currencies survive validation without widening authority',()=>{
  const vendor=shop();
  assert.throws(()=>restoreTrader(vendor));
  assert.throws(()=>restoreVendor(player()));
  assert.throws(()=>restoreTrader({...player(),balances:{gold:-3}}));
  for (const p of [{currency:'gold'},{currency:'salt',buy:0},{currency:'gold',sell:1.1},
    {currency:'ore',sell:1},{currency:'gold',sell:1,tax:3}])
    assert.throws(()=>restoreVendor({...vendor,prices:{mail:p}}));
  assert.throws(()=>restoreVendor({...vendor,prices:{potion:prices.ore}}));
  const reject=createTrader({inventory:inventory(),balances:{salt:0}});
  assert.equal(buyItem(reject,vendor,order),null);
  const helmet=createTrader({inventory:createInventory({
    items:{mail:{slot:'head'}},containers:{bag:1},
  }),balances:{gold:50}});
  assert.equal(buyItem(helmet,vendor,order),null);
  let read=false;
  assert.equal(buyItem(player(),vendor,{get item(){read=true;return 'mail';}}),null);
  assert.equal(read,false);
});

test('alternating full-stack trades preserve supply and replay identically after reload',()=>{
  let left=player({ore:4},20,1),right=player({gem:1},10,1);
  const start={left,right};
  const ask={container:'bag',items:{ore:4},money:{salt:2}};
  const bid={container:'bag',items:{gem:1},money:{gold:3}};
  for (let i=0;i<20;i++) {
    const offer=i%2?{left:bid,right:ask}:{left:ask,right:bid};
    const next=trade(left,right,offer);
    assert.ok(next);
    const reload=x=>JSON.parse(JSON.stringify(x));
    assert.deepEqual(next,trade(reload(left),reload(right),offer));
    ({left,right}=next);
    assert.equal(left.balances.gold+right.balances.gold,30);
    assert.equal(left.balances.salt+right.balances.salt,10);
    assert.throws(()=>restoreVendor(left));
    assert.throws(()=>{right.balances.gold=42;});
  }
  assert.deepEqual({left,right},start);
});
