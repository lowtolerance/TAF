import { BLOCK, canOccupy, createPlayer, createWorld, createWildlife, daylight, mine, place, step, target } from '@lowtolerance/taf/voxel';

const { STONE, EARTH, MOSS, WOOD, LEAF, SAND, CRYSTAL }=BLOCK;
export const CAP=999;
const RATION_CAP=99;
export const RECIPES=Object.freeze([
  {output:SAND,amount:4,cost:{[STONE]:1,[CRYSTAL]:1}},
  {output:MOSS,amount:2,cost:{[LEAF]:2,[EARTH]:1}},
  {output:STONE,amount:2,cost:{[SAND]:2,[EARTH]:1}},
  {output:WOOD,amount:2,cost:{[MOSS]:2,[LEAF]:1}},
].map(r=>Object.freeze({...r,cost:Object.freeze(r.cost)})));
const ration={output:'Ration',amount:1,cost:{[LEAF]:2}};

// Stage the entire exchange against this account's stock. Unlike a bag with
// interchangeable slots, each material has its own limit and rations live in
// survival. Neither half becomes visible before the single profile commit.
function exchange(inventory,survival,recipe) {
  const {output,amount,cost}=recipe;
  const food=recipe===ration;
  const next=inventory.slice();
  let short=false;
  for(const [block,n] of Object.entries(cost)) {
    next[block]-=n;
    if(next[block]<0) short=true;
  }
  const total=(food ? survival.rations : next[output])+amount;
  if(total>(food ? RATION_CAP : CAP)) return {error:'Stack full'};
  if(short) return {error:food ? 'Need 2 Leaf' : 'Need materials'};
  if(!food) next[output]=total;
  return {inventory:next,survival:food ? {...survival,rations:total} : survival};
}

const starter=()=>({health:10,food:10,rations:2,elapsed:0});
const validCount=(n,max)=>Number.isInteger(n) && n>=0 && n<=max;
function validSurvival(s) {
  return s===undefined || (s && validCount(s.health,10) && validCount(s.food,10) &&
    validCount(s.rations,RATION_CAP) && validCount(s.elapsed,s.food ? 224 : 49));
}

const validId=id=>typeof id==='string' && /^[a-zA-Z0-9_.-]{1,64}$/.test(id);
function validProfile({id,inventory,player:p,survival}) {
  return validId(id) && validSurvival(survival) && Array.isArray(inventory) && inventory.length===9 &&
    inventory[0]===0 && inventory[1]===0 &&
    [...inventory].every(n=>validCount(n,CAP)) && p &&
    [p.x,p.y,p.z,p.yaw,p.pitch,p.vy].every(Number.isFinite) &&
    Math.abs(p.x)<2**25 && Math.abs(p.z)<2**25 && p.y>=1 && p.y<=50 &&
    Math.abs(p.pitch)<=Math.PI/2 && Math.abs(p.vy)<=32 && typeof p.grounded==='boolean';
}

function snapshot({id,inventory,player,survival=starter()}) {
  return {id,inventory:Object.freeze([...inventory]),player:Object.freeze({...player}),
    survival:Object.freeze({...survival})};
}

// One authoritative room per world. A turn never awaits between checking
// the face, changing the terrain and committing inventory to the same save.
export function createRoom({store,seed=store?.seed??1701,startSeconds=120,automatic=true}={}) {
  if(store?.seed!==undefined && seed!==store.seed) throw Error('World seed differs from save');
  const world=createWorld(seed), profiles=new Map(), online=new Map();
  let dayTick=Math.floor(daylight(startSeconds).seconds*5);
  if(store) {
    const saved=store.load();
    if(saved.dayTick!==undefined) {
      if(!validCount(saved.dayTick,2999)) throw Error('Invalid saved time');
      dayTick=saved.dayTick;
    }
    for(const edit of saved.edits) {
      if(!Array.isArray(edit) || edit.length!==4 || !world.set(...edit))
        throw Error('Invalid saved block');
    }
    for(const profile of saved.profiles) {
      if(!validProfile(profile) || profiles.has(profile.id)) throw Error('Invalid saved player');
      profiles.set(profile.id,snapshot(profile));
    }
  }

  const wildlife=createWildlife(world,seed);
  let sky=daylight(dayTick/5), timer, failure;
  // One 5 Hz clock for the entire room. An empty room consumes no time.
  // Neither a fast graphics client nor a slow writer can add extra ticks.
  function advance() {
    if(failure) throw failure;
    if(!online.size) return;
    dayTick=(dayTick+1)%3000;
    sky=daylight(dayTick/5);
    const members=Array.from(online.values()).filter(m=>m.alive);
    const victims=wildlife.step(members.map(m=>m.player),sky,.2);
    for(const m of members) m.pulse(victims.includes(m.player));
  }
  function stop() {
    if(timer!==undefined) clearInterval(timer);
    timer=undefined;
  }
  function start() {
    if(!automatic || timer!==undefined) return;
    let due=performance.now()+200;
    timer=setInterval(()=>{
      try {
        const now=performance.now();
        // Keep suspended machines from applying minutes of damage at once.
        if(now-due>800) due=now;
        while(now+1>=due) { due+=200; advance(); }
      } catch(error) {
        failure=error;
        stop();
        for(const m of online.values()) m.notify('failure');
      }
    },200);
    timer.unref?.();
  }
  function spawn() {
    const p=createPlayer(world);
    while(!canOccupy(world,p)) p.y++;
    p.grounded=!canOccupy(world,{...p,y:p.y-1e-5});
    return p;
  }

  function join(id,notify=()=>{},name=id) {
    if(failure) throw failure;
    if(!validId(id)) throw Error('Invalid player ID');
    if(online.has(id)) throw Error('Player already online');
    const previous=profiles.get(id);
    let inventory=previous?.inventory ?? Object.freeze([0,0,4,4,4,4,0,0,0]);
    let survival=previous?.survival ?? Object.freeze(starter());
    const player=previous && canOccupy(world,previous.player) ? {...previous.player} : spawn();
    player.grounded=!canOccupy(world,{...player,y:player.y-1e-5});
    const member={player,notify,pulse,get alive(){return survival.health>0;},
      name:String(name).replace(/[^a-zA-Z0-9_.-]/g,'').slice(0,12)||'Guest'};
    online.set(id,member);
    start();
    function* peers() {
      for(const other of online.values()) if(other!==member && other.alive) yield other;
    }
    function broadcast(event) {
      for(const other of online.values()) if(other!==member) other.notify(event);
    }
    function active() {
      if(failure) throw failure;
      if(online.get(id)!==member) throw Error('Session has ended');
    }
    function save(next,edit,stats=survival,position=player) {
      const profile=snapshot({id,inventory:next,player:position,survival:stats});
      if(store?.commit({...profile,edit,dayTick})===false) throw Error('TAF-Craft save rejected');
      profiles.set(id,profile);
      inventory=profile.inventory;
      survival=profile.survival;
      if(position!==player) Object.assign(player,position);
    }
    function pulse(bitten) {
      // An earlier notification in this tick may have replaced this session.
      if(online.get(id)!==member || !member.alive) return;
      const next={...survival,elapsed:survival.elapsed+1};
      let cause='';
      if(next.food && next.elapsed>=225) {
        next.food--;
        next.elapsed=0;
      } else if(!next.food && next.elapsed>=50) {
        next.health--;
        next.elapsed=0;
        cause='Starving';
      }
      if(bitten) {
        next.health=Math.max(0,next.health-2);
        cause='Briar bite';
      }
      // Persist at material changes, not on every simulation frame.
      if(cause || next.food!==survival.food) save(inventory,undefined,next);
      else survival=Object.freeze(next);
      notify(cause ? 'hurt' : 'pulse',cause);
    }
    function move(input,dt) {
      active();
      if(!member.alive) return;
      const {x,y,z,vy}=player;
      // Stage a potentially damaging landing so a failed save cannot later
      // persist the landed position without its health cost on disconnect.
      const falling=vy < -14;
      const next=step(world,falling ? {...player} : player,input,dt);
      if(falling && next.grounded) {
        const damage=Math.ceil((-vy-14)/2);
        save(inventory,undefined,{...survival,health:Math.max(0,survival.health-damage)},next);
        notify('hurt','Hard landing');
      } else if(falling) Object.assign(player,next);
      if(player.x!==x || player.y!==y || player.z!==z) broadcast('move');
    }
    function eat() {
      active();
      if(!member.alive) return {error:'Respawn first'};
      if(!survival.rations) return {error:'No rations'};
      if(survival.food===10 && survival.health===10) return {error:'Already full'};
      save(inventory,undefined,{food:Math.min(10,survival.food+4),health:Math.min(10,survival.health+3),
        rations:survival.rations-1,elapsed:0});
      return {message:'Ate ration'};
    }
    function strike() {
      active();
      if(!member.alive) return {error:'Respawn first'};
      let loot=0;
      const hit=wildlife.strike(player,({kind,killed})=>{
        if(!killed) return;
        loot=Math.min(RATION_CAP-survival.rations,kind==='Briar' ? 2 : 1);
        save(inventory,undefined,{...survival,rations:survival.rations+loot});
      });
      if(!hit) return {error:'No hit'};
      broadcast('strike');
      return {...hit,loot};
    }
    function respawn() {
      active();
      if(member.alive) return false;
      save(inventory,undefined,{...starter(),rations:survival.rations},spawn());
      broadcast('presence');
      return true;
    }
    function craft(index) {
      active();
      if(!member.alive) return {error:'Respawn first'};
      const recipe=index===4 ? ration : Number.isInteger(index) && RECIPES[index];
      if(!recipe) return {error:'Unknown recipe'};
      const next=exchange(inventory,survival,recipe);
      if(next.error) return next;
      save(next.inventory,undefined,next.survival);
      return {output:recipe.output,amount:recipe.amount};
    }
    function edit(action,selected) {
      active();
      if(!member.alive) return {error:'Respawn first'};
      const face=target(world,player);
      if(!face) return {error:'Out of reach'};
      const next=inventory.slice();
      let x=face.x,y=face.y,z=face.z;
      if(action==='mine') {
        if(next[face.id]>=CAP) return {error:'Stack full'};
        if(!mine(world,player)) return {error:'Bedrock'};
        next[face.id]++;
      } else if(action==='place') {
        if(!Number.isInteger(selected) || !next[selected]) return {error:'Empty stack'};
        if(!place(world,player,selected,[...wildlife.animals,...Array.from(peers(),other=>other.player)])) return {error:'No room'};
        x+=face.nx; y+=face.ny; z+=face.nz;
        next[selected]--;
      } else throw Error('Unknown edit');
      try {
        save(next,[x,y,z,world.override(x,y,z)]);
      } catch(error) {
        world.set(x,y,z,action==='mine' ? face.id : BLOCK.AIR);
        throw error;
      }
      broadcast('edit');
      return {block:action==='mine' ? face.id : selected};
    }
    function leave() {
      if(online.get(id)!==member) return;
      online.delete(id);
      if(!online.size) stop();
      try { if(!failure) save(inventory); }
      finally { broadcast('presence'); }
    }
    broadcast('presence');
    return {player,peers,get inventory(){return inventory;},get survival(){return survival;},
      move,edit,craft,eat,strike,respawn,leave,
      moved(){active();broadcast('move');}};
  }

  return {world,join,advance,wildlife,get sky(){return sky;},get failure(){return failure;},get online(){return online.size;}};
}
