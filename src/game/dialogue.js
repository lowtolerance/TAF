import {copy} from './game-data.js';

const name=s=>typeof s==='string' && /^[a-zA-Z0-9_.:/-]{1,128}$/.test(s);
const text=(s,max)=>typeof s==='string' && s.length>0 && s.length<=max && !/[\x00-\x1f\x7f-\x9f]/.test(s);
const literal=x=>typeof x==='boolean' || typeof x==='string' || Number.isFinite(x);
const record=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const fields=(x,names)=>record(x) && Object.keys(x).every(k=>names.includes(k));
function check(ok,what) {
  if (!ok) throw TypeError('Invalid dialogue '+what);
}
function condition(rule) {
  if (literal(rule)) return true;
  if (!fields(rule,['min','max'])) return false;
  const {min,max}=rule;
  return Object.values(rule).every(Number.isFinite) && (min!==undefined || max!==undefined) &&
    (min===undefined || max===undefined || min<=max);
}
function matches(facts,key,rule) {
  if (!Object.hasOwn(facts,key)) return false;
  const value=facts[key];
  if (literal(rule)) return rule===value;
  return Number.isFinite(value) && (rule.min===undefined || value>=rule.min) &&
    (rule.max===undefined || value<=rule.max);
}

// The host supplies facts on every read and choice. Neither progress nor
// the visible menu can grant an option after its requirements change.
export function createDialogue(definitions) {
  const nodes=copy(definitions);
  check(record(nodes) && Object.keys(nodes).length>0 && Object.keys(nodes).length<=1024,'nodes');
  const known=id=>name(id) && Object.hasOwn(nodes,id);
  for (const [id,node] of Object.entries(nodes)) {
    check(name(id) && fields(node,['text','speaker','choices']) && text(node.text,4096) &&
      (node.speaker===undefined || text(node.speaker,128)),'node');
    const {choices=[]}=node;
    check(Array.isArray(choices) && choices.length<=64,'choices');
    const seen=new Set();
    for (const choice of choices) {
      check(fields(choice,['id','text','to','when']) && name(choice.id) &&
        !seen.has(choice.id) && text(choice.text,512) && known(choice.to),'branch');
      seen.add(choice.id);
      const {when={}}=choice;
      check(record(when) && Object.entries(when).every(([key,v])=>name(key) && condition(v)),'condition');
    }
  }
  function start(node) {
    check(known(node),'start');
    return Object.freeze({version:1,node,turn:0});
  }
  function restore(value) {
    const state=copy(value,2048);
    check(fields(state,['version','node','turn']) && state.version===1 && known(state.node) &&
      Number.isSafeInteger(state.turn) && state.turn>=0,'save');
    return state;
  }
  function offered(node,input) {
    const facts=copy(input,65536);
    check(record(facts) && Object.entries(facts).every(([key,v])=>name(key) && literal(v)),'facts');
    return (node.choices??[]).filter(({when={}})=>
      Object.entries(when).every(([key,rule])=>matches(facts,key,rule)));
  }
  function view(value,facts={}) {
    const node=nodes[restore(value).node];
    const visible=offered(node,facts).map(({id,text})=>Object.freeze({id,text}));
    const speaker=node.speaker===undefined?{}:{speaker:node.speaker};
    return Object.freeze({...speaker,text:node.text,choices:Object.freeze(visible),end:!node.choices?.length});
  }
  function choose(value,id,facts={}) {
    const state=restore(value);
    const choice=offered(nodes[state.node],facts).find(c=>c.id===id);
    check(choice && state.turn<Number.MAX_SAFE_INTEGER,'choice');
    return Object.freeze({version:1,node:choice.to,turn:state.turn+1});
  }
  return Object.freeze({start,restore,view,choose});
}
