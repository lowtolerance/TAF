// One ordered, reliable link. Pipelines deltas only within a bounded window.
// Receivers that miss a base reject the chain until a full snapshot arrives.
export function createLabTransport(room,{limit=8,retryMs=2500}={}) {
  if(!Number.isSafeInteger(limit)||limit<1||limit>64||!Number.isFinite(retryMs)||retryMs<=0)
    throw RangeError('Invalid transport bounds');
  let ack=0, sent=0, progress=0, retries=0;
  const pending=[];
  function acknowledge(sequence,now) {
    const index=pending.indexOf(sequence);
    if(index<0 || sequence<=ack) return false;
    pending.splice(0,index+1);
    ack=sequence;
    progress=now;
    return true;
  }
  function next(now,buffered=0) {
    if(buffered>65536) return null;
    const expired=pending.length && now-progress>=retryMs;
    if(!expired && pending.length>=limit) return null;
    const packet=room.packet(expired?0:sent);
    if(!packet || packet.sequence<=ack) return null;
    if(expired) {
      retries++;
      pending.length=0;
    }
    if(!pending.length) progress=now;
    sent=packet.sequence;
    pending.push(sent);
    return packet;
  }
  return {acknowledge,next,get ack(){return ack;},get retries(){return retries;}};
}
