// One clock per viewer. A status reply measures the entire terminal path,
// including the SSH channel and the client's pending screen updates.
export function terminalPacing(probe) {
  let budget=48000, due=0, sent, next=0, replies=0, best=Infinity;
  let compact=true, blocked=false, debt=0, since=0;
  function reduce(){
    budget=Math.max(12000,Math.floor(budget*0.55));
    compact=true;
  }
  function acknowledge(now){
    if(sent===undefined)return;
    const elapsed=Math.max(1,now-sent);
    sent=undefined;
    best=Math.min(best,elapsed);
    replies++;
    if(elapsed>Math.max(175,best*2+45))reduce();
    else if(elapsed<Math.max(95,best+45) && elapsed<175)
      budget=Math.min(1200000,Math.ceil(budget*1.22));
    if(budget>=220000)compact=false;
    if(budget<125000)compact=true;
  }
  return {
    get compact(){return compact;},
    get budget(){return budget;},
    reply(key,now){
      if(key?.name!=='unknown'||key.seq!=='\x1b[0n')return false;
      acknowledge(now);
      return true;
    },
    allow(now,pressure){
      if(pressure){
        if(!blocked)reduce();
        blocked=true;
        return false;
      }
      blocked=false;
      if(sent!==undefined){
        const age=now-sent;
        if(replies && age>Math.max(180,best*2+60) && age<1500)return false;
        if(age>=1500){
          // Unanswered probes never cause a disconnect or a backlog of probes.
          budget=Math.min(budget,48000);
          compact=true;
        }
      }
      return now>=due;
    },
    frame(now,bytes){
      // Charge the actual encoded delta. Never bank idle time for a burst.
      debt=Math.max(0,debt-(now-since)*budget/1000)+bytes;
      since=now;
      due=now+Math.max(0,debt*1000/budget-12);
      if(sent===undefined && now>=next){
        sent=now;
        next=now+400;
        probe();
      }
    }
  };
}
