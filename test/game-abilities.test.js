import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceAbilities,checkAbility,createAbilities,useAbility} from '@lowtolerance/taf/game/abilities';

const fresh=()=>createAbilities({mana:8,stamina:3});
const spell={id:'flare',cost:{mana:5,stamina:2},cooldown:3,effects:[
  {kind:'bolt',power:6}, {kind:'status',value:{id:'burn',duration:2}},
]};
const restore=value=>JSON.parse(JSON.stringify(value));

test('a multi-pool cast commits costs, timer and ordered effects in one operation',()=>{
  const first=fresh(),input=restore(spell);
  const result=useAbility(first,input);
  assert.deepEqual(result.state.resources,{mana:3,stamina:1});
  assert.deepEqual(result.state.cooldowns,{flare:3});
  assert.deepEqual(checkAbility(result.state,spell),{ready:false,cooldown:3,missing:{mana:2,stamina:1}});
  input.cost.mana=0;
  input.effects[1].value.duration=100;
  assert.deepEqual(result.effects,spell.effects);
  assert.ok(Object.isFrozen(result.effects[1].value));
  assert.ok(Object.isFrozen(result.state.resources) && Object.isFrozen(result.state.maximum));
  assert.equal(useAbility(result.state,spell),null);
  const partial=advanceAbilities(result.state,{mana:1},3);
  assert.equal(useAbility(partial,spell),null);
  assert.deepEqual(partial.resources,{mana:6,stamina:1});
  assert.deepEqual(partial.cooldowns,{});
  assert.deepEqual(first,fresh());
});

test('cooldowns expire at the boundary, track each ID separately and keep no zero entries',()=>{
  const after=useAbility(fresh(),spell).state;
  const wait=advanceAbilities(after,{stamina:2,mana:8},2);
  assert.deepEqual(wait.resources,fresh().maximum);
  assert.deepEqual(checkAbility(wait,spell),{ready:false,cooldown:1,missing:{}});
  assert.equal(useAbility(wait,spell),null);
  const other=useAbility(wait,{id:'sprint',cost:{stamina:1},cooldown:2,effects:[]});
  assert.deepEqual(other.state.cooldowns,{flare:1,sprint:2});
  const ready=advanceAbilities(other.state);
  assert.deepEqual(checkAbility(ready,spell),{ready:true,cooldown:0,missing:{}});
  assert.deepEqual(useAbility(ready,spell).state.cooldowns,{sprint:1,flare:3});
  assert.deepEqual(useAbility(ready,{id:'step',cooldown:0,effects:[]}).state,ready);
});

test('bulk regen from JSON equals repeated ticks and clamps safely at the pool limit',()=>{
  const maximum={mana:8,stamina:3};
  const first=createAbilities(maximum,{mana:6});
  maximum.mana=0;
  assert.deepEqual(first.resources,{mana:6,stamina:3});
  const start=useAbility(first,spell).state;
  let repeated=start;
  const rates={mana:1,stamina:2};
  for (let tick=0;tick<12;tick++) {
    assert.deepEqual(advanceAbilities(restore(start),rates,tick),repeated);
    repeated=advanceAbilities(repeated,rates);
  }
  const max=Number.MAX_SAFE_INTEGER;
  const huge=advanceAbilities(createAbilities({light:max},{light:1}),{light:max},max);
  assert.equal(huge.resources.light,max);
  assert.deepEqual(advanceAbilities(useAbility(fresh(),{...spell,cooldown:max}).state,{},max).cooldowns,{});
});

test('unknown and inherited resources cannot pay a cast',()=>{
  assert.throws(()=>useAbility(fresh(),{...spell,cost:{toString:1}}));
  assert.throws(()=>createAbilities({toString:1}));
  assert.throws(()=>advanceAbilities(fresh(),{gold:1}));
  for (const id of ['','a b','constructor','__proto__','toJSON','prototype','valueOf'])
    assert.throws(()=>useAbility(fresh(),{...spell,id}));
});

test('readiness and casting agree at the timer limit, including zero-cooldown actions',()=>{
  const cooldowns=Object.fromEntries(Array.from({length:256},(_,i)=>['move'+i,1]));
  const full={...fresh(),cooldowns};
  assert.throws(()=>checkAbility(full,spell),RangeError);
  assert.throws(()=>useAbility(full,spell),RangeError);
  assert.equal(useAbility(full,{...spell,id:'move0'}),null);
  assert.equal(useAbility(full,{...spell,cooldown:0}).state.resources.mana,3);
  assert.ok(checkAbility(advanceAbilities(full),spell).ready);
});

test('invalid definitions, malformed saves and accessors cannot emit effects',()=>{
  assert.throws(()=>createAbilities({mana:2},{mana:3}));
  assert.throws(()=>createAbilities({mana:2},{water:1}));
  assert.throws(()=>createAbilities({mana:-1}));
  for (const patch of [{version:2},{bogus:true},{maximum:null},{resources:{}},{cooldowns:{flare:0}},
    {resources:{mana:9,stamina:3}},{resources:{mana:2,stamina:1,shield:3}},{cooldowns:{x:-1}}])
    assert.throws(()=>advanceAbilities({...fresh(),...patch}));
  for (const patch of [{cooldown:.5},{cost:{mana:-1}},{effects:[1]},{effects:[{kind:'bolt',x:Infinity}]},
    {effects:[{name:'fairy'}]},{cost:null},{other:1},{effects:Array(129).fill({kind:'spark'})}])
    assert.throws(()=>useAbility(fresh(),{...spell,...patch}));
  let ran=false;
  assert.throws(()=>checkAbility(fresh(),{...spell,get effects(){ran=true;}}));
  assert.equal(ran,false);
  assert.throws(()=>advanceAbilities(fresh(),{},-1));
});
