import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement as h,runView} from '@lowtolerance/taf';
import {createAudio} from '@lowtolerance/taf/audio';
import {captureApp,assertCleanCapture,createTestClock} from '@lowtolerance/taf/testing';
import {viewLoop} from '../src/game/view-loop.js';
import {playbackClock} from '../src/dev/playback-clock.js';

const cues=[{name:'hit',asset:'test',maxLateMs:75}];
const draw=ctx=>h('text',{},String(ctx.simulation.tick));
function host(options={}) {
  const events=[], live=new Set();
  const adapter={
    start(token,id) { events.push(id); live.add(token); },
    stop(token) { events.push('stop'); live.delete(token); },
    ...options,
  };
  const audio=createAudio({granted:true,consent:true,effects:true,assets:['test','other'],adapter});
  return {audio,events,live,adapter};
}
function app(simulation,onKey) {
  return ui=>runView(ui,draw,{onKey,simulation:{tickRate:20,cues,audio:ui.services.audio,...simulation}});
}
const tick={advance:50};
test('tick lateness includes catch-up, fraction of a tick, discarded debt and adapter delay',async()=>{
  const {audio,events}=host({latencyMs:15});
  let loop;
  const report=await captureApp(app({maxSteps:3,update(dt,n,actions,ctx) {
    loop=ctx.simulation;
    assert.equal(loop.audio.cue('unknown'),false);
    loop.audio.cue('hit');
  }}),{services:{audio},steps:[{advance:160},{advance:250}]});
  // First wake at 160 ms has projected lags 125, 75 and 25. The second
  // drops two steps so even its newest event is stale.
  assert.deepEqual(loop.audio.stats(),{started:2,dropped:4,maxLagMs:75});
  assert.equal(loop.dropped,2);
  assert.deepEqual(events,['test','test','stop','stop']);
  assert.equal(loop.audio.cue('hit'),false);
  assertCleanCapture(report);
});

test('voice and burst limits are local and bounded, newest pending cue wins',async()=>{
  const {audio,events}=host();
  let sound;
  const outside=audio.play('other');
  const report=await captureApp(app({maxVoices:1,cues:[...cues,{name:'other',asset:'other'}],
    update(dt,n,actions,ctx) {
      sound=ctx.simulation.audio;
      for (let i=0;i<100;i++) sound.cue('other');
      sound.cue('hit');
    }}),{services:{audio},steps:[tick,tick]});
  assert.deepEqual(sound.stats(),{started:1,dropped:201,maxLagMs:0});
  assert.deepEqual(events,['other','test','stop']);
  assert.equal(outside.active,true);
  audio.dispose();
  assertCleanCapture(report);
});

test('pause, replay mute, seek reset and child suspension discard owned voices only',async()=>{
  const {audio,events}=host();
  let sound;
  const report=await captureApp(app({update(dt,n,actions,ctx) {
    sound=ctx.simulation.audio;
    sound.cue('hit');
    if (n===6) sound.reset();
  }},({key},ctx)=>{
    const loop=ctx.simulation;
    assert.equal(sound.cue('hit'),false,'only a synchronous update may cue');
    if (key.ch==='p') loop.pause();
    if (key.ch==='r') loop.resume();
    if (key.ch==='m') sound.mute();
    if (key.ch==='u') sound.mute(false);
  }),{services:{audio},steps:[tick,{key:'p'},{advance:1000},{key:'r'},tick,{key:'m'},tick,
    {key:'u'},tick,tick,tick]});
  assert.equal(audio.muted,false);
  assert.deepEqual(events,['test','stop','test','stop','test','test','stop','stop']);
  assert.deepEqual(sound.stats(),{started:4,dropped:2,maxLagMs:0});
  assertCleanCapture(report);
});

test('a child view pauses its parent audio and resume waits for another tick',async()=>{
  const {audio,events}=host();
  const report=await captureApp(ui=>app({update(dt,n,actions,ctx) {ctx.simulation.audio.cue('hit');}},
    ()=>ui.push(child=>runView(child,()=>{
      assert.deepEqual(events,['test','stop']);
      return h('text',{},'Child');
    },{onKey:(_,ctx)=>ctx.exit()})))(ui),
    {services:{audio},steps:[tick,{key:'enter'},{advance:1000},{key:'escape'},tick]});
  assert.deepEqual(events,['test','stop','test','stop']);
  assertCleanCapture(report);
});

for (const profile of ['ansi','modern','web']) test('optional audio on '+profile,async()=>{
  for (const mode of ['absent','silent','plain','lost','muted','blocked','invalid','granted']) {
    if (mode==='plain' && profile==='web') continue;
    const {audio,events}=host({
      get latencyMs() { return mode==='invalid' ? NaN : 0; },
      get blocked() { return mode==='blocked'; },
      start(_,id) { if (mode==='lost') throw Error('unplugged'); events.push(id); },
    });
    if (mode==='muted') audio.mute();
    const services=mode==='absent' ? {} : {audio:mode==='silent' ? createAudio() : audio};
    let count=0;
    const report=await captureApp(app({update(dt,n,actions,ctx) {
      count++;
      ctx.simulation.audio.cue('hit');
    }}),{services,profile,cols:40,rows:14,plain:mode==='plain',steps:[tick,tick]});
    assert.equal(count,2);
    assert.equal(events.filter(id=>id==='test').length,mode==='granted' ? 2 : 0,mode);
    if (mode==='lost') assert.equal(audio.supported,false);
    assertCleanCapture(report);
  }
});

test('Studio pauses immediately and stepping or output backpressure cannot leave a backlog',()=>{
  const {audio,events}=host(), wall=createTestClock(), timers=playbackClock(wall);
  let blocked=false;
  const loop=viewLoop({tickRate:20,audio,cues,update(){loop.controls.audio.cue('hit');}},
    {now:timers.now,timers,paint(){},fail(e){throw e;},blocked:()=>blocked});
  loop.start();
  wall.advance(50);
  timers.speed(0);
  assert.deepEqual(events,['test','stop']);
  timers.advance(100);
  blocked=true;
  timers.speed(1);
  wall.advance(50);
  blocked=false;
  assert.deepEqual(events,['test','stop']);
  wall.advance(50);
  loop.close();
  timers.close();
  assert.deepEqual(events,['test','stop','test','stop']);
  assert.equal(wall.pending,0);
});

test('invalid mappings, failed updates and exit never dispatch pending cues',async()=>{
  for (const bad of [{maxVoices:0},{maxVoices:17},{cues:[...cues,...cues]},{cues:[{name:'a',asset:'../x'}]}])
    await assert.rejects(captureApp(app({...bad,update(){}})),RangeError);
  for (const fault of [true,false]) {
    const {audio,events}=host();
    const task=captureApp(app({update(dt,n,actions,ctx) {
      ctx.simulation.audio.cue('hit');
      if (fault) throw Error('update failed');
      ctx.exit();
    }}),{services:{audio},steps:[tick]});
    if (fault) await assert.rejects(task,/update failed/);
    else assertCleanCapture(await task);
    assert.deepEqual(events,[]);
  }
});

test('delay is relative to the tick, with per-hit overrides and a separate late budget',async()=>{
  const requests=[];
  const {audio}=host({scheduled:true,latencyMs:5,start(_,id,end,options){requests.push(options);}});
  let sound;
  const report=await captureApp(app({cues:[{name:'hit',asset:'test',delayMs:57,maxLateMs:10}],
    update(dt,n,actions,ctx) {
      sound=ctx.simulation.audio;
      assert.equal(sound.cue('hit',{delayMs:Infinity}),false);
      sound.cue('hit',n===3 ? {delayMs:7.5} : undefined);
      if (n===2) sound.cue('hit',{delayMs:48});
    }}),{services:{audio},steps:[{advance:150}]});
  // The oldest hit is already 43 ms late. The middle one has 7 ms left.
  assert.deepEqual(requests,[
    {channel:'effects',level:1,delayMs:7,maxLateMs:5},
    {channel:'effects',level:1,delayMs:0,maxLateMs:3},
    {channel:'effects',level:1,delayMs:7.5,maxLateMs:5},
  ]);
  assert.deepEqual(sound.stats(),{started:3,dropped:4,maxLagMs:7});
  assertCleanCapture(report);
});
