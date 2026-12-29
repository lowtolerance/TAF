import {randomUUID} from 'node:crypto';

// One visit per authenticated account. A board hangup invalidates both
// unclaimed tickets and active streams, even before the transport hello.
export function admissions(origin,publicOrigin) {
  const parent=new URL(origin);
  if(publicOrigin!==undefined){
    const game=new URL(publicOrigin);
    if(parent.protocol!=='https:' || game.protocol!=='https:' || parent.origin!==origin ||
       game.origin!==publicOrigin || origin===publicOrigin)throw Error('Expected separate HTTPS origins');
  }else if(parent.origin!==origin || !['127.0.0.1','localhost','[::1]'].includes(parent.hostname)
    || parent.protocol!=='http:') throw Error('Expected a local board origin');
  const pending=new Map(), active=new Map();
  function issue({id,name,ready}) {
    if(typeof id!=='string'||!id.length||id.length>256||active.has(id))throw Error('Unavailable account');
    const key='tafquake-'+randomUUID().replaceAll('-','');
    let peer,resolve;
    const done=new Promise(r=>{resolve=r;});
    function close(){
      if(active.get(id)!==close)return;
      clearTimeout(timer);
      pending.delete(key);
      active.delete(id);
      peer?.terminate();
      resolve();
    }
    const timer=setTimeout(close,30000);
    timer.unref();
    active.set(id,close);
    pending.set(key,socket=>{
      pending.delete(key);
      peer=socket;
      socket.once('close',close);
      return {id,name,ready(info){clearTimeout(timer);ready?.(info);},started(){clearTimeout(timer);}};
    });
    return {key,close,done};
  }
  return {issue,has:key=>pending.has(key),claim:(key,socket)=>pending.get(key)?.(socket),
    close(){for(const end of active.values())end();}};
}
