import test from 'node:test';
import assert from 'node:assert/strict';
import {createMusicDirector,createSpatialMixer,spatialCue} from '@lowtolerance/taf/game/spatial';

const origin={x:0,y:0}, east={x:1,y:0}, west={x:-1,y:0};
const listener={position:origin};
const pulse=Float32Array.of(1);
const settings={sampleRate:8000,speedOfSound:1000};
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' != '+b);
const silent=buffer=>assert.ok(buffer.every(v=>v===0));

test('listener-relative stereo and captions work in a top-down room and a 3D world',()=>{
  const event=spatialCue(listener,{label:'Door',position:{x:3,y:-4}});
  assert.equal(event.caption,'Door NE 5m');
  close(event.pan,.6);
  close(event.left**2+event.right**2,event.gain**2);
  assert.ok(event.right>event.left);
  const rotated=spatialCue({...listener,forward:east},{position:{x:0,y:-1}});
  assert.equal(rotated.direction,'W');
  assert.equal(rotated.right,0);
  const view={...listener,up:{x:0,y:1,z:0},forward:{x:0,y:0,z:1}};
  assert.equal(spatialCue(view,{position:east}).pan,1);
  assert.equal(spatialCue(view,{position:{x:0,y:7}}).direction,'UP');
  assert.equal(spatialCue(view,{position:{x:0,y:-7}}).direction,'DOWN');
  const here=spatialCue(view,{position:origin});
  assert.equal(here.direction,'HERE');
  assert.equal(here.left,here.right);
  assert.equal(here.delayMs,0);
});

test('attenuation, occlusion and proximity suppress inaudible captions even on silent hosts',()=>{
  const event={bus:'voice',label:'Radio',position:east};
  const far={...event,position:{x:10,y:0}};
  assert.ok(spatialCue(listener,event).gain>spatialCue(listener,far).gain);
  const muted=spatialCue(listener,{...event,position:{x:12,y:0}},
    {occlusion:()=>assert.fail('outside range')});
  assert.equal(muted.caption,'');
  assert.equal(muted.audible,false);
  const muffled=spatialCue(listener,event,{occlusion:(from,to)=>{
    assert.equal(from.x,0);
    assert.equal(to.x,1);
    assert.throws(()=>{ to.x=2; });
    return .5;
  }});
  assert.equal(muffled.caption,'Radio E 1m (muffled)');
  close(muffled.gain,.5);
  assert.equal(spatialCue(listener,event,{occlusion:()=>1}).caption,'');
  const mixer=createSpatialMixer();
  assert.deepEqual(mixer.play(event),{id:null,cue:spatialCue(listener,event)});
  assert.equal(mixer.active,0);
});

test('propagation waits for the precise sample and playback never borrows caller buffers',()=>{
  const mixer=createSpatialMixer(settings);
  const position={...east},samples=Float32Array.of(1,-1);
  const {cue}=mixer.play({position},samples);
  assert.equal(cue.delayMs,1);
  position.x=-1;
  samples.fill(0);
  silent(mixer.render(7));
  assert.equal(mixer.active,1);
  assert.deepEqual(mixer.renderPCM(4),Int16Array.of(0,0,0,32767,0,-32768,0,0));
  assert.equal(mixer.active,0);
});

test('only radial velocity shifts pitch and fractional sample positions survive block boundaries',()=>{
  const source={position:east,velocity:{x:-500,y:0}};
  assert.equal(spatialCue(listener,source,settings).rate,2);
  assert.equal(spatialCue(listener,{...source,velocity:{x:0,y:500}},settings).rate,1);
  assert.equal(spatialCue(listener,{...source,velocity:{x:4000,y:0}},settings).rate,.5);
  const mixer=createSpatialMixer({...settings,listener:{...listener,velocity:{x:500,y:0}}});
  const {cue}=mixer.play({position:east},Float32Array.of(1,0,.5,-.25));
  assert.equal(cue.rate,1.5);
  silent(mixer.render(8));
  assert.deepEqual(mixer.render(1),Float32Array.of(0,1));
  assert.deepEqual(mixer.render(3),Float32Array.of(0,.25,0,-.25,0,0));
  assert.equal(mixer.active,0);
});

test('movement updates existing emitters and listener orientation without replaying a delayed start',()=>{
  const mixer=createSpatialMixer(settings);
  const {id}=mixer.play({position:east,bus:'voice',loop:true},pulse);
  silent(mixer.render(8));
  assert.deepEqual(mixer.render(1),Float32Array.of(0,1));
  assert.ok(mixer.move(id,west));
  assert.equal(mixer.cues()[0].direction,'W');
  assert.deepEqual(mixer.render(1),Float32Array.of(1,0));
  mixer.listen({...listener,forward:{x:0,y:1}});
  assert.deepEqual(mixer.render(1),Float32Array.of(0,1));
  mixer.listen({position:{x:100,y:100}});
  silent(mixer.render(32));
  assert.deepEqual(mixer.cues(),[]);
  assert.ok(mixer.stop(id));
  assert.equal(mixer.active,0);
  assert.equal(mixer.move(id,origin),false);
});

test('pool steals the oldest lowest-priority voice and preserves captions under pressure',()=>{
  const mixer=createSpatialMixer({maxVoices:3});
  const start=(label,priority)=>mixer.play({label,priority,loop:true},pulse);
  const leader=start('Leader',9),first=start('First',3),second=start('Second',3);
  const drop=start('Low',1);
  assert.equal(drop.id,null);
  assert.equal(drop.cue.caption,'Low');
  assert.equal(mixer.active,3);
  const next=start('Next',4);
  assert.deepEqual(mixer.cues().map(c=>c.label),['Leader','Second','Next']);
  assert.equal(mixer.stop(first.id),false);
  assert.ok(mixer.stop(second.id));
  assert.ok(mixer.stop(leader.id));
  mixer.clear();
  assert.notEqual(next.id,start('Fresh',1).id);
  assert.equal(mixer.stop(next.id),false);
});

test('bus gain, master mute, stereo clipping and voice lowpass act independently',()=>{
  const mixer=createSpatialMixer(settings);
  mixer.play({bus:'ambience',loop:true},pulse);
  mixer.play({bus:'effects',loop:true},pulse);
  assert.deepEqual(mixer.render(1),Float32Array.of(1,1));
  mixer.setBus('ambience',0);
  mixer.setBus('master',.5);
  close(mixer.render(1)[0],Math.SQRT1_2/2);
  mixer.setBus('master',0);
  silent(mixer.render(7));
  assert.equal(mixer.cues().length,2);
  const blocked=createSpatialMixer({...settings,occlusion:()=>.5});
  blocked.play({position:east},Float32Array.of(1,0));
  silent(blocked.render(8));
  const [,first,,second]=blocked.render(2);
  assert.ok(first<.5 && second>0 && second<first);
});

test('environment zones use priority and half-open bounds, gating ambience and flushing old reflections',()=>{
  const mixer=createSpatialMixer({...settings,zones:[
    {id:'hall',min:origin,max:{x:5,y:4},reverb:.7},
    {id:'lift',min:{x:1,y:1,z:0},max:{x:3,y:3,z:2},priority:3},
  ]});
  assert.equal(mixer.zone,'hall');
  mixer.play({bus:'ambience',zone:'lift',label:'Motor',loop:true},pulse);
  assert.deepEqual(mixer.cues(),[]);
  mixer.play({},pulse);
  const hall=mixer.render(300);
  assert.ok(hall[232*2]>0 && hall[296*2+1]>0);
  mixer.listen({position:{x:1,y:2,z:1}});
  assert.equal(mixer.zone,'lift');
  assert.equal(mixer.cues()[0].caption,'Motor');
  close(mixer.render(1)[0],Math.SQRT1_2);
  mixer.listen({position:{x:1,y:2,z:2}});
  assert.equal(mixer.zone,'hall');
  silent(mixer.render(1200));
  mixer.listen({position:{x:5,y:0}});
  assert.equal(mixer.zone,null);
});

test('reverb is local to effect and ambient buses and clears on teardown',()=>{
  const mixer=createSpatialMixer({...settings,reverb:1});
  mixer.play({bus:'voice',position:origin},pulse);
  mixer.play({bus:'music'},pulse);
  mixer.render(1);
  silent(mixer.render(600));
  mixer.play({},pulse);
  mixer.render(1);
  mixer.setBus('effects',0);
  silent(mixer.render(300));
  mixer.clear();
  mixer.setBus('effects',1);
  silent(mixer.render(600));
});

test('samples and feedback are identical across different frame sizes and independent sessions',()=>{
  function make() {
    const mixer=createSpatialMixer({...settings,reverb:.45});
    mixer.play({position:east,velocity:{x:250,y:0},loop:true},Float32Array.of(.25,0,-.25));
    mixer.play({position:west,velocity:{x:40,y:10}},Float32Array.of(.125,-.125));
    return mixer;
  }
  const a=make(),b=make();
  const combined=Int16Array.from([3,5,1,29,512,450].flatMap(n=>[...a.renderPCM(n)]));
  assert.deepEqual(combined,b.renderPCM(1000));
  a.clear();
  assert.equal(b.active,1);
});

test('music policy uses hysteresis and crossfades from the interrupted mix',()=>{
  const layers=[{id:'quiet',threshold:0},{id:'watch',threshold:.35},{id:'chase',threshold:.75}];
  const director=createMusicDirector({layers,fadeTicks:4,hysteresis:.1});
  const weights=i=>director.step(i).levels.map(v=>v.gain);
  assert.deepEqual(weights(.35),[.75,.25,0]);
  assert.deepEqual(weights(.3),[.5,.5,0]);
  assert.deepEqual(weights(.8),[.375,.375,.25]);
  assert.equal(director.step(.7).track,'chase');
  assert.equal(director.step(.64).track,'watch');
  for (let n=0;n<200;n++) close(weights((n*17%43)/42).reduce((s,v)=>s+v,0),1);
  assert.deepEqual(createMusicDirector({layers,fadeTicks:0}).step(1).levels.map(v=>v.gain),[0,0,1]);
});

test('invalid requests fail before disturbing playback or replacing a voice',()=>{
  for (const opts of [{sampleRate:7999},{sampleRate:96001},{maxVoices:0},{maxVoices:33},
    {speedOfSound:0},{reverb:1.1},{zones:[{id:'inverted',min:east,max:west}]}])
    assert.throws(()=>createSpatialMixer(opts));
  assert.throws(()=>spatialCue({...listener,forward:origin},{}));
  assert.throws(()=>spatialCue({...listener,up:east,forward:east},{}));
  assert.throws(()=>createMusicDirector({layers:[{id:'bad',threshold:.1}]}));
  let amount=0;
  const mixer=createSpatialMixer({...settings,maxVoices:1,occlusion:()=>amount});
  const {id}=mixer.play({position:east},pulse);
  for (const source of [{position:{x:NaN,y:1}},{range:0},{gain:-1},{priority:3.2},
    {label:'\x1b[2J'},{bus:'voice'},{bus:'noise'},{zone:'bad'}])
    assert.throws(()=>mixer.play(source,pulse));
  for (const samples of [[0],Float32Array.of(),Float32Array.of(NaN),Float32Array.of(2),new Float32Array(262145)])
    assert.throws(()=>mixer.play({},samples));
  assert.throws(()=>mixer.setBus('unknown',0));
  assert.throws(()=>mixer.setBus('effects',Infinity));
  assert.throws(()=>mixer.move(id,{x:0,y:NaN}));
  for (const frames of [0,.5,65537]) assert.throws(()=>mixer.render(frames));
  amount=2;
  assert.throws(()=>mixer.render(1));
  amount=0;
  assert.deepEqual(mixer.render(9).slice(-2),Float32Array.of(0,1));
  assert.equal(mixer.active,0);
});
