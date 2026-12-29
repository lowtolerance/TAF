import test from 'node:test';
import assert from 'node:assert/strict';
import {presentation} from './frame-clock.js';

const step=1000/30;
test('one isolated frame is presented on the next 60 Hz refresh',()=>{
  const first=presentation(100,0,step,1);
  assert.equal(first.draw,false);
  assert.ok(presentation(100+step/2,first.due,step,1).draw);
});
test('late refresh retains source phase and long suspension rebases',()=>{
  assert.equal(presentation(118,100,step,1).due,100+step);
  assert.equal(presentation(800,100,step,1).due,800+step);
  assert.equal(presentation(100,120,step,4).draw,true);
  assert.equal(presentation(100,0,1000/60,1).draw,true);
});
test('jitter and a delivery burst preserve every frame and bounded gaps',()=>{
  for(const hz of [60,90,120,144]){
    let due=0,received=0;
    const draws=[];
    for(let i=0;i<hz*11;i++){
      const t=i*1000/hz;
      while(received<300 && t>=received*step+[0,6,1,9,3][received%5] && !(t>=4000 && t<4060))received++;
      if(received===draws.length)continue;
      const next=presentation(t,due,step,received-draws.length);
      due=next.due;
      if(next.draw)draws.push(t);
    }
    assert.equal(draws.length,300);
    const gaps=draws.slice(1).map((t,i)=>t-draws[i]).sort((a,b)=>a-b);
    assert.ok(gaps[284]<=50.001 && gaps.at(-1)<=100);
  }
});
test('a two-period Linux stall recovers without another full-period wait',()=>{
  let due=100;
  for(let i=0;i<5;i++){
    const next=presentation(168+i*step/2,due,step,3-Math.floor(i/2));
    assert.equal(next.draw,true);
    due=next.due;
  }
  assert.ok(Math.abs(due-(100+5*step))<0.001);
  assert.equal(presentation(260,due,step,1).draw,false);
  assert.equal(presentation(900,due,step,2).due,900+step);
});
