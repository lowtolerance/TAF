import test from 'node:test';
import assert from 'node:assert/strict';
import {createFixedStep} from '../src/game/fixed-step.js';

test('simulation is independent of frame budget and wakeup frequency',()=>{
  for (const [interval,maxFPS] of [[100,10],[5,60],[10,30]]) {
    const history = [];
    const clock = createFixedStep({maxFPS,update:(dt,n)=>history.push([dt,n])});
    let frames = 0;
    for (let ms=0;ms<=10000;ms+=interval) frames += Number(clock.advance(ms).render);
    assert.equal(frames,1+10*maxFPS);
    assert.deepEqual(history,Array.from({length:600},(_,i)=>[1000/60,i+1]));
  }
});

test('stalls discard excess whole steps and preserve interpolation',()=>{
  const clock = createFixedStep({tickRate:50,maxSteps:3,update(){}});
  clock.advance(0);
  assert.deepEqual(clock.advance(1010),{tick:3,steps:3,dropped:47,alpha:0.5,render:true});
  assert.equal(clock.advance(1010).steps,0);
  assert.equal(clock.advance(1020).tick,4);
});

test('pause retains fractional progress without replaying suspended time',()=>{
  const clock = createFixedStep({tickRate:50,update(){}});
  clock.advance(0);
  clock.advance(10);
  clock.pause();
  assert.equal(clock.advance(3000).render,false);
  clock.resume();
  assert.equal(clock.advance(9000).steps,0);
  assert.equal(clock.advance(9010).tick,1);
});

test('reject bad settings, backwards clocks and recursive updates',()=>{
  for (const option of [{tickRate:0},{maxFPS:Infinity},{maxSteps:1.5}])
    assert.throws(()=>createFixedStep({...option,update(){}}),RangeError);
  const clock = createFixedStep({update(){assert.throws(()=>clock.advance(100),/Recursive/);}});
  clock.advance(1);
  for (const t of [0,NaN,Infinity]) assert.throws(()=>clock.advance(t),RangeError);
  assert.equal(clock.advance(20).tick,1);
});
