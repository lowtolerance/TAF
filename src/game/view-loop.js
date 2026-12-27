import {createFixedStep} from './fixed-step.js';

// One simulation per runView. The host supplies the same virtual deadlines
// used by Studio and capture. Transport timeouts remain on their own clock.
export function viewLoop(options, timers, now, paint, fail, context) {
  const {tickRate=60,maxFPS=30,maxSteps=8,maxActions=64,update}=options;
  for (const [name,value,limit] of [['tickRate',tickRate,240],['maxFPS',maxFPS,120],
    ['maxSteps',maxSteps,32],['maxActions',maxActions,256]]) {
    if (!Number.isInteger(value) || value<1 || value>limit)
      throw RangeError(name+' must be an integer between 1 and '+limit);
  }
  if (typeof update!=='function') throw TypeError('Expected a synchronous simulation update');
  let timer, closed=false, paused=false, queue=[], tick=0, alpha=0, dropped=0, rejected=0;
  let next, busy=false;
  const period=1000/Math.max(tickRate,maxFPS);
  const clock=createFixedStep({tickRate,maxFPS,maxSteps,update(dt,n) {
    if (closed) return;
    tick=n;
    const actions=queue;
    queue=[];
    const value=update(dt,n,Object.freeze(actions),context);
    if (value && typeof value.then==='function') {
      Promise.resolve(value).catch(()=>{});
      throw TypeError('Simulation updates must be synchronous');
    }
  }});
  function schedule(time) {
    if (closed || paused) return;
    next+=period;
    if (next<=time) next+=period*(1+Math.floor((time-next)/period));
    timer=timers.setTimeout(wake,Math.max(1,Math.ceil(next-time)));
  }
  function wake() {
    timer=undefined;
    if (closed || paused) return;
    try {
      const time=now();
      busy=true;
      const frame=clock.advance(time);
      busy=false;
      alpha=frame.alpha;
      dropped+=frame.dropped;
      if (!closed && frame.render) paint();
      schedule(time);
    } catch (error) {
      busy=false;
      close();
      fail(error);
    }
  }
  function start() {
    if (closed || paused) return;
    next=now();
    clock.advance(next);
    schedule(next);
  }
  function cancel() {
    if (timer!==undefined) timers.clearTimeout(timer);
    timer=undefined;
  }
  function close() {
    closed=true;
    cancel();
    queue=[];
  }
  const controls=Object.freeze({
    get tick(){return tick;},get alpha(){return alpha;},get dropped(){return dropped;},
    get rejected(){return rejected;},get pending(){return queue.length;},get paused(){return paused;},
    enqueue(action) {
      if (closed || paused) return false;
      if (typeof action!=='string' || !/^[a-zA-Z0-9_.-]{1,64}$/.test(action))
        throw TypeError('Expected a short action name');
      if (queue.length>=maxActions) { rejected++;return false; }
      queue.push(action);
      return true;
    },
    pause() {
      if (closed || paused) return;
      if (busy) throw Error('Pause between simulation updates');
      clock.pause();
      paused=true;
      cancel();
    },
    resume() {
      if (closed || !paused) return;
      clock.resume();
      paused=false;
      start();
    },
  });
  return {start,close,controls};
}
