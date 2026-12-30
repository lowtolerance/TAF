// Thresholds are cumulative XP. Recompute every derived total at load so
// a save with bad rank costs cannot mint points on the next level-up.
import {copy} from './game-data.js';

const table=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const fields=(x,keys)=>table(x) && Object.keys(x).every(k=>keys.includes(k));
const id=s=>typeof s==='string' && /^[a-zA-Z0-9_.:/-]{1,64}$/.test(s) &&
  !Object.hasOwn(Object.prototype,s) && s!=='prototype' && s!=='toJSON';
const natural=n=>Number.isSafeInteger(n) && n>=0;
const positive=n=>natural(n) && n>0;
// Reuse this module's frozen state for skill menu queries. A JSON restore
// still checks the complete level curve, prerequisite graph and budget.
const owned=new WeakSet();
function remember(s) {
  owned.add(s);
  return s;
}
function check(ok,what) {
  if (!ok) throw TypeError('Invalid progression '+what);
}
function validateSkills(skills,levels) {
  check(table(skills) && Object.keys(skills).length<=256,'skill list');
  const done=new Set(),path=new Set();
  function visit(key) {
    if (done.has(key)) return;
    check(!path.has(key),'skill cycle');
    path.add(key);
    const skill=skills[key];
    check(id(key) && fields(skill,['max','cost','level','requires']) && positive(skill.max) &&
      (!Object.hasOwn(skill,'cost') || positive(skill.cost)) &&
      (!Object.hasOwn(skill,'level') || (positive(skill.level) && skill.level<=levels)),
      'skill definition');
    if (Object.hasOwn(skill,'requires')) {
      check(table(skill.requires),'requirements');
      for (const [name,n] of Object.entries(skill.requires)) {
        check(id(name) && Object.hasOwn(skills,name) && positive(n),'prerequisite');
        visit(name);
        check(n<=skills[name].max,'prerequisite rank');
      }
    }
    path.delete(key);
    done.add(key);
  }
  for (const key of Object.keys(skills)) visit(key);
}
function levelAt(thresholds,xp) {
  let level=1;
  while (level<=thresholds.length && xp>=thresholds[level-1]) level++;
  return level;
}
function unlocked(s,skill) {
  return s.level>=(skill.level??1) &&
    Object.entries(skill.requires??{}).every(([key,rank])=>(s.ranks[key]??0)>=rank);
}
export function restoreProgression(value) {
  if (owned.has(value)) return value;
  const s=copy(value);
  check(fields(s,['version','thresholds','skills','pointsPerLevel','level','xp','points','ranks']) &&
    s.version===1 && natural(s.xp) && natural(s.points) && table(s.ranks),'snapshot');
  check(Array.isArray(s.thresholds) &&
    s.thresholds.every((n,i,list)=>positive(n) && (!i || n>list[i-1])) &&
    positive(s.pointsPerLevel) && natural(s.pointsPerLevel*s.thresholds.length),'level curve');
  check(s.level===levelAt(s.thresholds,s.xp),'level');
  validateSkills(s.skills,s.thresholds.length+1);
  let budget=(s.level-1)*s.pointsPerLevel;
  for (const [key,rank] of Object.entries(s.ranks)) {
    const skill=s.skills[key];
    check(id(key) && Object.hasOwn(s.skills,key) && positive(rank) &&
      rank<=skill.max && unlocked(s,skill),'learned skill');
    budget-=rank*(skill.cost??1);
    check(natural(budget),'spent points');
  }
  check(s.points===budget,'unspent points');
  return remember(s);
}

export function createProgression(options) {
  const config=copy(options);
  check(fields(config,['thresholds','skills','pointsPerLevel']),'options');
  const {thresholds,skills={},pointsPerLevel=1}=config;
  return restoreProgression({version:1,thresholds,skills,pointsPerLevel,level:1,xp:0,points:0,ranks:{}});
}

export function gainExperience(state,amount) {
  const s=restoreProgression(state);
  check(natural(amount),'XP award');
  const xp=s.xp+amount;
  if (!natural(xp)) throw RangeError('Experience counter exhausted');
  const level=levelAt(s.thresholds,xp);
  return remember(copy({...s,xp,level,points:s.points+(level-s.level)*s.pointsPerLevel}));
}
export function experienceToNext(state) {
  const s=restoreProgression(state);
  return s.level>s.thresholds.length?null:s.thresholds[s.level-1]-s.xp;
}
function eligible(s,key) {
  if (!id(key) || !Object.hasOwn(s.skills,key)) return false;
  const skill=s.skills[key];
  return (s.ranks[key]??0)<skill.max && s.points>=(skill.cost??1) && unlocked(s,skill);
}
export function canLearn(state,key) { return eligible(restoreProgression(state),key); }
export function learnSkill(state,key) {
  const s=restoreProgression(state);
  if (!eligible(s,key)) return null;
  const ranks={...s.ranks,[key]:(s.ranks[key]??0)+1};
  return remember(copy({...s,points:s.points-(s.skills[key].cost??1),ranks}));
}
