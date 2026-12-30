import { BLOCK, canOccupy, createPlayer, createWorld, mine, place, target } from '@lowtolerance/taf/voxel';

const { STONE, EARTH, MOSS, WOOD, LEAF, SAND, CRYSTAL }=BLOCK;
export const CAP=999;
export const RECIPES=Object.freeze([
  {output:SAND,amount:4,cost:{[STONE]:1,[CRYSTAL]:1}},
  {output:MOSS,amount:2,cost:{[LEAF]:2,[EARTH]:1}},
  {output:STONE,amount:2,cost:{[SAND]:2,[EARTH]:1}},
  {output:WOOD,amount:2,cost:{[MOSS]:2,[LEAF]:1}},
].map(r=>Object.freeze({...r,cost:Object.freeze(r.cost)})));

const validId=id=>typeof id==='string' && /^[a-zA-Z0-9_.-]{1,64}$/.test(id);
function validProfile({id,inventory,player:p}) {
  return validId(id) && Array.isArray(inventory) && inventory.length===9 &&
    inventory[0]===0 && inventory[1]===0 &&
    inventory.every(n=>Number.isInteger(n) && n>=0 && n<=CAP) && p &&
    [p.x,p.y,p.z,p.yaw,p.pitch,p.vy].every(Number.isFinite) &&
    Math.abs(p.x)<2**25 && Math.abs(p.z)<2**25 && p.y>=1 && p.y<=50 &&
    Math.abs(p.pitch)<=Math.PI/2 && Math.abs(p.vy)<=32 && typeof p.grounded==='boolean';
}

// One authoritative room per world. A turn never awaits between checking
// the face, changing the terrain and committing inventory to the same save.
export function createRoom({store,seed=store?.seed??1701}={}) {
  if(store?.seed!==undefined && seed!==store.seed) throw Error('World seed differs from save');
  const world=createWorld(seed), profiles=new Map(), online=new Map();
  if(store) {
    const saved=store.load();
    for(const edit of saved.edits) {
      if(!Array.isArray(edit) || edit.length!==4 || !world.set(...edit))
        throw Error('Invalid saved block');
    }
    for(const profile of saved.profiles) {
      if(!validProfile(profile) || profiles.has(profile.id)) throw Error('Invalid saved player');
      profiles.set(profile.id,profile);
    }
  }

  function join(id,notify=()=>{},name=id) {
    if(!validId(id)) throw Error('Invalid player ID');
    if(online.has(id)) throw Error('Player already online');
    const previous=profiles.get(id);
    let inventory=previous?.inventory.slice() ?? [0,0,4,4,4,4,0,0,0];
    const player=previous && canOccupy(world,previous.player) ? {...previous.player} : createPlayer(world);
    // Find open air above the shelf even when somebody built over spawn.
    while(!canOccupy(world,player)) player.y++;
    player.grounded=!canOccupy(world,{...player,y:player.y-1e-5});
    const member={player,notify,name:String(name).replace(/[^a-zA-Z0-9_.-]/g,'').slice(0,12)||'Guest'};
    online.set(id,member);
    function* peers() {
      for(const other of online.values()) if(other!==member) yield other;
    }
    function broadcast(event) {
      for(const other of peers()) other.notify(event);
    }
    function active() {
      if(online.get(id)!==member) throw Error('Session has ended');
    }
    function save(next,edit) {
      const profile={id,inventory:next.slice(),player:{...player}};
      store?.commit({...profile,edit});
      profiles.set(id,profile);
      inventory=next;
    }
    function craft(index) {
      active();
      const recipe=RECIPES[index];
      if(!Number.isInteger(index) || !recipe) return {error:'Unknown recipe'};
      const {output,amount,cost}=recipe;
      if(inventory[output]+amount>CAP) return {error:'Stack full'};
      const next=inventory.slice();
      for(const [block,n] of Object.entries(cost)) {
        if(next[block]<n) return {error:'Need materials'};
        next[block]-=n;
      }
      next[output]+=amount;
      save(next);
      return {output,amount};
    }
    function edit(action,selected) {
      active();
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
        if(!place(world,player,selected,Array.from(peers(),other=>other.player))) return {error:'No room'};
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
      try { save(inventory); }
      finally { broadcast('presence'); }
    }
    broadcast('presence');
    return {player,peers,get inventory(){return inventory;},edit,craft,leave,
      moved(){active();broadcast('move');}};
  }

  return {world,join,get online(){return online.size;}};
}
