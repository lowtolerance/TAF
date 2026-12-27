// Independent build and preview pools use the same cancellation and FIFO
// rules. A running slot stays occupied until the operation or live session
// settles, even if the caller disconnects while the worker is starting.
import {addAbortListener} from 'node:events';
import {ProjectError} from '@lowtolerance/taf/dev';

const stopped=()=>new ProjectError('TAF_JOB_CLOSED','Studio queue is closed.');

export function createAdmission({concurrency,maxQueued,timeoutMs,refreshMs,queueTimeoutMs=60000,controls}) {
  if (!Number.isInteger(queueTimeoutMs) || queueTimeoutMs<1 || queueTimeoutMs>900000)
    throw new ProjectError('TAF_JOB_OPTIONS','Invalid Studio queue deadline.');
  // One stable scope per authenticated tenant and user. No owner can fill
  // the FIFO or reacquire a slot ahead of an already waiting owner.
  const pending=new Map(), waiting=[];
  let running=0, closed=false, poll;
  function pump() {
    while (!closed && running<concurrency && waiting.length) waiting.shift().start();
  }
  async function run(owner,action,signal,authorize,operation,workspace) {
    if (closed) throw stopped();
    signal?.throwIfAborted();
    if (pending.has(owner) || (workspace && [...pending.values()].some(item=>item.workspace===workspace)))
      throw new ProjectError('TAF_JOB_BUSY','A job is already pending for this caller or project.');
    if (running>=concurrency && waiting.length>=maxQueued)
      throw new ProjectError('TAF_JOB_FULL','Studio queue full. Try again later.');

    const slot=Promise.withResolvers(), done=Promise.withResolvers(), stop=new AbortController();
    let timer, session;
    function finish() {
      if (pending.get(owner)!==request) return;
      pending.delete(owner);
      listener?.[Symbol.dispose]();
      clearTimeout(deadline);
      if (timer!==undefined) {
        clearTimeout(timer);
        running--;
      } else waiting.splice(waiting.indexOf(request),1);
      if (!pending.size) { clearInterval(poll); poll=undefined; }
      done.resolve();
      pump();
    }
    function cancel(reason) {
      if (stop.signal.aborted) return;
      stop.abort(reason);
      // Remove a waiter synchronously, before a concurrent exit can start it.
      if (timer===undefined) {
        finish();
        slot.reject(reason);
      }
    }
    function check() {
      stop.signal.throwIfAborted();
      try { authorize?.(); } catch (error) { cancel(error); }
      stop.signal.throwIfAborted();
    }
    const request={workspace,cancel,check,done:done.promise,start() {
      clearTimeout(deadline);
      running++;
      timer=setTimeout(()=>cancel(new ProjectError('TAF_JOB_TIMEOUT','Studio timed out.')),timeoutMs);
      slot.resolve();
    }};
    const deadline=setTimeout(()=>cancel(new ProjectError('TAF_JOB_WAIT','Studio queue wait expired.')),queueTimeoutMs);
    const listener=signal && addAbortListener(signal,()=>cancel(signal.reason));
    pending.set(owner,request);
    waiting.push(request);
    poll ??= setInterval(()=>{
      for (const item of [...pending.values()]) {
        try { item.check(); } catch { /* check has already withdrawn access */ }
      }
    },refreshMs);
    pump();

    try {
      await slot.promise;
      check();
      const result=await operation(stop.signal,check);
      if (controls && action==='live') {
        session=result;
        session.finished.then(finish,finish);
      }
      check();
      return session ? controls(session,check) : result;
    } catch (error) {
      await session?.close();
      stop.signal.throwIfAborted();
      throw error;
    } finally { if (!session) finish(); }
  }

  return Object.freeze({
    run,
    stats:()=>({running,queued:waiting.length,closed}),
    async close() {
      closed=true;
      const requests=[...pending.values()];
      for (const request of requests) request.cancel(stopped());
      await Promise.all(requests.map(r=>r.done));
    },
  });
}
