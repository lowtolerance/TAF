import test from 'node:test';
import assert from 'node:assert/strict';
import {createInventory,restoreInventory,inventoryCount,inventoryStacks,
  addItem,removeItem,exchangeItems,moveItem,equipItem,unequipItem} from '@lowtolerance/taf/game/inventory';

const items={mail:{slot:'body'},cloak:{slot:'body',stack:2},ring:{slot:'hand'},herb:{stack:3}};
const setup=(stock={},containers={bag:2,vault:3})=>createInventory({items,containers,stock});

test('stacks are compact, sorted and reconstructed from JSON',()=>{
  const stock={bag:{herb:3,cloak:2}};
  const before=setup(stock);
  stock.bag.herb=0;
  assert.equal(inventoryCount(before,'bag','herb'),3);
  assert.equal(inventoryCount(before,'vault','herb'),0);
  assert.equal(addItem(before,'bag','herb'),null);
  assert.deepEqual(inventoryStacks(before,'bag'),[{item:'cloak',count:2},{item:'herb',count:3}]);
  const after=addItem(moveItem(before,'bag','vault','herb',2),'vault','herb',5);
  assert.deepEqual(inventoryStacks(after,'vault').map(stack=>stack.count),[3,3,1]);
  assert.equal(inventoryCount(after,'bag','herb'),1);
  assert.ok(Object.isFrozen(after.stock.vault));
  assert.deepEqual(restoreInventory(JSON.parse(JSON.stringify(after))),after);
  assert.deepEqual(removeItem(after,'bag','herb').stock.bag,{cloak:2});
});

test('failed transfers and swaps leave both containers unchanged',()=>{
  const state=setup({bag:{mail:1,ring:1},vault:{herb:7}});
  assert.equal(moveItem(state,'bag','vault','mail'),null);
  assert.equal(moveItem(state,'bag','vault','ring',2),null);
  assert.equal(moveItem(state,'bag','bag','mail'),null);
  assert.equal(moveItem(state,'bag','chest','mail'),null);
  assert.deepEqual(state.stock,{bag:{mail:1,ring:1},vault:{herb:7}});
});

test('equipping moves one item and swapping tests the room left for the old armor',()=>{
  const before=setup({bag:{mail:1},vault:{cloak:2}},{bag:1,vault:1});
  const worn=equipItem(before,'bag','mail');
  assert.equal(worn.equipped.body,'mail');
  assert.deepEqual(worn.stock.bag,{});
  assert.equal(removeItem(worn,'bag','mail'),null);
  assert.equal(equipItem(worn,'vault','cloak'),null);
  assert.equal(unequipItem(worn,'body','vault'),null);
  const swap=equipItem(removeItem(worn,'vault','cloak'),'vault','cloak');
  assert.equal(swap.equipped.body,'cloak');
  assert.deepEqual(swap.stock.vault,{mail:1});
  const bare=unequipItem(swap,'body','bag');
  assert.deepEqual(bare.equipped,{});
  assert.equal(bare.stock.bag.cloak,1);
  assert.equal(unequipItem(bare,'body','bag'),null);
  assert.equal(equipItem(setup({bag:{herb:1}}),'bag','herb'),null);
});

test('exchange debits all inputs before allocating outputs in freed space',()=>{
  const state=setup({bag:{herb:3,ring:1}});
  assert.equal(exchangeItems(state,'bag',{take:{herb:4},give:{herb:1}}),null);
  assert.equal(exchangeItems(state,'bag',{take:{herb:1},give:{mail:1}}),null);
  assert.equal(exchangeItems(state,'bag',{}),null);
  assert.equal(exchangeItems(state,'bag',{give:{mail:1},take:null}),null);
  assert.equal(exchangeItems(state,'bag',{take:{ring:1},give:{unknown:1}}),null);
  const next=exchangeItems(state,'bag',{take:{herb:3},give:{mail:1}});
  assert.deepEqual(next.stock.bag,{ring:1,mail:1});
  assert.deepEqual(state.stock.bag,{herb:3,ring:1});
});

test('inventory rejects unknown catalog references, invalid snapshots and unsafe units',()=>{
  const state=setup();
  for (const n of [0,-1,.5,'1',NaN,Infinity,2**53]) {
    assert.equal(addItem(state,'bag','herb',n),null);
    assert.throws(()=>setup({bag:{herb:n}}));
  }
  for (const item of ['unknown','__proto__','constructor','toString',{}]) {
    assert.equal(addItem(state,'bag',item),null);
    assert.throws(()=>inventoryCount(state,'bag',item));
  }
  for (const patch of [{version:2},{extra:1},{equipped:{body:'ring'}},{stock:{only:{}}},
    {stock:{bag:{mail:3},vault:{}}},{items:{herb:{stack:0}}},{items:{mail:{slot:null}}},
    {containers:{bag:4097,vault:2}},{containers:{},stock:{}}])
    assert.throws(()=>restoreInventory({...state,...patch}));
  const n=Number.MAX_SAFE_INTEGER;
  const full=createInventory({items:{coin:{stack:n}},containers:{bag:2},stock:{bag:{coin:n}}});
  assert.equal(addItem(full,'bag','coin'),null);
  let read=false;
  const bad={get give(){read=true;return {mail:1};}};
  assert.equal(exchangeItems(state,'bag',bad),null);
  assert.throws(()=>restoreInventory({...state,stock:bad}));
  assert.equal(read,false);
});

test('a shallow freeze cannot bypass validation or mutate a restored inventory',()=>{
  const data=Object.freeze(JSON.parse(JSON.stringify(setup({bag:{herb:2}}))));
  const restored=restoreInventory(data);
  data.stock.bag.herb=9;
  assert.equal(inventoryCount(restored,'bag','herb'),2);
  assert.throws(()=>restoreInventory(data));
  const changed=addItem(restored,'bag','herb');
  assert.throws(()=>{changed.stock.bag.herb=1;});
  assert.deepEqual(restoreInventory(JSON.parse(JSON.stringify(changed))),changed);
});
