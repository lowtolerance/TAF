import {createOrchestrator} from './orchestration.js';
import {createVision} from './vision.js';
import {supportedValues} from './board-values.js';

const kinds=['post','app','file','event','help'];
const printable=(text,max)=>typeof text==='string' && text.length<=max &&
  !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(text);
function fail(code) { throw Object.assign(Error(code),{code}); }

function relevance(item,query) {
  if (!query) return item.priority;
  const title=item.title.toLowerCase();
  const all=title+' '+item.kind+' '+item.summary.toLowerCase();
  let score=title===query ? 2000 : title.includes(query) ? 1000 : 0;
  for (const term of new Set(query.split(/\s+/))) {
    if (!all.includes(term)) return -1;
    if (title.includes(term)) score+=101;
  }
  return score+item.priority;
}

// One board session per host invocation. Project just the public fields at
// entry. Never grant a newly visible item against an old snapshot.
export function createBoard(options) {
  const {identity,authorize,items,grant}=options;
  if (!Array.isArray(items) || items.length>256 || typeof authorize!=='function')
    fail('BOARD_CONFIG');
  const owner=Object.freeze({...identity});
  const stop=new AbortController();
  const lifetime=grant===undefined ? stop.signal : AbortSignal.any([stop.signal,grant]);
  const assistant=createVision({identity:owner,grant:lifetime,enabled:options.enabled,
    timeoutMs:options.timeoutMs,get provider(){return options.provider;}});
  const signal=assistant.signal;
  const records=[], byId=new Map(), seen=new Set();
  function allowed(id) {
    signal.throwIfAborted();
    let result;
    try {
      result=authorize(id,owner);
      if (result instanceof Promise) result.catch(()=>{});
    } catch { result=false; }
    signal.throwIfAborted();
    return result===true;
  }
  for (const item of items) {
    const id=item?.id;
    if (typeof id!=='string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$/.test(id) || seen.has(id))
      fail('BOARD_ID');
    seen.add(id);
    if (!allowed(id)) continue;
    const {kind,title,summary,priority=0}=item;
    if (!kinds.includes(kind) || !printable(title,96) || !title.trim() ||
        !printable(summary,384) || !summary.trim() ||
        !Number.isInteger(priority) || priority<0 || priority>100) fail('BOARD_ITEM');
    const record=Object.freeze({id,kind,title:title.trim(),summary:summary.trim(),priority});
    byId.set(id,record);
    records.push(record);
  }

  function read(id) {
    signal.throwIfAborted();
    return byId.has(id) && allowed(id) ? byId.get(id) : null;
  }

  // Each local worker returns only indexes, bounded even if all records match.
  // With no query, interleave the highest-priority item of each category
  // before showing additional entries from a busy area.
  const steps=kinds.map(id=>({id,worker:id})).concat({id:'brief',worker:'brief',needs:kinds});
  const workers=kinds.map(id=>({id,run({input}) {
    const order=[];
    for (const [i,item] of records.entries()) {
      if (item.kind!==id || !allowed(item.id)) continue;
      const score=relevance(item,input);
      if (score>=0) order.push({i,score});
    }
    order.sort((a,b)=>b.score-a.score);
    return JSON.stringify(order.map(entry=>entry.i));
  }}));
  workers.push({id:'brief',run({input,results}) {
    const all=kinds.flatMap(kind=>JSON.parse(results[kind]).map((i,rank)=>({
      i,round:input?0:rank,score:relevance(records[i],input)
    })));
    all.sort((a,b)=>a.round-b.round || b.score-a.score || a.i-b.i);
    return JSON.stringify(all.map(entry=>entry.i));
  }});
  const desk=createOrchestrator({identity:owner,grant:lifetime,workers,maxJobs:4});

  let pending;
  function discard() {
    pending=undefined;
    assistant.discard();
  }

  async function search(query='') {
    signal.throwIfAborted();
    discard();
    if (!printable(query,80)) fail('BOARD_QUERY');
    const state=await desk.submit({input:query.trim().toLowerCase(),steps}).done;
    signal.throwIfAborted();
    if (state.status!=='succeeded') fail('BOARD_SEARCH');
    const ids=JSON.parse(state.steps.at(-1).output);
    return Object.freeze(ids.map(i=>read(records[i].id)).filter(Boolean));
  }

  function inspect(id) {
    discard();
    const record=read(id);
    if (!record) fail('BOARD_DENIED');
    const {kind,title,summary}=record;
    // A9 reviews up to 300 units per line. Preserve the entire public
    // summary, never the local search phrase, ranking hints or host ID.
    const lines=[kind+' / '+title];
    let part='';
    for (const ch of summary) {
      if (part.length+ch.length>280) {lines.push(part);part='';}
      part+=ch;
    }
    lines.push(part);
    const review=assistant.inspect({kind:'document',text:lines.join('\n')});
    pending={id,review};
    return review;
  }

  async function explain(review,{confirm,signal:cancel}={}) {
    signal.throwIfAborted();
    if (!pending || pending.review!==review) fail('BOARD_STALE');
    const {id}=pending;
    if (!read(id)) {discard();fail('BOARD_DENIED');}
    if (assistant.available && confirm!==true) fail('BOARD_CONFIRM');
    pending=undefined;
    const result=await assistant.explain(review,{confirm,signal:cancel});
    if (!read(id)) fail('BOARD_DENIED');
    if (result.mode==='generated' && !supportedValues(result.answer,result.refs,review.evidence))
      return {mode:'fallback',answer:review.summary,refs:review.evidence.map(row=>row.ref)};
    return result;
  }

  function dispose() {
    stop.abort();
    discard();
    desk.dispose();
  }
  return Object.freeze({signal,get available(){return assistant.available;},search,read,inspect,explain,discard,dispose});
}
