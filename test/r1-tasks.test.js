import test from 'node:test';
import assert from 'node:assert/strict';
import {assertAccessible,assertCleanCapture} from '@lowtolerance/taf/testing';
import {runCapture} from '../src/testing/capture.js';
import office from '../examples/harbor-office/app.js';
import ferry from '../examples/star-ferry/app.js';

const profiles={plain:'ansi',ansi16:'ansi',indexed256:'modern',truecolor:'modern',graphics:'web'};
const inlet='wddwdddddssdssddddwwd', sound='ssdddddwwwdddwddsddsd';
const settings=(tier,cols=40)=>({
  profile:profiles[tier],cols,rows:cols===40?14:8,plain:tier==='plain',reducedMotion:true,seed:42,
});
function setup(tier,ready) {
  return {open(wire) {
    if (tier==='indexed256') wire.caps.color=256;
    if (tier==='graphics') wire.pixels={width:8,height:16};
    ready?.(wire);
  }};
}

for (const tier of Object.keys(profiles)) {
  test('Harbor Office reaches Ports and selects North Pier on both compact grids in '+tier,async()=>{
    for (const cols of [40,20]) {
      const keys=['f2','right','down','enter','escape'];
      const capture=await runCapture(office,settings(tier,cols),({semantics,exited},i)=>{
        assertAccessible({semantics});
        const focus=semantics.find(s=>s.focused)?.label;
        if (i===1) assert.match(focus,/^Ports, .*collapsed/);
        if (i===2) assert.match(focus,/^Ports, .*expanded/);
        if (i===3 || i===4) assert.equal(semantics[0].label,'Harbor Office / North Pier');
        if (i===4) assert.equal(focus,'Filter vessels');
        if (i===keys.length) return assert.equal(exited,true);
        return {key:keys[i]};
      },setup(tier));
      assertCleanCapture(capture);
      assert.equal(capture.exited,true);
    }
  });
}

test('Star Ferry preserves position, cargo, goals and exit across tiers and mid-voyage withdrawal',async()=>{
  let reference;
  for (const tier of Object.keys(profiles)) {
    const states=[], graphics=tier==='graphics';
    let wire,revoked=false;
    const keys=[...inlet,...sound,'q'];
    const capture=await runCapture(ferry,settings(tier),({frame,semantics,exited,wireBase64},i)=>{
      if (graphics && i<3) return {key:'t'};
      const step=i-(graphics?3:0)-Number(revoked);
      const [title,position,goal,controls]=semantics.map(s=>s.label);
      const cargo=title.match(/(Inlet|Sound)\s+(\d\/4)$/);
      assert.ok(cargo);
      const state=[cargo[1],cargo[2],position,goal,controls,exited];
      if (step===inlet.length) assert.deepEqual(state.slice(0,2),['Sound','2/4']);
      if (step===keys.length-1) {
        assert.equal(goal,'All four stars delivered!');
        assert.equal(cargo[2],'4/4');
      }
      if (tier==='plain') assert.ok(!Buffer.from(wireBase64,'base64').includes(27));
      if (graphics && !revoked && step===inlet.length) {
        assert.ok(frame.images?.length);
        assert.deepEqual(state,reference[step]);
        revoked=true;
        delete wire.pixels;
        return {resize:[40,14]};
      }
      if (revoked) assert.equal(frame.images,undefined);
      states.push(state);
      if (keys[step]) return {key:keys[step]};
    },setup(tier,w=>wire=w));
    assertCleanCapture(capture);
    assert.equal(capture.exited,true);
    assert.equal(capture.result,undefined);
    assert.equal(states.length,keys.length+1);
    assert.equal(revoked,graphics);
    if (reference) assert.deepEqual(states,reference);
    else reference=states;
  }
});
