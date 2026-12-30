import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceStatuses,applyStatus,clearStatus,createStatuses,statusValue} from '@lowtolerance/taf/game/status';
import {advanceAbilities,createAbilities,useAbility} from '@lowtolerance/taf/game/abilities';
import {applyDamage,stepProjectile} from '@lowtolerance/taf/game/combat';

const restore=value=>JSON.parse(JSON.stringify(value));
const acid={id:'acid',duration:3,damage:2,maxStacks:2,modifiers:{armor:-1}};
const ward={id:'ward',duration:2,healing:1,modifiers:{armor:4}};
const start=()=>applyStatus(createStatuses(),acid);

test('buffs and debuffs combine on top of base stats until the final pulse',()=>{
  const first=applyStatus(start(),ward);
  assert.equal(statusValue(first,'armor',2),5);
  assert.equal(statusValue(first,'speed',4),4);
  const a=advanceStatuses(first);
  assert.deepEqual([a.damage,a.healing,a.expired],[2,1,[]]);
  assert.equal(statusValue(a.state,'armor',2),5);
  const b=advanceStatuses(a.state);
  assert.deepEqual([b.damage,b.healing,b.expired],[2,1,['ward']]);
  assert.equal(statusValue(b.state,'armor',2),1);
  const c=advanceStatuses(b.state);
  assert.deepEqual(c,{state:createStatuses(),damage:2,healing:0,expired:['acid']});
  assert.equal(statusValue(c.state,'armor',2),2);
  assert.equal(first.active[0].duration,3);
  assert.equal(clearStatus(first,'acid').active[0].id,'ward');
  assert.deepEqual(clearStatus(first,'absent'),first);
});

test('reapplying refreshes, caps and uses the latest definition without retaining aliases',()=>{
  const first=advanceStatuses(start(),2).state;
  const spec=restore(acid),second=applyStatus(first,spec);
  spec.duration=9;
  spec.modifiers.armor=5;
  assert.equal(second.active[0].duration,3);
  assert.equal(second.active[0].stacks,2);
  assert.deepEqual(applyStatus(second,acid),second);
  assert.ok(Object.isFrozen(second.active) && Object.isFrozen(second.active[0].modifiers));
  assert.equal(statusValue(second,'armor',0),-2);
  assert.equal(advanceStatuses(second).damage,4);
  const weaker=applyStatus(second,{id:'acid',duration:2,damage:1});
  assert.equal(weaker.active[0].stacks,1);
  assert.equal(advanceStatuses(weaker).damage,1);
  assert.equal(statusValue(weaker,'armor',4),4);
});

test('bulk aging matches repeated pulses and stable expiration order through plain-data restores',()=>{
  const first=applyStatus(applyStatus(applyStatus(start(),ward),acid),{id:'snare',duration:2});
  let state=first,damage=0,healing=0;
  const expired=[];
  for (let tick=0;tick<=6;tick++) {
    assert.deepEqual(advanceStatuses(restore(first),tick),{state,damage,healing,expired});
    const result=advanceStatuses(state);
    state=restore(result.state);
    damage+=result.damage;
    healing+=result.healing;
    expired.push(...result.expired);
  }
  assert.deepEqual(expired,['ward','snare','acid']);
  assert.equal(damage,12);
  assert.equal(healing,2);
});

test('malformed restores and counter overflow fail before changing status state',()=>{
  const original=start();
  for (const bad of [{duration:0},{duration:-1},{duration:Infinity},{stacks:2},{id:''},
    {maxStacks:257},{healing:.5},{damage:-1},{damage:2**31},{modifiers:{armor:1.5}},
    {modifiers:null},{other:'ignored'}])
    assert.throws(()=>applyStatus(original,{...acid,...bad}));
  for (const patch of [{active:[acid]},{active:[...original.active,...original.active]},
    {active:[{...original.active[0],stacks:3}]},{version:0},{active:null},{unrelated:1}])
    assert.throws(()=>advanceStatuses({...original,...patch}));
  assert.throws(()=>advanceStatuses(original,-2));
  assert.throws(()=>statusValue(original,'armor',Number.MIN_SAFE_INTEGER));
  const endless=applyStatus(original,{...acid,duration:Number.MAX_SAFE_INTEGER});
  assert.throws(()=>advanceStatuses(endless,Number.MAX_SAFE_INTEGER));
  assert.deepEqual(original,start());
  let ran=false;
  assert.throws(()=>applyStatus(original,{...acid,get damage(){ran=true;}}));
  assert.equal(ran,false);
});

test('a cast, an in-flight save, an armored hit and a lethal burn are reproducible',()=>{
  const cast=useAbility(createAbilities({energy:6}),{
    id:'fire',cost:{energy:3},cooldown:2,effects:[{kind:'bolt',power:8},{kind:'burn',duration:2,damage:1}],
  });
  const targets=[{id:'beetle',x:8,y:0,w:1,h:1}];
  const a=stepProjectile({x:0,y:0,w:1,h:1,vx:5,vy:0,ttl:2},targets);
  assert.equal(a.hit,null);
  const checkpoint={cast,projectile:a.projectile,status:createStatuses(),hp:7,armor:3};
  function replay({cast,projectile,status,hp,armor}) {
    const b=stepProjectile(projectile,targets);
    assert.equal(b.hit,'beetle');
    const [bolt,burn]=cast.effects;
    const impact=applyDamage({hp,armor:statusValue(status,'armor',armor)},bolt.power);
    assert.equal(impact.hp,2);
    const active=applyStatus(status,{id:burn.kind,duration:burn.duration,damage:burn.damage});
    const pulse=advanceStatuses(active,2);
    const end=applyDamage({hp:impact.hp},pulse.damage);
    return {end,pulse,abilities:advanceAbilities(cast.state,{energy:1},2)};
  }
  const result=replay(restore(checkpoint));
  assert.deepEqual(result,replay(checkpoint));
  assert.equal(result.end.defeated,true);
  assert.deepEqual(result.pulse.expired,['burn']);
  assert.deepEqual(result.abilities.resources,{energy:5});
  assert.deepEqual(result.abilities.cooldowns,{});
});
