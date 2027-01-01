import {retainSource} from './evidence.js';
import {createSearchStore} from './search-store.js';

const sessions = new WeakMap();
const kinds = ['message','document','file','app'];
const name = value => typeof value==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/.test(value);
const validText = (value,size) => typeof value==='string' && value.length<=size && !!value.trim();
const terms = value => value.normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').match(/[\p{L}\p{N}]+/gu) ?? [];
const clean = value => value.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim();
const stride = 1792;

function principal(identity) {
  if (!(identity?.signal instanceof AbortSignal) || ![identity.tenant,identity.app,identity.user].every(name) ||
      !Number.isSafeInteger(identity.generation) || identity.generation<1)
    throw new TypeError('Expected an invocation identity');
  identity.signal.throwIfAborted();
  return Object.freeze({...identity});
}

function unit(vector) {
  if (!Array.isArray(vector) || !vector.length || vector.length>4096 || !vector.every(Number.isFinite))
    throw new TypeError('Invalid embedding');
  const norm = Math.hypot(...vector);
  if (!(norm>0 && Number.isFinite(norm))) throw new RangeError('Invalid embedding norm');
  return vector.map(value=>value/norm);
}

async function embedAll(embed,parts,signal,timeoutMs,live) {
  const deadline = new AbortController();
  const active = AbortSignal.any([signal,deadline.signal]);
  const timer = setTimeout(()=>deadline.abort(),timeoutMs);
  let cancel;
  const stopped = new Promise((_,reject)=>{ cancel = () => reject(active.reason); });
  active.addEventListener('abort',cancel,{once:true});
  try {
    const vectors = [];
    for (const text of parts) {
      active.throwIfAborted();
      if (!live()) return null;
      const vector = unit(await Promise.race([embed(text,{signal:active}),stopped]));
      active.throwIfAborted();
      if (vectors.length && vector.length!==vectors[0].length) return null;
      vectors.push(vector);
    }
    return vectors;
  } catch {
    // Provider errors and timeouts degrade to keywords. Cancellation by
    // the caller or host must never turn into an index write or a result.
    signal.throwIfAborted();
    return null;
  } finally {
    clearTimeout(timer);
    active.removeEventListener('abort',cancel);
  }
}

// Offsets and limits are UTF-16 units. Trim only incomplete pairs at
// the edges so neither embeddings nor tool results contain half a scalar.
function excerpt(text,start,end) {
  return text.slice(start,end).replace(/^[\udc00-\udfff]|[\ud800-\udbff]$/g,'');
}

function chunks(title,text) {
  const parts = [];
  for (let start=0;;start+=stride) {
    parts.push(title+'\n'+excerpt(text,start,start+2048));
    if (start+2048>=text.length) return parts;
  }
}

function preview(text,tokens,offset) {
  // Dense matches identify a passage, not a character position. Include
  // both edges of that passage when no query word anchors the excerpt.
  if (offset !== null) {
    const part = clean(excerpt(text,offset,offset+2048));
    return (offset ? '... ' : '') + (part.length<=200 ? part : excerpt(part,0,95)+' ... '+excerpt(part,-100)) +
      (text.length>offset+2048 ? ' ...' : '');
  }

  let start = 0;
  for (const match of text.matchAll(/[\p{L}\p{N}\p{M}]+/gu)) {
    if (tokens.has(terms(match[0])[0])) { start = Math.max(0,match.index-48); break; }
  }
  const pos = start;
  return (pos ? '... ' : '')+clean(excerpt(text,pos,pos+200))+(pos+200<text.length ? ' ...' : '');
}

// Compute document frequencies only within this caller's visible records.
// Combine BM25 (extra title weight) with the best matching passage cosine.
function rank(rows,query,vector,model,minimum) {
  const tokens = new Set(terms(query));
  const frequency = new Map();
  let total = 0, compatible = false;
  const candidates = rows.map(row=>{
    const counts = new Map();
    function count(word,weight) {
      if (tokens.has(word)) counts.set(word,(counts.get(word)??0)+weight);
    }
    for (const word of terms(row.title)) count(word,3);
    const words = terms(row.text);
    for (const word of words) count(word,1);
    for (const word of counts.keys()) frequency.set(word,(frequency.get(word)??0)+1);
    total += words.length;
    let closest = -1, offset = 0, bestIndex = -1;
    if (vector && row.model===model && row.vectors?.[0].length===vector.length) {
      compatible = true;
      for (const [i,passage] of row.vectors.entries()) {
        let dot = 0;
        for (let j=0;j<vector.length;j++) dot += vector[j]*passage[j];
        // A match in the overlap can score equally in adjacent passages.
        // Preview the common passage boundary instead of an unrelated lead.
        if (dot>closest) {
          closest = dot;
          bestIndex = i;
          offset = i*stride;
        } else if (dot===closest && i===bestIndex+1) offset = i*stride;
      }
    }
    return {row,counts,length:words.length,cosine:closest>=minimum ? Math.min(1,closest) : 0,offset};
  });
  const average = total/rows.length || 1;
  const scored = [];
  for (const {row,counts,length,cosine,offset} of candidates) {
    let bm = 0;
    for (const [word,tf] of counts) {
      const df = frequency.get(word);
      const idf = Math.log1p((rows.length-df+0.5)/(df+0.5));
      bm += idf * tf * 2.2 / (tf + 1.2*(0.25+0.75*length/average));
    }
    if (!(bm || cosine)) continue;
    const lexical = bm/(1+bm);
    const score = compatible ? lexical*0.55 + cosine*0.45 : lexical;
    scored.push({row,score,offset:cosine && !bm ? offset : null});
  }
  scored.sort((a,b)=>b.score-a.score || compare(a.row.app,b.row.app) ||
    compare(a.row.owner,b.row.owner) || compare(a.row.id,b.row.id));
  return {scored,compatible,tokens};
}

function compare(a,b) { return a===b ? 0 : a<b ? -1 : 1; }

function source({id,app,owner,kind}) {
  return Object.freeze({id,app,kind,scope:owner ? 'user' : 'app'});
}

export function createSearchIndex(options={}) {
  const {database,enabled,timeoutMs=5000,minSimilarity=0.35}=options;
  if (!Number.isInteger(timeoutMs) || timeoutMs<1 || timeoutMs>2147483647 ||
      !Number.isFinite(minSimilarity) || minSimilarity<0 || minSimilarity>1)
    throw new RangeError('Invalid search limits');
  const semantic = enabled===true;
  const provider = semantic ? options.provider : undefined;
  if (semantic && (!validText(provider?.id,256) || /[^ -~]/.test(provider.id) || typeof provider.embed!=='function'))
    throw new TypeError('Expected an embedding provider');
  const model = semantic ? provider.id : null;
  const embed = semantic ? provider.embed.bind(provider) : null;
  const store = createSearchStore(database);

  function writer(identity,{scope='user'}={}) {
    const {tenant,app,user,signal} = principal(identity);
    if (scope!=='user' && scope!=='app') throw new TypeError('Invalid search scope');
    const owner = scope==='user' ? user : '';
    function key(id) {
      signal.throwIfAborted();
      if (typeof id!=='string' || !/^[a-zA-Z0-9_.:-]{1,128}$/.test(id)) throw new TypeError('Invalid search ID');
      return {tenant,app,owner,id};
    }
    return Object.freeze({
      async put({id,kind,title,text},options={}) {
        const active = options.signal ? AbortSignal.any([signal,options.signal]) : signal;
        active.throwIfAborted();
        const record = key(id);
        if (!kinds.includes(kind) || !validText(title,160) || !validText(text,32768))
          throw new TypeError('Invalid search record');
        const revision = store.reserve(record);
        const use = semantic && options.semantic!==false;
        const vectors = use ? await embedAll(embed,chunks(title,text),active,timeoutMs,
          ()=>store.revision(record)===revision) : null;
        active.throwIfAborted();
        const version = store.put(record,revision,{kind,title,text,model:vectors ? model : null,vectors});
        return {revision:version,mode:vectors ? 'hybrid' : use ? 'fallback' : 'keyword'};
      },
      remove:id=>store.remove(key(id)),
      clear() {
        signal.throwIfAborted();
        return store.clear(tenant,app,owner);
      }
    });
  }

  function open(identity,{apps,authorize,semantic:use=true}={}) {
    const caller = principal(identity);
    const {tenant,app,user,signal} = caller;
    const sources = apps ?? [app];
    if (!Array.isArray(sources) || !sources.length || sources.length>16 || !sources.every(name) ||
        new Set(sources).size!==sources.length || (authorize!==undefined && typeof authorize!=='function'))
      throw new TypeError('Invalid search grant');
    const granted = [...sources];
    const tickets = new WeakMap();
    function visible(row) {
      if (signal.aborted) return false;
      if (!authorize) return row.app===app;
      try {
        const decision = authorize(source(row),caller);
        if (decision instanceof Promise) decision.catch(()=>{});
        return decision===true && !signal.aborted;
      } catch { return false; }
    }
    function current(row) {
      return visible(row) && store.revision(row)===row.revision;
    }
    const session = Object.freeze({
      signal,
      async query(text,{limit=10,kind,signal:cancel}={}) {
        const active = cancel ? AbortSignal.any([signal,cancel]) : signal;
        active.throwIfAborted();
        if (!validText(text,256) || !Number.isInteger(limit) || limit<1 || limit>50 ||
            (kind!==undefined && !kinds.includes(kind))) throw new TypeError('Invalid search query');
        const rows = granted.flatMap(origin=>!authorize && origin!==app ? [] :
          store.list(tenant,origin,user)).filter(row=>(kind===undefined || row.kind===kind) && visible(row));
        const attempt = semantic && use===true;
        const vectors = attempt && rows.some(row=>row.model===model) ?
          await embedAll(embed,[text],active,timeoutMs,()=>true) : null;
        active.throwIfAborted();
        const live = attempt ? rows.filter(current) : rows;
        const {scored,compatible,tokens} = rank(live,text,vectors?.[0],model,minSimilarity);
        const hits = [];
        for (const {row,score,offset} of scored) {
          if (!current(row)) continue;
          const hit = Object.freeze({...source(row),title:clean(row.title),snippet:preview(row.text,tokens,offset),score});
          tickets.set(hit,{tenant,app:row.app,owner:row.owner,id:row.id,kind:row.kind,revision:row.revision});
          hits.push(hit);
          if (hits.length>=limit) break;
        }
        active.throwIfAborted();
        return {mode:compatible ? 'hybrid' : attempt ? 'fallback' : 'keyword',hits};
      },
      resolve(hit) {
        const ticket = tickets.get(hit);
        return ticket && current(ticket) ? hit : undefined;
      }
    });
    sessions.set(session,caller);
    return session;
  }
  return Object.freeze({writer,open});
}

// Only a host can register a search session as an A5 read tool. The model
// cannot choose a caller, change a collection, or ask for the entire record.
export function searchTool(session) {
  const caller = sessions.get(session);
  if (!caller) throw new TypeError('Expected a scoped search session');
  return Object.freeze({
    name:'search',description:'Find matching titles and excerpts in the granted collections.',
    effect:'read',parameters:Object.freeze({query:'string'}),
    validate:args=>validText(args.query,256),
    async execute({query},{identity,signal}) {
      if (caller.signal!==identity.signal || caller.tenant!==identity.tenant || caller.app!==identity.app ||
          caller.user!==identity.user || caller.generation!==identity.generation)
        throw new Error('Search invocation mismatch');
      const {hits} = await session.query(query,{signal,limit:3});
      signal.throwIfAborted();
      const results = [];
      for (const hit of hits) {
        if (!session.resolve(hit)) continue;
        const {app,id,kind,title,snippet} = hit;
        const item = {app,id,kind,title,snippet};
        if (JSON.stringify([...results,item]).length<=2048) {
          results.push(item);
          retainSource(signal,()=>session.resolve(hit)===hit);
        }
      }
      return JSON.stringify(results);
    }
  });
}
