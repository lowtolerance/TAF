import {copy} from './game-data.js';
import {createRoomStreams} from './replication.js';

const count=(n,min,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n) && n>=min && n<=max;
const name=s=>typeof s==='string' && /^[a-zA-Z0-9_.:/-]{1,128}$/.test(s);
function check(ok,what) {
  if (!ok) throw TypeError('Invalid game server '+what);
}

function snapshot(value,tick) {
  const {entities,meta}=copy(value,1048576,26);
  check(Array.isArray(entities) && entities.length<=4096 && meta!==undefined,'snapshot');
  const ids=new Set();
  for (const e of entities) {
    check(count(e.id,1) && !ids.has(e.id) && Number.isFinite(e.x) && Number.isFinite(e.y)
      && (e.z===undefined || Number.isFinite(e.z)),'entity');
    ids.add(e.id);
  }
  const state=Object.freeze({tick,entities,meta});
  check(bytes(JSON.stringify(state))<=1048576,'snapshot size');
  return state;
}

// History is read-only. Rewinding a hit test never rewinds a live simulation.
// The same reducer and bounded history serve the headless host and playback.
function timeline(initial,update,historyTicks) {
  check(typeof update==='function' && count(historyTicks,0,120),'timeline');
  let current=snapshot(initial,0);
  const history=new Map([[0,current]]);
  function advance({players,commands}) {
    const tick=current.tick+1;
    const at=t=>history.get(t)??null;
    const next=update(current,Object.freeze({tick,players,commands,at}));
    current=snapshot(next,tick);
    history.set(tick,current);
    history.delete(tick-historyTicks-1);
    return current;
  }
  return {get current(){return current;}, advance,at:t=>history.get(t)??null};
}

const maxLog=16*1024*1024;
const bytes=s=>new TextEncoder().encode(s).length;
export function createGameServer({game,initial,update,validate,capacity=4,spectators=8,
  historyTicks=30,spectatorDelay=0,reconnectTicks=120,perTick=4,
  include,describe,recordBytes=4*1024*1024}) {
  check(name(game) && count(capacity,1,256) && count(spectators,0,1024) &&
    count(reconnectTicks,0,36000) && count(spectatorDelay,0,historyTicks) &&
    count(perTick,1,16) && count(recordBytes,0,maxLog),'limits');
  for (const cb of [validate,include,describe]) check(cb===undefined || typeof cb==='function','callback');
  const clock=timeline(initial,update,historyTicks);
  const streams=createRoomStreams(include,describe);
  const seats=new Map(), log=[];
  const first=clock.current;
  const header={version:1,game,historyTicks,perTick,initial:first};
  let remaining=recordBytes-bytes(JSON.stringify({...header,frames:[]}));
  let nextId=1,closed=false,busy=false;
  const available=()=>!busy && !closed;
  const occupied=spectator=>[...seats.values()].filter(p=>p.spectator===spectator).length;

  // Identity always comes from the host. No input packet can set its player
  // number, issue a command for a peer, or replace an active connection.
  function attach(seat) {
    const viewer=Object.freeze({id:seat.id,spectator:seat.spectator});
    const stream=streams.open(viewer);
    const active=()=>seat.link===link && !closed && seats.get(seat.identity)===seat;
    function input(sequence,value,seen=clock.current.tick) {
      if (!available() || !active() || viewer.spectator || seat.queue.length>=perTick ||
          !count(sequence,1) || sequence!==seat.next ||
          !count(seen,seat.joined,clock.current.tick) || !clock.at(seen)) return false;
      busy=true;
      try {
        const data=copy(value,4096,26);
        if (validate && validate(data)!==true) return false;
        seat.queue.push(Object.freeze({player:seat.id,sequence,seen,data}));
        seat.next++;
        return true;
      } catch { return false; }
      finally { busy=false; }
    }
    function read() {
      if (!available() || !active()) return null;
      const state=clock.at(clock.current.tick-(viewer.spectator ? spectatorDelay : 0));
      if (!state) return null;
      busy=true;
      try { return stream.publish(state); }
      finally { busy=false; }
    }
    function retire(reserve) {
      if (!available() || !active()) return false;
      stream.reset();
      seat.link=null;
      if (reserve && !seat.spectator && reconnectTicks) seat.until=clock.current.tick+reconnectTicks;
      else seats.delete(seat.identity);
      return true;
    }
    const link=Object.freeze({...viewer,input,read,
      get active(){return active();},
      get next(){return active()?seat.next:0;},
      get processed(){return active()?seat.processed:0;},
      ack:revision=>available() && active() && stream.ack(revision),
      resync() { if (available() && active()) stream.reset(); },
      disconnect:()=>retire(true),leave:()=>retire(false),
    });
    seat.link=link;
    return link;
  }
  function join(identity,{spectator=false}={}) {
    if (!available() || !name(identity) || typeof spectator!=='boolean' || seats.has(identity) ||
        occupied(spectator)>=(spectator?spectators:capacity)) return null;
    const seat={identity,id:spectator?0:nextId++,spectator,joined:clock.current.tick,
      next:1,processed:0,queue:[],link:null};
    seats.set(identity,seat);
    return attach(seat);
  }
  function resume(identity) {
    const seat=seats.get(identity);
    return available() && seat && !seat.link && seat.until>clock.current.tick ? attach(seat) : null;
  }
  function step() {
    check(available(),'step');
    busy=true;
    try {
      const active=[...seats.values()].filter(seat=>!seat.spectator);
      const players=Object.freeze(active.map(p=>p.id));
      const commands=Object.freeze(active.flatMap(p=>p.queue));
      const frame=Object.freeze({players,commands});
      const result=clock.advance(frame);
      streams.clear();
      for (const seat of active) {
        seat.processed=seat.next-1;
        seat.queue.length=0;
        if (!seat.link && seat.until<=result.tick) seats.delete(seat.identity);
      }
      if (remaining>=0) {
        remaining-=bytes(JSON.stringify(frame))+(log.length?1:0);
        if (remaining>=0) log.push(frame);
        else log.length=0; // Never return a silently truncated recording.
      }
      return result;
    } finally { busy=false; }
  }
  return Object.freeze({
    get state(){return clock.current;},
    get players(){return occupied(false);},
    get spectators(){return occupied(true);},
    get recording(){return remaining>=0;},
    join,resume,step,at:clock.at,
    recordingData:()=>remaining<0 ? null : Object.freeze({...header,frames:Object.freeze(log.slice())}),
    close(){
      check(!busy,'close');
      for (const seat of seats.values()) seat.link?.resync();
      closed=true;
      streams.clear();
      seats.clear();
    },
  });
}

export function replayGame(recording,{game,update,validate,onFrame}) {
  const saved=copy(recording,maxLog);
  check(saved.version===1 && name(game) && saved.game===game && saved.initial.tick===0 &&
    count(saved.perTick,1,16) && Array.isArray(saved.frames),'recording');
  const clock=timeline(saved.initial,update,saved.historyTicks);
  const sequences=new Map(),joined=new Map();
  let last=0,prior=new Set();
  for (const {players,commands} of saved.frames) {
    check(Array.isArray(players) && players.length<=256 &&
      Array.isArray(commands) && commands.length<=players.length*saved.perTick,'frame');
    const present=new Set();
    let previous=0;
    for (const id of players) {
      check(count(id,previous+1) && (prior.has(id) || id>last),'roster');
      if (!prior.has(id)) joined.set(id,clock.current.tick);
      present.add(id);
      previous=id;
      last=Math.max(last,id);
    }
    prior=present;
    previous=0;
    let used=0;
    for (const command of commands) {
      const {player,sequence,seen,data}=command;
      used=previous===player?used+1:1;
      check(used<=saved.perTick && Object.keys(command).length===4,'input quota');
      check(present.has(player) && player>=previous &&
        sequence===(sequences.get(player)??0)+1 && count(seen,joined.get(player)) && clock.at(seen),'command');
      copy(data,4096,26);
      check(!validate || validate(data)===true,'replay input');
      sequences.set(player,sequence);
      previous=player;
    }
    const state=clock.advance({players,commands});
    onFrame?.(state);
  }
  return clock.current;
}

// A host consumes a ready lobby, authenticates each member again at the
// connection boundary and assigns the returned seats to a fresh game server.
export function createMatchmaker({size=4,minimum=size,capacity=1024}={}) {
  check(count(size,1,256) && count(minimum,1,size) && count(capacity,size,65536),'lobby limits');
  const queue=new Map();
  function join(identity,mode='default') {
    if (!name(identity) || !name(mode) || queue.has(identity) || queue.size>=capacity) return false;
    queue.set(identity,{mode,ready:false});
    return true;
  }
  function ready(identity,value=true) {
    const slot=queue.get(identity);
    if (!slot || typeof value!=='boolean') return false;
    slot.ready=value;
    return true;
  }
  function take(mode='default') {
    const players=[];
    for (const [key,slot] of queue) {
      if (slot.mode===mode && slot.ready) players.push(key);
      if (players.length===size) break;
    }
    if (players.length<minimum) return null;
    for (const key of players) queue.delete(key);
    return Object.freeze(players);
  }
  return Object.freeze({join,ready,take,leave:identity=>queue.delete(identity),get size(){return queue.size;}});
}
