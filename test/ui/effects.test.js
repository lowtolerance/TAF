import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement as h,createView,createTimeline,Timeline} from '@lowtolerance/taf';
import {createReveal,createPulse} from '@lowtolerance/taf/ui/effects';
import {Screen} from '@lowtolerance/taf/term/screen';

const group={id:'arrive',targets:['title','body']};
const pulse={...group,base:7,accent:11};

test('reveal chooses a wipe at classic cadence, and skips unpresentable intermediate frames',()=>{
  assert.equal(createReveal(group).tracks[0].transition,'slide');
  assert.equal(createReveal(group,{fps:5}).tracks[0].transition,'wipe');
  assert.equal(createReveal({...group,transition:'slideDown'},{fps:5}).tracks[0].transition,'wipeDown');
  for (const profile of [{mode:'off'},{mode:'reduced'},{fps:2}]) {
    const spec = createReveal(group,profile);
    assert.equal(spec.tracks[0].transition,'cut');
    const player = createTimeline(spec);
    assert.equal(player.status,'finished');
    assert.equal(player.nextUpdateIn(),undefined);
    assert.equal(player.sample()[1].value,1);
    assert.equal(createTimeline(createPulse(pulse,profile)).sample()[0].value,7);
  }
});

test('one immutable accent works with declarative and imperative playback',()=>{
  const spec = createPulse(pulse);
  assert.ok(Object.isFrozen(spec.tracks[0].keyframes[0]));
  for (const jsx of [true,false]) {
    let now = 0;
    const v = createView({now:()=>now}), screen = new Screen(8,2);
    const tree = group.targets.map((id,y)=>h('text',{id,y,h:1},id));
    if (!jsx) v.motion.play(spec);
    for (const [time,color] of [[0,7],[200,11],[400,7]]) {
      now = time;
      v.draw(screen,jsx?h(Timeline,{spec},tree):tree);
      assert.deepEqual([screen.fg[0],screen.fg[8]],[color,color]);
    }
    assert.equal(v.nextUpdateIn(),undefined);
  }
});

test('effect construction rejects malformed targets, styles, profiles and timings',()=>{
  for (const targets of [[],['a','a'],[''],Array(65).fill('title'),Array(1)])
    assert.throws(()=>createReveal({...group,targets}),/targets/);
  assert.throws(()=>createReveal({...group,transition:'spin'}),/transition/);
  assert.throws(()=>createReveal(group,{fps:0}),/profile/);
  assert.throws(()=>createPulse({...pulse,durationMs:-1}),/timing/);
  assert.throws(()=>createPulse({...pulse,accent:999}),/style/);
});
