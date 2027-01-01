import {parseUniqueJSON} from '../services/json.js';

export const token = id=>typeof id==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,47}$/.test(id);
export const integer = (n,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n) && n>=min && n<=max;
export const plain = (s,n)=>typeof s==='string' && s.length<=n && !!s.trim() &&
  !/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/.test(s);
export const mode = value=>['offline','generated','fallback'].includes(value);

export function fail(code) {
  throw Object.assign(new Error(code),{code});
}

function catalog(items,build) {
  if (!Array.isArray(items) || !integer(items.length,1,16)) fail('WORLD_CONFIG');
  const seen = new Set();
  return Array.from(items,item=>{
    if (!token(item?.id) || seen.has(item.id)) fail('WORLD_CONFIG');
    seen.add(item.id);
    return build(item);
  });
}

// Copy only declared data. The same definition is required on reopen so
// an active contract cannot silently acquire a different reward or target.
export function definition({id,seed,characters,quests,events}) {
  if (!token(id) || !Number.isSafeInteger(seed)) fail('WORLD_CONFIG');
  const cast = catalog(characters,({id,name,personality,goal,greeting})=>{
    if (!plain(name,40) || ![personality,goal,greeting].every(s=>plain(s,160))) fail('WORLD_CONFIG');
    return {id,name,personality,goal,greeting};
  });
  const jobs = catalog(quests,({id,title,objective,required,reward,minTrust=-10})=>{
    if (!plain(title,60) || !plain(objective,96) || !integer(required,1,64) ||
        !integer(reward,0,1000000) || !integer(minTrust,-10,10)) fail('WORLD_CONFIG');
    return {id,title,objective,required,reward,minTrust};
  });
  const deck = catalog(events,({id,title,description,quest,bonus})=>{
    if (!plain(title,60) || !plain(description,160) || !integer(bonus,0,1000000) ||
        !jobs.some(job=>job.id===quest)) fail('WORLD_CONFIG');
    return {id,title,description,quest,bonus};
  });
  return {id,seed,characters:cast,quests:jobs,events:deck};
}

export function fresh(spec,revision=0) {
  return {revision,credits:0,completed:0,quest:null,mode:'offline',
    bonds:spec.characters.map(()=>({trust:0,lastTalkDay:0,lastLine:'',completed:0,lastOutcome:'new'}))};
}

function validBoard(board,spec) {
  return board && integer(board.day,1) &&
    Array.isArray(board.recent) && board.recent.length===Math.min(8,board.day) &&
    board.recent.every((item,i)=>{
      const event = spec.events.find(e=>e.id===item?.id);
      return event && item.title===event.title && item.bonus===event.bonus && item.quest===event.quest &&
        item.day===board.day-board.recent.length+i+1 && plain(item.description,160) && mode(item.mode);
    });
}

function validPlayer(player,spec) {
  if (!player || !integer(player.revision) || !integer(player.credits) || !integer(player.completed) ||
      !mode(player.mode) || !Array.isArray(player.bonds) || player.bonds.length!==spec.characters.length ||
      !player.bonds.every(b=>integer(b?.trust,-10,10) && integer(b.completed) && integer(b.lastTalkDay) &&
        (b.lastLine==='' || plain(b.lastLine,160)) && ['new','declined','abandoned','completed'].includes(b.lastOutcome)) ||
      player.bonds.reduce((n,b)=>n+b.completed,0)!==player.completed) return false;
  const q = player.quest;
  if (q===null) return true;
  const template = spec.quests.find(t=>t.id===q?.template);
  return template && spec.characters.some(c=>c.id===q.npc) && token(q.id) && plain(q.title,60) &&
    integer(q.issued,1) && (q.bonus===0 || spec.events.some(e=>e.quest===q.template && e.bonus===q.bonus)) &&
    typeof q.accepted==='boolean' && Array.isArray(q.proofs) && q.proofs.length<=template.required &&
    (q.accepted || !q.proofs.length) && q.proofs.every(token) && new Set(q.proofs).size===q.proofs.length;
}

export function state(adapter,spec,{tenant,app,user,signal}) {
  const boardKey = 'story:'+JSON.stringify([tenant,app,spec.id]);
  const privateKey = 'story:'+JSON.stringify([tenant,app,spec.id,user]);
  const signature = JSON.stringify(spec);
  function save(key,before,data) {
    const raw = JSON.stringify({schema:1,key,data});
    signal.throwIfAborted();
    if (!adapter.save(key,before,raw)) fail('WORLD_CONFLICT');
    return raw;
  }
  function decode(raw,key) {
    if (typeof raw!=='string' || raw.length>131072) fail('WORLD_CORRUPT');
    let record;
    try { record=parseUniqueJSON(raw,'Invalid world data'); } catch { fail('WORLD_CORRUPT'); }
    if (record?.schema!==1 || record.key!==key) fail('WORLD_CORRUPT');
    return record.data;
  }
  function load() {
    signal.throwIfAborted();
    const shared = adapter.load(boardKey);
    const board = decode(shared,boardKey);
    if (!validBoard(board,spec)) fail('WORLD_CORRUPT');
    if (JSON.stringify(board.definition)!==signature) fail('WORLD_DEFINITION');
    const raw = adapter.load(privateKey);
    const player = raw===undefined ? fresh(spec) : decode(raw,privateKey);
    if (!validPlayer(player,spec)) fail('WORLD_CORRUPT');
    signal.throwIfAborted();
    return {shared,board,raw,player};
  }
  return {
    load,
    init(event) {
      signal.throwIfAborted();
      if (adapter.load(boardKey)===undefined) {
        const data = {definition:spec,day:1,recent:[event]};
        // Two hosts may be the first to open this world.
        const raw = JSON.stringify({schema:1,key:boardKey,data});
        signal.throwIfAborted();
        adapter.save(boardKey,undefined,raw);
      }
      load();
    },
    commit({shared,raw,player}) {
      if (adapter.load(boardKey)!==shared) fail('WORLD_CONFLICT');
      player.revision++;
      if (!validPlayer(player,spec)) fail('WORLD_STATE');
      save(privateKey,raw,player);
    },
    advance({shared,board}) {
      if (!validBoard(board,spec)) fail('WORLD_STATE');
      save(boardKey,shared,board);
    }
  };
}
