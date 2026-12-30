// In-process qualification. TerminalSession, the input decoders, JSX, focus,
// optional mixer and motion scheduler are real. MemoryTransport replaces the network.
import assert from 'node:assert/strict';
import {createHistogram, monitorEventLoopDelay} from 'node:perf_hooks';
import {setImmediate as turn} from 'node:timers/promises';
import {parseArgs} from 'node:util';
import {AudioCue, AudioProvider, Timeline, createElement as h, runView,
  useContainerSize, useEffect, useState} from '@lowtolerance/taf';
import {createNavigation} from '@lowtolerance/taf/ui/routes';
import {createAudio} from '@lowtolerance/taf/audio';
import {runApp} from '@lowtolerance/taf/runtime';
import {Disconnected, TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {Screen} from '@lowtolerance/taf/term/screen';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
// The offline fixture does not install the audio package's optional host
// adapter. Load only the same bank and mixer used by the public entry.
import {defineBank} from '../packages/audio/src/bank.js';
import {Mixer} from '../packages/audio/src/mixer.js';

const {quick,soak=false,seconds,rounds:count,w10=false,silent=false,still=false} = parseArgs({options:{
  soak:{type:'boolean'},quick:{type:'boolean'}, w10:{type:'boolean'}, still:{type:'boolean'}, silent:{type:'boolean'},
  seconds:{type:'string',default:'120'}, rounds:{type:'string'},
}}).values;
const limit = count===undefined ? undefined : Number(count);
if (limit!==undefined) assert.ok(Number.isInteger(limit) && limit>=5 && limit<=10000 && !quick,
  'Use --rounds=5 through 10000 without --quick');
const combined = w10 && await import('./bench-w10.mjs');
const duration = quick ? 0 : Number(seconds);
if (soak) assert.ok(w10 && !quick && !silent && !still && limit===undefined &&
  globalThis.gc && Number.isInteger(duration) && duration>=1 && duration<=43200,
  'Soak requires --expose-gc, --w10 and 1 to 43200 seconds without controls');
else assert.ok(Number.isInteger(duration) && duration >= 0 && duration <= 3600,'Use --seconds=0 through 3600');
const sizes = [[40,14],[80,25],[132,43],[160,50],[240,80]];
const breakpoints = {wide:{minCols:120,minRows:30}};
const spec = {id:'pulse',loop:true,tracks:[{target:'badge',property:'fg',durationMs:900,from:2,to:14}]};
const grip = new Screen(6,1);
grip.put(0,0,'[====]');
const fixtureSample = {sample:Uint8Array.of(160,160,96,96),raw:{bits:8,rate:2000}};
const bank = defineBank({test:{...fixtureSample,loop:true,fadeOut:.006},click:fixtureSample});
const left = new Float32Array(512), right = new Float32Array(512);
const frames = createHistogram(), edits = createHistogram(), flush = createHistogram(), blocked = createHistogram();
const lag = monitorEventLoopDelay({resolution:10});
const record = (hist,ms) => hist.record(Math.max(1,Math.round(1e6*ms)));
const ms = ns => Math.round(ns/1000)/1000;
const stats = hist => ({n:hist.count,p50:ms(hist.percentile(50)),p95:ms(hist.percentile(95)),
  p99:ms(hist.percentile(99)),max:ms(hist.max)});
let clicks = 0, drags = 0, cancelledDrags = 0, keys = 0, resizes = 0, modals = 0, pcmBlocks = 0;
const mib = bytes => Math.round(bytes/1048576);

const routes={visits:0,denied:0};
let world, parity, interrupted=0, cuesStarted=0, cuesDropped=0, grantedDrops=0, hits=0;
function caller(i) {
  const scene = w10 && combined.scene(i,world);
  const cells = i%4===3, plain = i%8===0, slow = i%8===2, reduced = i%8===7;
  const caps = makeCaps(cells ? 'web' : i%4===1 ? 'modern' : 'ansi');
  let size = i%sizes.length;
  const [cols,rows] = sizes[size];
  const wire = new MemoryTransport({cols,rows,caps,cells,capacity:slow ? 1 : 32});
  let description;
  const session = new TerminalSession(wire,{plain,diagnostics:true,mouse:cells,onSemantics:items=>{ description=items; }});
  // One independent looping test signal per full-motion cell caller. Advance
  // a block at each sample so CI never needs a sound device or wall-clock PCM.
  const mixer = cells && !reduced && !silent ? new Mixer(bank.assets) : undefined;
  const effects = mixer && w10 && new Mixer(bank.assets);
  // Check authorization at every visit. Alternate destinations so the
  // bounded history wraps many times while this same caller is connected.
  const navigation = soak && createNavigation({signal:session.signal,limit:8,
    authorize:to=>to.params.id.startsWith(i+'-'),
    dispatch:to=>{
      assert.ok(to.params.id.startsWith(i+'-'));
      routes.visits++;
    }});
  if (soak) navigation.register({name:'draft',path:'/draft/:id'});
  async function visit(round) {
    const path=navigation.href('draft',{id:i+'-'+round});
    assert.equal(await navigation.open(path),true);
    assert.equal(await navigation.open('/draft/'+((i+1)%200)+'-'+round),false);
    assert.equal(navigation.current.path,path);
    routes.denied++;
  }
  let starts = 0, stops = 0;
  const audio = mixer && createAudio({granted:true,consent:true,effects:true,assets:bank.ids,adapter:{
    start(token,id,ended) {
      if (id==='click') {
        // Finish the one-shot offline. Keep its handle active until the cue
        // binding observes the start, then release before the next event.
        effects.start(token,id);
        effects.render(left,right);
        assert.ok(left.some(v=>Math.abs(v)>.001));
        assert.equal(effects.voices.size,0);
        hits++;
        queueMicrotask(ended);
      } else { starts++; mixer.start(token,id); }
    },
    stop(token) { stops++; mixer.stop(token); },
  }});
  const pulse = w10 ? combined.pulse(audio) : {spec};
  let ctx, player, previousGate, geometry, background, post, dialog, revision, samples=0, subscribes=0, unsubscribes=0;
  const initialText = 'Caller '+i+'/';
  // Validate every intermediate edit even when a burst changes direction.
  const pending = [];
  let erasing=false;
  let expected = initialText, value = expected, ingress = 0, gestures = '';
  function Workspace() {
    geometry = useContainerSize();
    const [epoch,setEpoch] = useState(0);
    background = epoch;
    useEffect(()=>{
      subscribes++;
      post = setEpoch;
      return ()=>{ unsubscribes++; post = undefined; };
    },[]);
    return h('column',{grow:1},
      h(AudioCue,{asset:'test'}),
      h('surface',{id:'handle',frame:grip,h:1,w:6,onPointer:e=>{
        assert.equal(e.col,1);
        gestures += 'C';
      },onDrag:e=>{
        assert.equal(e.startCol,1);
        assert.equal(e.col,3);
        gestures += e.action==='move' ? 'M' : 'E';
      }}),
      h(Timeline,pulse,h('text',{id:'badge',h:2,wrap:'word',encoding:caps.encoding},
        'Mailbox '+i+' / update '+epoch+' / café / 測試 / responder')),
      scene && scene.draw(),
      h('editor',{id:'draft',autoFocus:true,accessibleLabel:'Editor '+i,grow:1,defaultValue:initialText,
        onChange:e=>{
          record(edits,performance.now()-ingress);
          assert.equal(e.value,soak ? pending.shift() : expected.slice(0,value.length+1));
          value = e.value;
        }}));
  }
  function app(ui) {
    return runView(ui,current=>{
      ctx = current;
      return [
        h(AudioProvider,{value:ui.services.audio},
          h('container',{breakpoints},
            h('stack',{grow:1,direction:'column',responsive:{wide:{direction:'row'}}},
              scene ? scene.panel() : h('text',{w:12,h:3},'Mailbox'),
              h('container',{grow:1,breakpoints:{room:{minCols:125}}},h(Workspace))))),
        dialog && h('box',{id:'dialog',title:'Review',w:26,h:6,center:true,modal:true},
          h('button',{id:'resume',onActivate:()=>{ dialog=false; }},'Resume')),
      ];
    },{coalesceFrames:true,pointer:cells,motion:{fps:4,mode:still?'off':reduced?'reduced':'full'},
      onFrame({durationMs}) { record(frames,durationMs); sample(); }});
  }
  const done = runApp(session,app,{audio});
  let failure;
  done.catch(error=>{ failure=error; });
  function sample() {
    const {inputSamples,lastInputToFlushMs} = session.diagnostics;
    if (samples!==inputSamples) {
      samples=inputSamples;
      record(slow ? blocked : flush,lastInputToFlushMs);
    }
  }
  function drain() {
    for (const frame of wire.take()) {
      if (cells) revision=frame.pointerRevision;
      if (plain) assert.ok(!frame.includes(27),'ANSI on plain link');
    }
    sample();
  }
  function ready() {
    if (failure) throw failure;
    return session.reading && !session.queue.length;
  }
  function check(epoch) {
    const [w,h] = sizes[size], wide = w>=120 && h>=30;
    assert.equal(geometry.cols,w-(wide?12:0));
    assert.equal(geometry.rows,h-(wide?0:3));
    assert.equal(geometry.active.includes('room'),geometry.cols>=125);
    assert.equal(background,epoch);
    assert.equal(subscribes,1);
    assert.equal(unsubscribes,0);
    assert.equal(value,expected);
    assert.equal(pending.length,0);
    assert.equal(ctx.focused,dialog?'resume':'draft');
    const focused = description.filter(item=>item.focused);
    assert.equal(focused.length,1);
    assert.equal(focused[0].label,dialog?'Resume':'Editor '+i);
    assert.equal('value' in focused[0],false);
    if (dialog) assert.ok(description.every(item=>item.role!=='editor'));
    if (scene && !dialog) scene.check(description);
    player ??= ctx.motion.get('pulse');
    assert.ok(player);
    assert.equal(player,ctx.motion.get('pulse'));
    assert.equal(player.status,plain||reduced||still?'finished':'playing');
    if (mixer) {
      assert.equal(starts,1);
      assert.equal(stops,0);
      assert.equal(mixer.voices.size,1);
      mixer.render(left,right);
      assert.ok(left.some(v=>Math.abs(v)>.001));
      pcmBlocks++;
    }
  }
  function type(ch) {
    if (soak) {
      if (expected.length===initialText.length) erasing=false;
      if (expected.length===initialText.length+64) erasing=true;
      expected=erasing ? expected.slice(0,-1) : expected+ch;
      pending.push(expected);
      if (erasing) {
        keys++;
        wire.send(cells ? {name:'backspace'} : caps.encode('\x7f'));
        return;
      }
    } else expected+=ch;
    keys++;
    wire.send(cells ? {name:'char',ch} : caps.encode(ch));
  }
  function report(action, offset) {
    const wide = wire.cols>=120;
    wire.send({kind:'pointer',action,revision,button:0,deltaRows:0,
      col:(wide?12:0)+offset,row:wide?0:3,shift:false,alt:false,ctrl:false});
  }
  function begin(round) {
    if (scene) {
      scene.change();
      ctx.invalidate();
    }
    // Hold a delivered frame across resize for the one-slot links.
    if (slow) post(round-0.5);
    if (cells) {
      assert.ok(revision);
      report('press',1);
      report('move',3);
    } else if ((round+Math.floor(i/4))%4===0) {
      dialog = true;
      ctx.invalidate();
      modals++;
    }
  }
  function resize(round) {
    if (scene) {
      previousGate=ctx.motion.get('gate');
      scene.change();
    }
    if (cells) assert.equal(gestures,'M');
    if (dialog) check(round-(slow?0.5:1));
    ingress = performance.now();
    if (!cells && !dialog) type(String.fromCharCode(65+(i+round)%26));
    size=(size+1)%sizes.length;
    wire.resize(...sizes[size]);
    resizes++;
    post(round);
    if (cells) {
      // An obsolete release cannot finish the drag on a newly sized target.
      report('release',3);
      cancelledDrags++;
    } else if (!dialog) type(String.fromCharCode(97+(i+round)%26));
  }
  function finish(round) {
    if (scene) {
      assert.notEqual(previousGate,ctx.motion.get('gate'));
      if (previousGate.status==='cancelled') interrupted++;
    }
    check(round);
    if (cells) {
      assert.equal(gestures,'M');
      report('press',1);
      report('release',1);
      report('press',1);
      report('release',3);
    }
    if (dialog) wire.send(caps.encode('\r'));
    ingress = performance.now();
    for (const ch of ((i+round)%1296).toString(36).padStart(2,'0')) type(ch);
  }
  function verify(round) {
    assert.ok(!dialog);
    if (!plain && !reduced && !still) assert.ok(player.positionMs>0);
    if (cells) {
      assert.equal(gestures,'MCE');
      gestures='';
      clicks++;
      drags++;
    }
    check(round);
  }
  async function close() {
    if (scene) {
      const tracks = ctx.motion.inspect();
      assert.equal(tracks.length,4);
      const counts = tracks.find(item=>item.audio).audio;
      cuesStarted += counts.started;
      cuesDropped += counts.dropped;
      if (mixer) grantedDrops+=counts.dropped;
      if (plain || reduced || still) assert.equal(counts.started+counts.dropped,0);
      if (!mixer) assert.equal(counts.started,0);
    }
    if (i%8<4) {
      wire.close();
      await assert.rejects(done,Disconnected);
    } else {
      ctx.exit();
      await done;
      session.close();
    }
    if (soak) assert.equal(navigation.current,null);
    assert.equal(subscribes,1);
    assert.equal(unsubscribes,1);
    assert.equal(post,undefined);
    assert.equal(ctx.motion.get('pulse'),undefined);
    if (mixer) {
      assert.equal(stops,1);
      mixer.render(left,right);
      assert.equal(mixer.voices.size,0);
      audio.dispose();
    }
    assert.deepEqual(wire.eventNames(),[]);
    assert.equal(session.queue.length,0);
    assert.equal(session.reading,false);
    assert.equal(session.diagnostics.overflows,0);
    if (slow) assert.ok(session.diagnostics.deferredFlushes>0);
  }
  return {session,done,slow,ready,drain,check,begin,resize,finish,verify,close,visit};
}

const callers = [], rss = () => mib(process.memoryUsage().rss);
const initial = rss(), started = performance.now(), cpu = process.cpuUsage();
let peak = initial, rounds = 0;
async function settle(batch,hold=false) {
  for (let n=0;n<512;n++) {
    await turn();
    if (batch.every(c=>c.ready())) {
      // A one-slot write can immediately enqueue its deferred successor.
      for (const c of callers) {
        if (hold && c.slow && batch.includes(c)) continue;
        c.drain();
        if (c.slow) c.drain();
      }
      return;
    }
  }
  assert.fail('Stalled input');
}
lag.enable();
try {
  if (w10) {
    world=combined.fixture();
    parity=combined.parity(world);
  }
  for (let i=0;i<200;i++) callers.push(caller(i));
  await settle(callers);
  for (const c of callers) c.check(0);
  const memory = [];
  function sampleHeap() {
    if (!globalThis.gc) return;
    globalThis.gc();
    memory.push({rounds,heapMiB:mib(process.memoryUsage().heapUsed)});
    if (soak) console.error(JSON.stringify({at:new Date().toISOString(),...memory.at(-1),
      rssMiB:rss(),edits:edits.count,keys,resizes,routes,rollbacks:world.stats().rollbacks,
      p95Ms:flush.count ? stats(flush).p95 : null,
      overflows:callers.reduce((n,c)=>n+c.session.diagnostics.overflows,0)}));
  }
  sampleHeap();
  const active = performance.now();
  do {
    rounds++;
    world?.step(rounds);
    // Twenty live editors at a time, with the other callers still animating.
    for (let i=0;i<200;i+=20) {
      const batch = callers.slice(i,i+20);
      if (soak) await Promise.all(batch.map(c=>c.visit(rounds)));
      for (const c of batch) c.begin(rounds);
      await settle(batch,true);
      for (const c of batch) c.resize(rounds);
      await settle(batch);
      for (const c of batch) c.finish(rounds);
      await settle(batch);
      for (const c of batch) c.verify(rounds);
    }
    peak=Math.max(peak,rss());
    if (rounds%25===0) sampleHeap();
  } while (limit===undefined ? rounds<5 || performance.now()-active < duration*1000 : rounds<limit);
  const elapsed = performance.now()-active;
  if (rounds%25) sampleHeap();
  if (soak) assert.ok(elapsed>=duration*1000);
  await Promise.all(callers.map(c=>c.close()));
  lag.disable();
  assert.equal(edits.count,keys);
  if (w10) {
    assert.equal(world.stats().rollbacks,Math.floor((rounds+2)/5));
    assert.equal(world.stats().rejected,world.stats().rollbacks);
    assert.equal(cuesStarted,hits);
    if (!still) {
      assert.ok(interrupted>0 && cuesDropped>0);
      if (!silent) assert.ok(hits>0 && grantedDrops>0);
    }
  }
  const usage=process.cpuUsage(cpu);
  const metrics=callers.map(c=>c.session.diagnostics);
  const total = key=>metrics.reduce((n,s)=>n+s[key],0);
  console.log(JSON.stringify({node:process.version,platform:process.platform,sizes,sessions:callers.length,
    profiles:{cp437:100,utf8:50,cell:50,plain:25,reduced:still?0:25,slow:25,audio:silent?0:25},
    ...(w10 && {w10:{still,silent,parity,interrupted,cuesStarted,cuesDropped,grantedDrops,...world.stats()}}),
    ...(soak && {soakSeconds:duration,routes}),rounds,elapsedMs:Math.round(performance.now()-started),activeMs:Math.round(elapsed),
    cpuMs:Math.round((usage.user+usage.system)/1000),rssMiB:{initial,peakSample:peak,end:rss()},
    retainedHeap:memory,keys,resizes,modals,clicks,drags,cancelledDrags,pcmBlocks,
    queueHighWater:Math.max(...metrics.map(s=>s.queueHighWater)),overflows:total('overflows'),
    deferredFlushes:total('deferredFlushes'),frameMs:stats(frames),burstToEditMs:stats(edits),
    inputToFlushMs:stats(flush),slowInputToFlushMs:stats(blocked),eventLoopP99Ms:ms(lag.percentile(99))},null,2));
} finally {
  lag.disable();
  for (const c of callers) c.session.close();
  await Promise.allSettled(callers.map(c=>c.done));
  world?.dispose();
}
