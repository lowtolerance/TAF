import {copy} from './game-data.js';

const key=s=>typeof s==='string' && /^[a-zA-Z0-9_.:/-]{1,128}$/.test(s);
const seedValue=s=>Number.isSafeInteger(s) || (typeof s==='string' && s.length>0 && s.length<=128);
const order=(a,b)=>a<b?-1:a>b?1:0;
const packetLimit=1024*1024,saveLimit=4*packetLimit;
const encoder=new TextEncoder();
const bytes=data=>encoder.encode(JSON.stringify(data)).length;
const ghosts=new WeakSet();

function check(ok) {
  if (!ok) throw TypeError('Invalid game competition data');
}
function fields(record,names) {
  check(record && typeof record==='object' && !Array.isArray(record) &&
    Object.keys(record).every(k=>names.includes(k)));
}

// A ghost contains the visible path of a consenting player. Never carry the
// other actors, private world metadata or commands from the host's replay.
function validateGhost(value) {
  fields(value,['game','seed','points']);
  const {game,seed,points}=value;
  check(key(game) && seedValue(seed) && Array.isArray(points) && points.length && points.length<=4096);
  let previous=-1;
  for (const p of points) {
    fields(p,['tick','x','y','z']);
    check(Number.isSafeInteger(p.tick) && p.tick>previous && Number.isFinite(p.x) && Number.isFinite(p.y));
    check(points[0].z===undefined ? p.z===undefined : Number.isFinite(p.z));
    previous=p.tick;
  }
  ghosts.add(value);
  return value;
}

export function createGhost(value) {
  return validateGhost(copy(value,packetLimit,3));
}

// Validate deserialized input. Paths returned by createGhost or the
// competition have already been detached and deeply frozen.
export function sampleGhost(value,tick) {
  check(Number.isFinite(tick));
  const {points}=ghosts.has(value) ? value : createGhost(value);
  let lo=0,hi=points.length-1;
  if (tick<points[lo].tick || tick>points[hi].tick) return null;
  while (lo+1<hi) {
    const mid=(lo+hi)>>1;
    if (points[mid].tick<=tick) lo=mid;
    else hi=mid;
  }
  const a=points[lo],b=points[hi];
  if (tick===a.tick) return a;
  if (tick===b.tick) return b;
  const f=(tick-a.tick)/(b.tick-a.tick);
  const mix=k=>a[k]*(1-f)+b[k]*f;
  return Object.freeze({tick,x:mix('x'),y:mix('y'),...(a.z===undefined ? {} : {z:mix('z')})});
}

function packet(data,rules,source) {
  fields(data,['version','game','season','seed','board','revision','results']);
  const {version,game,season,seed,board,revision,results}=data;
  check(version===1 && game===rules.game && season===rules.season && seed===rules.seed &&
    key(board) && board===source && Number.isSafeInteger(revision) && Array.isArray(results) &&
    results.length<=256 && revision>=results.length && (revision===0)===(results.length===0));
  let previous='';
  for (const row of results) {
    fields(row,['player','score','ghost']);
    check(key(row.player) && row.player>previous && Number.isSafeInteger(row.score));
    if (row.ghost!==undefined) {
      const trail=validateGhost(row.ghost);
      check(trail.game===game && (seed===undefined || seed===trail.seed));
    }
    previous=row.player;
  }
  check(bytes(data)<=packetLimit);
  return data;
}

function sameGhost(a,b) {
  return a===b || (a && b && a.seed===b.seed && a.points.length===b.points.length &&
    a.points.every(({tick,x,y,z},i)=>{
      const point=b.points[i];
      return tick===point.tick && x===point.x && y===point.y && z===point.z;
    }));
}

// A board sends all local bests, even after a skipped revision. Past scores
// remain monotonic. Withdrawing a trail does not erase the owner's score.
function changed(previous,next) {
  const remaining=new Map(previous?.results.map(row=>[row.player,row]));
  const updates=[];
  for (const row of next.results) {
    const old=remaining.get(row.player);
    if (old) {
      remaining.delete(row.player);
      check(row.score>=old.score);
      if (row.score===old.score) {
        if (sameGhost(row.ghost,old.ghost)) continue;
        check(old.ghost && !row.ghost);
      }
    }
    updates.push(row);
  }
  check(!remaining.size && updates.length>0 && updates.length<=next.revision-(previous?.revision??0));
  return updates;
}

function qualified(board,result) {
  return Object.freeze({board,...result});
}
function competition(first,peers,verify) {
  const {game,season,board,seed}=first;
  check(key(game) && key(season) && key(board) && (seed===undefined || seedValue(seed)) &&
    (verify===undefined || typeof verify==='function') && Array.isArray(peers) && peers.length<32);
  const boards=new Map();
  let busy=false;
  function approve(source,results) {
    if (verify) for (const row of results) check(verify(qualified(source,row))===true);
  }
  for (const data of [first,...peers]) {
    packet(data,first,data.board);
    check(!boards.has(data.board) && (data===first || data.revision>0));
    approve(data.board,data.results);
    boards.set(data.board,data);
  }
  const publish=()=>boards.get(board);
  function snapshot(replacement) {
    const all=new Map(boards);
    if (replacement) all.set(replacement.board,replacement);
    const local=all.get(board);
    all.delete(board);
    const peers=Object.freeze([...all.values()].sort((a,b)=>order(a.board,b.board)));
    return Object.freeze({version:1,local,peers});
  }
  function accept(source,read) {
    if (busy || !key(source) || (!boards.has(source) && boards.size>=32)) return false;
    busy=true;
    try {
      const previous=boards.get(source);
      const next=packet(read(previous),first,source);
      const updates=changed(previous,next);
      check(bytes(snapshot(next))<=saveLimit);
      approve(source,updates);
      boards.set(source,next);
      return true;
    } catch { return false; }
    finally { busy=false; }
  }
  function edit(player,replace) {
    return accept(board,current=>{
      const old=current.results.find(row=>row.player===player);
      const result=Object.freeze(replace(old));
      const results=current.results.filter(row=>row!==old);
      results.push(result);
      results.sort((a,b)=>order(a.player,b.player));
      return Object.freeze({...current,revision:current.revision+1,results:Object.freeze(results)});
    });
  }
  function submit(player,score,ghost) {
    if (!key(player) || !Number.isSafeInteger(score)) return false;
    return edit(player,old=>{
      check(!old || old.score<score);
      return {player,score:score || 0,...(ghost===undefined ? {} : {ghost:createGhost(ghost)})};
    });
  }
  function withdrawGhost(player) {
    return edit(player,old=>{
      check(old?.ghost);
      return {player,score:old.score};
    });
  }
  function standings() {
    const rows=[];
    for (const {board,results} of boards.values())
      for (const row of results) rows.push({board,...row});
    rows.sort((a,b)=>order(b.score,a.score) || order(a.board,b.board) || order(a.player,b.player));
    let rank=0;
    for (let i=0;i<rows.length;i++) {
      if (!i || rows[i].score!==rows[i-1].score) rank=i+1;
      rows[i].rank=rank;
      Object.freeze(rows[i]);
    }
    return Object.freeze(rows);
  }
  return Object.freeze({
    submit,withdrawGhost,publish,standings,snapshot:()=>snapshot(),
    receive:(source,data)=>source!==board && accept(source,()=>copy(data,packetLimit,6)),
  });
}

export function createCompetition({game,season,board,seed,verify}) {
  const local=Object.freeze({version:1,game,season,board,...(seed===undefined?{}:{seed}),
    revision:0,results:Object.freeze([])});
  return competition(local,[],verify);
}

export function restoreCompetition(snapshot,{verify}={}) {
  const data=copy(snapshot,saveLimit,8);
  fields(data,['version','local','peers']);
  check(data.version===1);
  return competition(data.local,data.peers,verify);
}
