// Reducers for host-owned snapshots. The host supplies time, account IDs,
// adjudication and the transaction that saves both the world and these records.
import {copy} from './game-data.js';

const natural=n=>Number.isSafeInteger(n) && n>=0;
const positive=n=>natural(n) && n>0;
const name=s=>typeof s==='string' && /^[a-zA-Z0-9_.:/-]{1,128}$/.test(s);
const record=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const shape=(x,keys)=>record(x) && Object.keys(x).length===keys.length &&
  keys.every(k=>Object.hasOwn(x,k));

function check(ok,what) {
  if (!ok) throw TypeError('Invalid asynchronous game '+what);
}
function add(a,b) {
  if (!Number.isSafeInteger(a+b)) throw RangeError('Asynchronous game counter exhausted');
  return a+b;
}
function command(input,since,keys) {
  let c;
  try { c=copy(input,4096,10); } catch { return null; }
  if (!record(c) || !name(c.player) || !natural(c.now) || c.now<since ||
    !Object.keys(c).every(k=>k==='player' || k==='now' || keys.includes(k))) return null;
  return c;
}

const turnKeys=['version','players','turnMs','turn','now','current','deadline','finished','winner'];
function turns(value) {
  const s=copy(value,65536);
  check(shape(s,turnKeys) && s.version===1 && natural(s.now) && positive(s.turnMs) &&
    positive(s.turn) && Array.isArray(s.players) && s.players.length>=1 && s.players.length<=256 &&
    s.players.every(name) && new Set(s.players).size===s.players.length,'turn roster');
  if (s.finished===true) {
    check(s.current===null && s.deadline===null &&
      (s.winner===null || s.players.includes(s.winner)) &&
      (s.players.length>1 || s.winner===s.players[0]),'turn result');
  } else {
    check(s.finished===false && s.winner===null && s.players.length>=2 &&
      s.players.includes(s.current) && positive(s.deadline) && s.deadline>s.now &&
      s.deadline-s.now<=s.turnMs,'turn deadline');
  }
  return s;
}

export function createTurns({players,now=0,turnMs}) {
  const roster=copy(players,65536);
  check(natural(now) && positive(turnMs) && Array.isArray(roster),'turn settings');
  return turns({version:1,players:roster,turnMs,turn:1,now,current:roster[0],
    deadline:add(now,turnMs),finished:false,winner:null});
}

// Fold arbitrarily many missed turns into a single exact rotation. The next
// deadline stays anchored to the old schedule even after a lengthy shutdown.
function catchUp(s,now) {
  if (s.finished || now<s.deadline) return Object.freeze({...s,now});
  const missed=Number(BigInt(now-s.deadline)/BigInt(s.turnMs)+1n);
  const index=(s.players.indexOf(s.current)+missed%s.players.length)%s.players.length;
  const turn=add(s.turn,missed),deadline=add(s.deadline,missed*s.turnMs);
  return Object.freeze({...s,now,current:s.players[index],turn,deadline});
}
export function advanceTurns(state,now) {
  const s=turns(state);
  check(natural(now) && now>=s.now,'clock');
  return catchUp(s,now);
}

function act(state,input,resign) {
  const prior=turns(state);
  const c=command(input,prior.now,resign?['turn']:['turn','winner']);
  if (!c || prior.finished) return null;
  const s=catchUp(prior,c.now);
  if (s.turn!==c.turn || !s.players.includes(c.player)) return null;
  const onMove=c.player===s.current;
  if (!resign && !onMove) return null;
  const players=resign ? Object.freeze(s.players.filter(p=>p!==c.player)) : s.players;
  const turn=add(s.turn,1);
  if (players.length===1 || Object.hasOwn(c,'winner')) {
    const winner=players.length===1 ? players[0] : c.winner;
    if (winner!==null && !players.includes(winner)) return null;
    return Object.freeze({...s,players,turn,finished:true,winner,current:null,deadline:null});
  }
  // An off-turn resignation revokes the outstanding token but cannot give
  // the current player extra time.
  const current=onMove ? s.players[(s.players.indexOf(s.current)+1)%s.players.length] : s.current;
  return Object.freeze({...s,players,turn,current,deadline:onMove?add(c.now,s.turnMs):s.deadline});
}
export function playTurn(state,input) { return act(state,input,false); }
export function resignTurn(state,input) { return act(state,input,true); }

const maxMissions=256;
const ledgerKeys=['version','balances','total','escrow','now','nextId','missions'];
const jobKeys=['id','owner','assignee','objective','created','expires','status','reward','settledAt'];
const active=m=>m.status==='open' || m.status==='claimed';
function objective(value) {
  if (!record(value) || !name(value.kind)) return false;
  try { copy(value,2048,6); return true; } catch { return false; }
}
function funds(balances) {
  check(record(balances),'wallets');
  const accounts=Object.keys(balances);
  check(accounts.length>0 && accounts.length<=512,'wallet count');
  let total=0;
  for (const player of accounts) {
    check(name(player) && natural(balances[player]),'wallet');
    total=add(total,balances[player]);
  }
  return total;
}
function ledger(value) {
  const s=copy(value);
  check(shape(s,ledgerKeys) && s.version===1 && natural(s.now) && positive(s.nextId) &&
    natural(s.escrow) && Array.isArray(s.missions) &&
    s.missions.length===Math.min(s.nextId-1,maxMissions),'mission board');
  check(add(funds(s.balances),s.escrow)===s.total,'balance total');
  const member=id=>name(id) && Object.hasOwn(s.balances,id);
  let escrow=0,last=0,created=0;
  for (const m of s.missions) {
    check(shape(m,jobKeys) && positive(m.id) && m.id>last && member(m.owner) &&
      (m.assignee===null || (member(m.assignee) && m.assignee!==m.owner)) &&
      positive(m.reward) && m.reward<=s.total && objective(m.objective) &&
      natural(m.created) && m.created>=created && m.created<=s.now &&
      positive(m.expires) && m.expires>m.created,'mission');
    if (active(m)) {
      check(m.settledAt===null && m.expires>s.now &&
        (m.status==='open')===(m.assignee===null),'mission claim');
      escrow=add(escrow,m.reward);
    } else {
      check(natural(m.settledAt) && m.settledAt>=m.created && m.settledAt<=s.now &&
        (m.status==='expired' ? m.settledAt===m.expires :
          m.settledAt<m.expires && ((m.status==='completed' && m.assignee!==null) ||
          (m.status==='cancelled' && m.assignee===null))),'mission settlement');
    }
    last=m.id;
    created=m.created;
  }
  check(last===s.nextId-1 && escrow===s.escrow,'escrow');
  return s;
}

export function createMissionBoard({balances,now=0}) {
  const wallets=copy(balances);
  check(natural(now),'clock');
  return Object.freeze({version:1,balances:wallets,total:funds(wallets),escrow:0,now,nextId:1,
    missions:Object.freeze([])});
}

// Work on one short-lived draft. Only its fully settled result is returned.
function draft(s,now) {
  const board={...s,now,balances:{...s.balances},missions:s.missions.slice()};
  for (const [i,m] of board.missions.entries())
    if (active(m) && m.expires<=now) settle(board,i,'expired');
  return board;
}
function settle(board,index,status) {
  const m=board.missions[index];
  const recipient=status==='completed'?m.assignee:m.owner;
  board.escrow-=m.reward;
  board.balances[recipient]+=m.reward;
  board.missions[index]={...m,status,settledAt:status==='expired'?m.expires:board.now};
}
function seal(board) {
  Object.freeze(board.balances);
  for (const m of board.missions) Object.freeze(m);
  Object.freeze(board.missions);
  return Object.freeze(board);
}
export function advanceMissions(state,now) {
  const s=ledger(state);
  check(natural(now) && now>=s.now,'clock');
  return seal(draft(s,now));
}

export function postMission(state,input) {
  const s=ledger(state);
  const c=command(input,s.now,['id','objective','reward','expires']);
  if (!c || (c.id!==undefined && c.id!==s.nextId) || !Object.hasOwn(s.balances,c.player) ||
    !positive(c.reward) || !positive(c.expires) || c.expires<=c.now || !objective(c.objective)) return null;
  const board=draft(s,c.now);
  if (board.balances[c.player]<c.reward) return null;
  if (board.missions.length===maxMissions) {
    // Preserve every outstanding obligation. Retire only settled history.
    const i=board.missions.findIndex(m=>!active(m));
    if (i<0) return null;
    board.missions.splice(i,1);
  }
  board.balances[c.player]-=c.reward;
  board.escrow+=c.reward;
  board.missions.push({id:board.nextId,owner:c.player,assignee:null,objective:c.objective,
    created:c.now,expires:c.expires,status:'open',reward:c.reward,settledAt:null});
  board.nextId=add(board.nextId,1);
  return seal(board);
}

function request(state,input,operation,verify) {
  const s=ledger(state);
  const c=command(input,s.now,['id']);
  if (!c || !positive(c.id) || !Object.hasOwn(s.balances,c.player)) return null;
  const board=draft(s,c.now);
  const i=board.missions.findIndex(m=>m.id===c.id);
  const m=board.missions[i];
  if (operation==='completed') {
    if (m?.status!=='claimed' || m.assignee!==c.player || typeof verify!=='function' ||
      verify(m.objective,m)!==true) return null;
    settle(board,i,operation);
  } else {
    if (m?.status!=='open') return null;
    if (operation==='claimed') {
      if (m.owner===c.player) return null;
      board.missions[i]={...m,status:operation,assignee:c.player};
    } else {
      if (m.owner!==c.player) return null;
      settle(board,i,operation);
    }
  }
  return seal(board);
}

export function claimMission(state,input) { return request(state,input,'claimed'); }
export function cancelMission(state,input) { return request(state,input,'cancelled'); }
export function completeMission(state,input,verify) { return request(state,input,'completed',verify); }
