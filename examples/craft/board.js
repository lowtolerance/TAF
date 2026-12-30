import craft from './app.js';
import { createRoom } from './room.js';

function admissionError(code,message) {
  return Object.assign(new Error(message),{code});
}

// Create once per process. The host supplies authenticated account IDs and
// owns the terminal sessions. Only the board owns the room and its store.
export function createCraftBoard({store,seed,capacity=8,automatic=true,startSeconds}={}) {
  if(!Number.isSafeInteger(capacity) || capacity<1) throw new RangeError('Invalid Craft capacity');
  const room=createRoom({store,seed,automatic,startSeconds});
  const active=new Set();
  let closed=false;

  async function play(ui,account) {
    if(closed) throw admissionError('CRAFT_CLOSED','Craft board is closed');
    const {id,name,graphics}=account??{};
    if(typeof id!=='string' || !/^[a-zA-Z0-9_.-]{1,64}$/.test(id))
      throw admissionError('CRAFT_ID','Invalid Craft account ID');
    if(active.has(id)) throw admissionError('CRAFT_DUPLICATE','Account already playing Craft');
    if(active.size>=capacity) throw admissionError('CRAFT_FULL','Craft board is full');
    active.add(id);
    try {
      return await craft(ui,{room,id,name:typeof name==='string' ? name : 'Guest',graphics:graphics===true});
    } finally {
      active.delete(id);
    }
  }

  function close() {
    if(closed) return true;
    if(active.size || room.online) return false;
    closed=true;
    store?.close?.();
    return true;
  }

  return {room,play,close,get online(){return room.online;}};
}
