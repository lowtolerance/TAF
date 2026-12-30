import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Screen } from '@lowtolerance/taf/term/screen';
import { composeTransition } from '@lowtolerance/taf/ui/transition';
import { particleFrames } from '@lowtolerance/taf/ui/particles';
import {
  Animate, composeTimeline, createElement as h, createTimeline, createView, ease, frameTrack,
} from '@lowtolerance/taf';

const move = {target:'a',property:'x',durationMs:100,from:0,to:100};

test('nested labels, relative offsets and stagger share the root playhead across passes', () => {
  const formation = Object.freeze({
    labels:{move:20}, staggerMs:10, markers:[{name:'depart',label:'move'}],
    children:[{...move,label:'move',atMs:-10},{...move,label:'move',target:'b'}],
  });
  const arrival = {id:'arrival',tracks:[{...move,property:'y'}],markers:[{name:'dock',atMs:100}]};
  const spec = composeTimeline({id:'fleet',repeat:1,labels:{start:200},children:[
    formation, {...formation,label:'start'}, {...arrival,label:'start',atMs:30},
  ]});
  assert.deepEqual(spec.tracks.map(t=>t.atMs),[10,30,210,230,230]);
  assert.deepEqual(spec.markers.map(m=>m.atMs),[20,220,330]);
  const calls = [], stamps = [];
  const p = createTimeline(spec,{now:()=>0,onMarker:(...args)=>calls.push(args),onCue:c=>stamps.push(c)});
  assert.equal(p.durationMs,330);
  assert.equal(p.totalMs,660);
  assert.deepEqual(p.sample(55).map(t=>t.value),[45,25,0]);
  assert.deepEqual(p.sample(280).map(t=>t.value),[70,50,50]);
  assert.deepEqual(p.sample(360).map(t=>t.value),[20,0,0]);
  p.sample(700);
  assert.deepEqual(calls,[['depart'],['depart'],['dock'],['depart'],['depart'],['dock']]);
  assert.deepEqual(stamps.map(({atMs,positionMs})=>[atMs,positionMs]),
    [[20,55],[220,280],[330,360],[350,360],[550,700],[660,700]]);
  assert.equal(p.positionMs,660);
});

test('a late final cue preserves its age, and a seek in a cue interrupts the pending batch', () => {
  const stamps = [];
  const spec = {id:'ending',tracks:[move],markers:[{name:'end',atMs:100}]};
  const player = createTimeline(spec,{now:()=>0,onCue:c=>stamps.push(c)});
  player.sample(2000);
  assert.equal(player.positionMs,100);
  assert.deepEqual(stamps,[{name:'end',atMs:100,positionMs:2000}]);
  const loop = createTimeline({...spec,loop:true},{now:()=>0,onCue:c=>{
    stamps.push(c);
    loop.seek(0);
  }});
  loop.sample(340);
  assert.equal(stamps.length,2);
  assert.equal(loop.positionMs,0);
});

test('cyclic groups, overflow, unbounded expansion and conflicting tracks fail at composition', () => {
  const base = {id:'bad',children:[move]};
  const cycle = {children:[]};
  cycle.children.push(cycle);
  let deep = {children:[move]};
  for (let i=0; i<7; i++) deep = {children:[deep]};
  assert.doesNotThrow(()=>composeTimeline({...deep,id:'limit'}));
  const many = {children:Array.from({length:33},(_,i)=>({...move,target:String(i)}))};
  for (const patch of [
    {children:[cycle]}, {children:[deep]}, {children:[many,many]}, {children:[{...base,loop:true}]},
    {children:[{...move,label:'constructor'}]}, {labels:{a:-1}}, {staggerMs:-5},
    {labels:{late:0x7fffffff},children:[{...move,label:'late'}]}, {children:[move,base]},
    {children:[{...move,atMs:-1}]}, {markers:[{name:'late',atMs:101}]},
    {markers:Array(257).fill({name:'x',atMs:1})}, {tracks:[move]},
  ]) assert.throws(()=>composeTimeline({...base,...patch}),RangeError);
});

test('outgoing keyframe curves override track easing and hold discrete values until the boundary', () => {
  for (const name of ['linear','easeIn','easeOut','easeInOut','easeInCubic','easeOutCubic',
    'easeInOutCubic','easeInOutSine','hold']) {
    assert.equal(ease(name,0),0);
    assert.equal(ease(name,1),1);
    assert.ok(ease(name,0.3) <= ease(name,0.6));
  }
  assert.throws(()=>ease('toString',0.5),RangeError);
  assert.throws(()=>ease('linear',NaN),RangeError);
  assert.throws(()=>ease('hold',2),RangeError);
  const keys = [{atMs:0,value:10,easing:'hold'},{atMs:20,value:0,easing:'easeInCubic'},
    {atMs:60,value:80},{atMs:100,value:0}];
  const spec = {id:'keys',tracks:[{target:'a',property:'y',durationMs:100,keyframes:keys,easing:'easeOut'}]};
  const p = createTimeline(spec,{now:()=>0});
  keys[1].easing = 'invalid';
  assert.deepEqual([0,19,20,40,60,80,100].map(t=>p.sample(t)[0].value),[10,10,0,10,80,20,0]);
  assert.throws(()=>createTimeline(spec),/easing/);
});

test('explicit controls, per-channel profiling and absolute cue stamps release on settlement', async () => {
  const controls = [], samples = [], cues = [];
  const spec = {id:'events',loop:true,tracks:[move,{...move,atMs:100}],
    markers:[{name:'go',atMs:50}]};
  const p = createTimeline(spec,{
    now:()=>0, onCue:cue=>cues.push(cue), onControl:cmd=>controls.push(cmd),
    onSampleCost:(i,ms)=>{ assert.ok(ms >= 0); samples.push(i); },
  });
  assert.equal(p.totalMs,Infinity);
  p.sample(70);
  p.pause(); p.pause(); p.seek(10); p.resume(); p.sample(120);
  p.reverse(); p.setRate(2); p.finish(); p.cancel(); p.sample(5000);
  assert.equal(await p.finished,'finished');
  assert.deepEqual(controls,['pause','seek','resume','reverse','setRate','finish']);
  assert.deepEqual(samples,[0,0]);
  assert.deepEqual(cues,[{name:'go',atMs:50,positionMs:70}]);
  const other = createTimeline(spec,{onControl:cmd=>controls.push(cmd)});
  other.cancel(); other.cancel();
  assert.equal(await other.finished,'cancelled');
  assert.deepEqual(controls.slice(6),['cancel']);
  for (const key of ['onCue','onControl','onSampleCost'])
    assert.throws(()=>createTimeline(spec,{[key]:0}),TypeError);
});

test('seeded dissolve switches whole glyph clusters, monotonically, in either API', () => {
  const a = new Screen(16,2), b = new Screen(16,2);
  a.fill(0,0,16,2,'a',{fg:3});
  b.fill(0,0,16,2,'b',{fg:7});
  a.put(0,0,'界',{fg:3});
  b.put(1,0,'語',{fg:7});
  const options = {transition:'dissolve',seed:42};
  const at = f => composeTransition(a,b,f,options);
  assert.deepEqual(at(0),a.snapshot());
  assert.deepEqual(at(1),b.snapshot());
  const half = at(0.5);
  assert.deepEqual(half,at(0.5));
  assert.notDeepEqual(half,composeTransition(a,b,0.5,{...options,seed:43}));
  for (const mode of ['off','reduced'])
    assert.deepEqual(composeTransition(a,b,0.5,{...options,mode}),b.snapshot());
  const prev = at(0.25);
  for (let i=0; i<32; i++) if (prev.fg[i] === 7) assert.equal(half.fg[i],7);
  assert.deepEqual(half.ch.slice(0,3),(half.fg[0] === 3 ? a : b).ch.slice(0,3));
  const track = {target:'scene',durationMs:100,...options};
  const view = createView({now:()=>0}), screen = new Screen(16,2);
  const tree = h(Animate,{id:'change',steps:[track]},
    h('surface',{id:'scene',frame:b,outgoingFrame:a}));
  view.draw(screen,tree);
  view.motion.get('change').seek(50);
  view.draw(screen,tree);
  assert.deepEqual(screen.snapshot(),half);
  view.dispose();
  for (const seed of [NaN,-1,2**32]) {
    assert.throws(()=>composeTransition(a,b,0.5,{...options,seed}),RangeError);
    assert.throws(()=>createTimeline({id:'invalid',tracks:[{...track,seed}]}),RangeError);
  }
});

test('particle frames wrap reproducibly, clip custom plots and feed a discrete frame track', () => {
  const config = {cols:10,rows:4,steps:4,stepMs:80,count:12,seed:9,dx:-1,dy:0};
  const sequence = particleFrames(config);
  assert.deepEqual(sequence,particleFrames(config));
  assert.notDeepEqual(sequence,particleFrames({...config,seed:10}));
  const [start,next] = sequence.frames;
  for (let i=0; i<40; i++) assert.equal(next.ch[i],start.ch[i%10===9 ? i-9 : i+1]);
  const p = createTimeline({id:'rain',tracks:[frameTrack('sprite',sequence)]},{now:()=>0});
  assert.deepEqual([0,79,80,239,240,320].map(t=>p.sample(t)[0].value),[0,0,1,2,3,3]);
  const custom = particleFrames(config,({index,step}) => index > 1 ? null :
    {x:index === 0 ? step : -1,y:0,glyph:'*',fg:10});
  assert.equal(custom.frames[3].ch.join('').trimEnd(),'   *');
  assert.equal(custom.frames[3].fg[3],10);
});

test('particle budgets fail before plotting, and custom plots cannot emit controls', () => {
  const config = {cols:20,rows:4};
  let calls = 0;
  for (const patch of [{count:1025},{count:1024,steps:65},{steps:128},{dx:0.5},
    {seed:-1},{cols:1024,rows:512},{stepMs:100000},{fg:256},{glyph:'界'},{glyph:'\x1b'}])
    assert.throws(()=>particleFrames({...config,...patch},()=>{ calls++; return null; }));
  assert.equal(calls,0);
  for (const point of [{x:0,y:0,glyph:'\n'},{x:0,y:0,fg:999},{x:0.2,y:0},Promise.resolve(null)])
    assert.throws(()=>particleFrames(config,()=>point));
});
