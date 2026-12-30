import {createFixedStep} from './fixed-step.js';
import {tickAudio} from './tick-audio.js';

// One simulation per runView. The host supplies the same virtual deadlines
// used by Studio and capture. Transport timeouts remain on their own clock.
export function viewLoop(options, {timers, now, paint, fail, context, fps, plain, blocked}) {
  const {tickRate=60,maxFPS=30,maxSteps=8,maxActions=64,update}=options;
  for (const [name,value,limit] of [['tickRate',tickRate,240],['maxFPS',maxFPS,120],
    ['maxSteps',maxSteps,32],['maxActions',maxActions,256]]) {
    if (!Number.isInteger(value) || value<1 || value>limit)
      throw RangeError(name+' must be an integer between 1 and '+limit);
  }
  if (typeof update!=='function') throw TypeError('Expected a synchronous simulation update');
  let timer, closed=false, paused=false, queue=[], tick=0, alpha=0, dropped=0, rejected=0;
  let busy=false, suspended=false;
  const inactive=()=>closed || paused || suspended;
  const sound=tickAudio(options,{tickRate,timers,plain,blocked,now,
    currentTick:()=>busy && !inactive() ? tick : 0});
  const empty=Object.freeze([]);
  const clock=createFixedStep({tickRate,maxFPS,maxSteps,update(dt,n) {
    if (closed) return;
    tick=n;
    const actions=queue.length ? Object.freeze(queue) : empty;
    if (queue.length) queue=[];
    const value=update(dt,n,actions,context);
    if (value && typeof value.then==='function') {
      Promise.resolve(value).catch(()=>{});
      throw TypeError('Simulation updates must be synchronous');
    }
  }});
  function schedule(time) {
    if (inactive()) return;
    const work=Math.max(0,now()-time);
    timer=timers.setTimeout(wake,Math.max(1,Math.ceil(clock.nextDelay()-work)));
  }
  function wake() {
    timer=undefined;
    if (inactive()) return;
    try {
      const time=now();
      busy=true;
      const frame=clock.advance(time,fps?.());
      busy=false;
      alpha=frame.alpha;
      dropped+=frame.dropped;
      sound?.flush(frame,time);
      // An explicit Studio step is an inspection request, even at low FPS.
      if (!closed && (frame.render || (timers.stepping && frame.steps))) paint();
      schedule(time);
    } catch (error) {
      busy=false;
      close();
      fail(error);
    }
  }
  function start() {
    if (inactive()) return;
    const time=now();
    clock.advance(time,fps?.());
    schedule(time);
  }
  function cancel() {
    if (timer!==undefined) timers.clearTimeout(timer);
    timer=undefined;
  }
  // The Studio pause message can win the race with a due wall alarm.
  // Settle elapsed ticks before accepting paused input. A direct step already
  // advances the clock, and teardown must never dispatch another update.
  const unsubscribe=timers.onPause?.(reason=>{
    if (reason!=='pause' || inactive() || busy) return;
    cancel();
    wake();
  });
  function close() {
    if (closed) return;
    closed=true;
    unsubscribe?.();
    sound?.close();
    cancel();
    queue=[];
  }
  // A caller can retain its controls while a child owns the terminal.
  // Only the host can release suspension. Preserve the app's own pause intent.
  function setPause(app,host) {
    if (closed || (paused===app && suspended===host)) return;
    if (busy) throw Error('Pause between simulation updates');
    const held=inactive();
    paused=app;
    suspended=host;
    if (held===inactive()) return;
    if (inactive()) {
      clock.pause();
      sound?.reset();
      cancel();
    } else {
      clock.resume();
      start();
    }
  }
  const controls=Object.freeze({
    audio:sound?.controls,
    get tick(){return tick;},get alpha(){return alpha;},get dropped(){return dropped;},
    get rejected(){return rejected;},get pending(){return queue.length;},get paused(){return paused || suspended;},
    enqueue(action) {
      if (inactive()) return false;
      if (typeof action!=='string' || !/^[a-zA-Z0-9_.-]{1,64}$/.test(action))
        throw TypeError('Expected a short action name');
      if (queue.length>=maxActions) { rejected++;return false; }
      queue.push(action);
      return true;
    },
    pause:()=>setPause(true,suspended),
    resume:()=>setPause(false,suspended),
  });
  return {start,close,controls,suspend:()=>setPause(paused,true),resume:()=>setPause(paused,false)};
}
