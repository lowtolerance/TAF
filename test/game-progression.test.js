import test from 'node:test';
import assert from 'node:assert/strict';
import {createProgression,restoreProgression,gainExperience,experienceToNext,canLearn,learnSkill}
  from '@lowtolerance/taf/game/progression';

const skills={guard:{max:2},parry:{max:1,cost:2,level:3,requires:{guard:2}}};
const fresh=()=>createProgression({thresholds:[10,30,60],skills,pointsPerLevel:2});

test('an XP award can cross several exact thresholds and retain XP at the level cap',()=>{
  const one=fresh();
  assert.equal(experienceToNext(one),10);
  assert.equal(canLearn(one,'guard'),false);
  const next=gainExperience(one,9);
  assert.equal(experienceToNext(next),1);
  const two=gainExperience(next,1);
  assert.equal(two.level,2);
  assert.equal(two.points,2);
  assert.equal(experienceToNext(two),20);
  const cap=gainExperience(two,72);
  assert.deepEqual(cap,gainExperience(one,82));
  assert.equal(experienceToNext(cap),null);
  assert.equal(cap.level,4);
  assert.equal(cap.points,6);
  assert.equal(cap.xp,82);
  assert.equal(gainExperience(cap,1000).points,6);
  assert.equal(one.xp,0);
});

test('skill ranks check prerequisites, level gates, costs and caps before spending',()=>{
  const s=gainExperience(fresh(),10);
  assert.equal(canLearn(s,'guard'),true);
  assert.equal(learnSkill(s,'parry'),null);
  assert.equal(learnSkill(s,'toString'),null);
  const one=learnSkill(s,'guard');
  const both=learnSkill(one,'guard');
  assert.equal(both.points,0);
  assert.equal(learnSkill(gainExperience(one,20),'parry'),null);
  assert.equal(learnSkill(both,'parry'),null);
  const qualified=gainExperience(both,20);
  assert.equal(learnSkill(qualified,'guard'),null);
  const saved=restoreProgression(JSON.parse(JSON.stringify(qualified)));
  assert.ok(Object.isFrozen(saved.ranks));
  assert.equal(canLearn(saved,'parry'),true);
  const spent=learnSkill(saved,'parry');
  assert.deepEqual(spent.ranks,{guard:2,parry:1});
  assert.equal(spent.points,0);
  assert.equal(saved.points,2);
  assert.equal(learnSkill(gainExperience(spent,30),'parry'),null);
});

test('unreachable requirements, cyclic dependencies and inconsistent saves are invalid',()=>{
  const s=gainExperience(fresh(),30);
  for (const thresholds of [[0],[2,2],[10,5],[1.5],[1,2**53]])
    assert.throws(()=>createProgression({thresholds}));
  for (const rules of [{guard:{max:0}},{guard:{max:1,level:5}},{guard:{max:2,cost:0}},
    {a:{max:1,requires:{b:1}}},{a:{max:1,requires:{b:2}},b:{max:1}},
    {a:{max:1,requires:{b:1}},b:{max:1,requires:{a:1}}}])
    assert.throws(()=>createProgression({thresholds:[5],skills:rules}));
  for (const patch of [{points:5},{level:2},{xp:3},{ranks:{guard:3},points:1},
    {ranks:{parry:1},points:2},{ranks:{other:1},points:3},{ranks:{guard:0}},
    {version:2},{pointsPerLevel:2**52}])
    assert.throws(()=>restoreProgression({...s,...patch}));
});

test('experience uses exact units and empty level curves never grant points',()=>{
  const s=createProgression({thresholds:[]});
  assert.equal(experienceToNext(s),null);
  for (const n of [NaN,-1,.25,2**53,'10']) assert.throws(()=>gainExperience(s,n));
  const last=gainExperience(s,Number.MAX_SAFE_INTEGER);
  assert.throws(()=>gainExperience(last,1),RangeError);
  assert.equal(last.points,0);
  assert.equal(last.level,1);
  assert.equal(s.xp,0);
});
