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

// One clock per live Lab viewer. Keep ACK and input handling off the display
// clock. A short playout delay absorbs bursts without replaying stale frames.
export function createLabPlayout({delayMs=55,hz=60}={}) {
  if(!Number.isFinite(delayMs)||delayMs<0||delayMs>250||!Number.isFinite(hz)||hz<=0)
    throw RangeError('Invalid Lab display clock');
  const queue=[];
  let origin,last=-1,world,skipped=0;
  function push(frame,now) {
    const {tick,worldId}=frame.snapshot;
    if(world!==worldId || tick<last || origin===undefined || now-origin-tick*1000/hz>250){
      skipped+=queue.length;
      queue.length=0;
      world=worldId;
      origin=now+delayMs-tick*1000/hz;
    }
    // If a late first frame is followed by a catch-up burst, its arrival
    // time must not leave the entire stream permanently in the future.
    const ahead=origin+tick*1000/hz-now-delayMs;
    if(ahead>100){
      origin-=ahead;
      for(const entry of queue) entry.due-=ahead;
    }
    last=tick;
    if(queue.length===8) {queue.shift();skipped++;}
    queue.push({frame,due:origin+tick*1000/hz});
  }
  function take(now) {
    let latest;
    while(queue.length && queue[0].due<=now){
      if(latest) skipped++;
      latest=queue.shift().frame;
    }
    return latest;
  }
  return {push,take,get due(){return queue[0]?.due;},get skipped(){return skipped;}};
}

// Redundant control messages travel over two independent ordered links.
// Either copy can win. Only the authoritative submitter produces receipts.
export function createLabControls(player,send){
  function receive(seq,key){
    if(seq!==player.ack+1 || !player.submit(seq,key)) return false;
    send(seq);
    return true;
  }
  return {receive};
}
