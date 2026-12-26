import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTimeline } from '@lowtolerance/taf/ui/timeline';
import { rgb } from '@lowtolerance/taf/term/screen';

const move = {target:'label', property:'x', from:0, to:100, durationMs:100};
const wipe = {target:'panel', transition:'wipe', durationMs:240};
const values = (player, at) => player.sample(at).map(sample => sample.value);

test('a wipe and delayed motion share one playhead at high and low cadence', async () => {
  const spec = {id:'arrival', tracks:[
    wipe, {...move, from:-4, to:0, atMs:120, durationMs:160, easing:'easeOut'},
  ], markers:[{name:'revealed',atMs:280}]};
  for (const late of [false,true]) {
    const cues = [];
    const player = createTimeline(spec,{now:()=>10, onMarker:name=>cues.push(name)});
    assert.equal(player.durationMs,280);
    assert.deepEqual(player.sample(),[
      {target:'panel',property:'wipe',value:0}, {target:'label',property:'x',value:-4},
    ]);
    if (!late) {
      assert.deepEqual(values(player,130),[0.5,-4]);
      assert.deepEqual(values(player,210),[200/240,-1]);
      assert.deepEqual(values(player,250),[1,0]);
      assert.equal(player.nextUpdateIn(),40);
    }
    assert.deepEqual(values(player,late ? 360 : 290),[1,0]);
    assert.equal(await player.finished,'finished');
    assert.equal(player.nextUpdateIn(),undefined);
    assert.deepEqual(values(player,999),[1,0]);
    assert.deepEqual(cues,['revealed']);
  }
});

test('keyframes, RGB colors, palette steps and sprite indices use distinct interpolation', () => {
  const keys = [{atMs:0,value:0},{atMs:40,value:16},{atMs:100,value:4}];
  const player = createTimeline({id:'sprite',tracks:[
    {target:'label', property:'y', durationMs:100, keyframes:keys, easing:'easeIn'},
    {...move, property:'fg', from:rgb(0,120,240), to:rgb(240,0,40)},
    {...move, property:'bg', from:1, to:14},
    {...move, property:'frame', from:3, to:0},
    {...wipe, transition:'cut', atMs:50, durationMs:0},
  ]},{now:()=>0});
  keys[1].value = 200;
  assert.deepEqual(values(player,20),[4,rgb(48,96,200),1,3,0]);
  assert.deepEqual(values(player,50),[16,rgb(120,60,140),1,1,1]);
  assert.deepEqual(values(player,70),[13,rgb(168,36,100),1,1,1]);
  assert.deepEqual(values(player,100),[4,rgb(240,0,40),14,0,1]);
});

test('a channel holds its value between sequential tracks and accepts instant changes', () => {
  const p = createTimeline({id:'path',tracks:[
    {...move, atMs:150, from:100, to:0}, move, {...move,atMs:250,durationMs:0,to:22},
  ]},{now:()=>0});
  assert.deepEqual([50,120,200,250].map(t=>values(p,t)[0]),[50,100,50,22]);
  const instant = createTimeline({id:'cut',tracks:[{...move,durationMs:0}]});
  assert.equal(instant.status,'finished');
  assert.deepEqual(values(instant),[100]);
});

test('pausing, seeking, rate changes and reverse preserve position, with no timer or cue replay', async () => {
  let now = 0, changes = 0;
  const cues = [];
  const p = createTimeline({id:'path', tracks:[move], markers:[
    {name:'crossed',atMs:20}, {name:'skipped',atMs:50},
  ]},{now:()=>now,onChange:()=>changes++,onMarker:name=>cues.push(name)});
  assert.equal(p.nextUpdateIn(5),100);
  now = 12;
  assert.equal(p.nextUpdateIn(20),38);
  now = 20;
  assert.deepEqual(values(p),[20]);
  assert.equal(changes,0);
  p.pause();
  now = 500;
  assert.equal(p.nextUpdateIn(),undefined);
  assert.deepEqual(values(p),[20]);
  p.seek(70);
  p.resume();
  now += 10;
  p.reverse();
  assert.equal(p.positionMs,80);
  p.setRate(2);
  now += 10;
  assert.deepEqual(values(p),[60]);
  assert.equal(p.nextUpdateIn(),30);
  now += 30;
  assert.deepEqual(values(p),[0]);
  assert.equal(await p.finished,'finished');
  p.cancel();
  p.resume();
  assert.equal(changes,5);
  assert.deepEqual(cues,['crossed']);
});

test('repeat boundaries deliver ordered markers once and large jumps skip excess work', () => {
  const markers = [{atMs:100,name:'end'},{atMs:50,name:'one'},{atMs:50,name:'two'}];
  const cues = [];
  const options = {now:()=>0,onMarker:name=>cues.push(name)};
  const p = createTimeline({id:'cycle',tracks:[move],repeat:1,markers},options);
  assert.deepEqual(values(p,100),[0]);
  assert.deepEqual(values(p,100),[0]);
  assert.deepEqual(values(p,200),[100]);
  assert.deepEqual(cues,['one','two','end','one','two','end']);
  cues.length = 0;
  const loop = createTimeline({id:'loop',tracks:[move],loop:true,markers},options);
  assert.deepEqual(values(loop,1e9+25),[25]);
  assert.equal(cues.length,16);
  assert.equal(loop.skippedMarkers,3e7-16);
  assert.deepEqual(values(loop,1e9+50),[50]);
  assert.deepEqual(cues.slice(16),['one','two']);
  loop.finish();
  assert.deepEqual(values(loop),[100]);
  assert.equal(cues.length,18);
});

test('cancellation settles once, detaches presentation and suppresses future cues', async () => {
  let changes = 0;
  const p = createTimeline({id:'path', tracks:[move],markers:[{atMs:20,name:'cue'}]},
    {now:()=>0,onChange:()=>changes++,onMarker:()=>assert.fail()});
  p.cancel();
  p.cancel();
  p.finish();
  assert.equal(changes,1);
  assert.equal(await p.finished,'cancelled');
  assert.deepEqual(p.sample(200),[]);
  assert.equal(p.nextUpdateIn(),undefined);
});

test('reject invalid or conflicting tracks, unbounded lists and invalid commands', () => {
  const spec = {id:'path',tracks:[move]};
  for (const tracks of [
    [], Array(65).fill(move), [move, {...move,atMs:99}], [wipe, {...wipe,transition:'slide'}],
    [{...move,property:'frame',from:-1}], [{...move,property:'fg',to:256}],
    [{...move,easing:'toString'}], [{...move,target:''}], [{...move,durationMs:NaN}],
    [{...move,transition:'cut'}], [{...wipe,atMs:-1}], [{...move,from:undefined}],
    [{...move,from:undefined,to:undefined,keyframes:[{atMs:0,value:0},{atMs:99,value:4}]}],
  ]) assert.throws(()=>createTimeline({...spec,tracks}));
  for (const patch of [{markers:[{name:'late',atMs:101}]},{markers:Array(257).fill({name:'cue',atMs:1})},
    {loop:true,repeat:1},{loop:true,tracks:[{...move,durationMs:0}]},{repeat:Infinity}])
    assert.throws(()=>createTimeline({...spec,...patch}),RangeError);
  const p = createTimeline(spec,{now:()=>0});
  for (const fn of [()=>p.nextUpdateIn(0),()=>p.seek(101),()=>p.setRate(-1),()=>p.sample(NaN)])
    assert.throws(fn,RangeError);
});

test('seeking backwards and crossing the same marker again never redelivers it', () => {
  const cues = [];
  let now = 0;
  const p = createTimeline({id:'path', tracks:[move], markers:[
    {name:'a',atMs:30}, {name:'b',atMs:80},
  ]},{now:()=>now,onMarker:name=>cues.push(name)});
  now = 60;
  p.sample();
  p.seek(10);
  now += 30;
  assert.deepEqual(values(p),[40]);
  assert.deepEqual(cues,['a']);
  now += 40;
  p.sample();
  assert.deepEqual(cues,['a','b']);
});

test('reverse looping wraps over the origin with no cue replay or catch-up work', () => {
  let now = 0;
  const loop = createTimeline({id:'back', tracks:[move], loop:true, markers:[{name:'half',atMs:50}]},
    {now:()=>now, onMarker:()=>assert.fail()});
  now = 25;
  loop.reverse();
  now += 50;
  assert.deepEqual(values(loop),[75]);
  assert.equal(loop.nextUpdateIn(),50);
  now += 1e12;
  assert.deepEqual(values(loop),[75]);
  assert.equal(loop.status,'playing');
  loop.finish();
  assert.deepEqual(values(loop),[0]);
  assert.equal(loop.status,'finished');
});
