import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveGridMoves,steerCrowd} from '@lowtolerance/taf/game';

const p=(x,y=0)=>({x,y});
const row=(id,x,d,priority)=>({id,from:p(x),to:p(x+d),priority});

test('reservations handle contested destinations, dependency chains and swaps',()=>{
  const queue=[row(1,0,1),row(2,1,1),row(3,3,-1,2)];
  assert.deepEqual(resolveGridMoves(queue).map(a=>a.x),[0,1,2]);
  const tie=queue.map(r=>({...r,priority:0}));
  assert.deepEqual(resolveGridMoves(tie).map(a=>a.x),[1,2,3]);
  assert.deepEqual(resolveGridMoves(tie.toReversed()).reverse(),resolveGridMoves(tie));
  assert.ok(resolveGridMoves([row(1,0,1),row(2,1,-1)]).every(a=>!a.moved));
  const full=Array.from({length:10000},(_,i)=>row(i+1,i,1));
  full.push({id:10001,from:p(10000)});
  assert.ok(resolveGridMoves(full).every(a=>!a.moved));
});

test('a four-way rotation has no shared cell or edge',()=>{
  const loop=[p(0),p(1),p(1,1),p(0,1)];
  assert.ok(resolveGridMoves(loop.map((from,i)=>({id:i+1,from,to:loop[(i+1)%4]}))).every(r=>r.moved));
});

test('exhaustive five-cell queues never overlap, teleport or pass through each other',()=>{
  for (let k=0;k<3**5;k++) {
    const proposals=Array.from({length:5},(_,i)=>row(i+1,i,Math.floor(k/3**i)%3-1));
    const result=resolveGridMoves(proposals);
    for (const [i,agent] of result.entries()) {
      assert.equal(agent.x,agent.moved ? proposals[i].to.x : i);
      if (i) assert.ok(result[i-1].x<agent.x);
    }
  }
});

const agent=(id,x=0)=>({id,position:p(x),velocity:p(0)});
test('steering respects speed, turn acceleration, arrival, pursuit and evasion',()=>{
  const a={...agent(1),target:p(10)};
  assert.deepEqual(steerCrowd([a])[0].velocity,p(.25));
  const step=attributes=>steerCrowd([{...a,...attributes}],{acceleration:2})[0].velocity;
  assert.equal(step({target:p(.5)}).x,.25);
  assert.equal(step({flee:true}).x,-1);
  const [lead]=steerCrowd([{...a,targetVelocity:p(0,2)}],{lookAhead:5});
  assert.equal(lead.velocity.x,lead.velocity.y);
  assert.ok(Math.hypot(lead.velocity.x,lead.velocity.y)<=.25);
  assert.deepEqual(a.position,p(0));
});

test('flock uses one starting snapshot, separates overlaps and ignores distant agents',()=>{
  const group=[agent(8),agent(2),agent(10,50)];
  const result=steerCrowd(group);
  assert.deepEqual(steerCrowd(group.toReversed()).reverse(),result);
  assert.ok(result[0].position.x>result[1].position.x);
  assert.deepEqual(result[2].position,p(50));
  const pair=steerCrowd([agent(1),{...agent(2,3),velocity:p(0,1)}]);
  assert.ok(pair[0].velocity.x>0 && pair[0].velocity.y>0);
});

test('invalid proposals and nonfinite steering inputs fail early',()=>{
  for (const rows of [[row(1,1,2)],[row(1,0,0),row(2,0,1)],[row(1,0,1),row(1,1,-1)]])
    assert.throws(()=>resolveGridMoves(rows));
  assert.throws(()=>steerCrowd([agent(1,Infinity)]));
  assert.throws(()=>steerCrowd([agent(1),agent(1)]));
  assert.throws(()=>steerCrowd([agent(1)],{radius:NaN}));
});
