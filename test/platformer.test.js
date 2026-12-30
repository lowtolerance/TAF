import assert from 'node:assert/strict';
import test from 'node:test';
import {createPlatformer} from '@lowtolerance/taf/platformer';

const floor = (col,row) => row===6 ? '#' : '.';
const actor = options => createPlatformer({x:20,y:82,tile:floor,...options});
const run = (hero,n,input) => { for (let i=0;i<n;i++) hero.step(input); return hero.state; };
const jump = {jump:true}, right = {right:true};

test('a held jump has one takeoff, a longer arc and no automatic repeat', () => {
  const heights = [];
  for (const held of [1,40]) {
    const hero = actor(), events=[];
    let peak = hero.state.y;
    for (let i=0;i<40;i++) {
      const {y} = hero.step({jump:i<held});
      peak = Math.min(peak,y);
      events.push(...hero.events);
    }
    assert.deepEqual(events,['jump','land']);
    assert.equal(hero.state.y,82);
    heights.push(82-peak);
  }
  assert.ok(heights[0]>0 && heights[1]>heights[0]*2);
});

test('coyote time starts on walking off an edge and expires after the configured ticks', () => {
  for (const wait of [1,2]) {
    const h=actor({x:15.5,tile:(x,y)=>x===0 && y===6 ? 1 : 0,tuning:{coyoteTicks:2}});
    assert.equal(h.step(right).coyote,2);
    run(h,wait,right);
    h.step(jump);
    assert.equal(h.state.vy<0,wait===1);
    assert.equal(h.state.coyote,0);
  }
});

test('a jump buffered just before landing survives until the next tick, then expires', () => {
  for (const bufferTicks of [1,2]) {
    const h=actor({y:81,tuning:{bufferTicks}});
    h.step(jump);
    assert.equal(h.step().grounded,true);
    h.step();
    assert.equal(h.state.vy<0,bufferTicks===2);
    assert.equal(h.state.buffer,0);
  }
});

test('one-way platforms can be crossed from below and dropped through one row at a time', () => {
  const h=actor({tile:(_,row)=>row===4 ? '=' : row===5 ? 2 : row===6 ? 1 : 0});
  run(h,34,jump);
  assert.equal(h.state.y,50);
  assert.equal(h.state.oneWay,true);
  h.step();
  h.step({jump:true,down:true});
  assert.deepEqual(h.events,['drop']);
  assert.equal(h.state.coyote,0);
  assert.equal(run(h,16).y,66);
  h.step({jump:true,down:true});
  assert.equal(run(h,16).y,82);
  assert.equal(h.state.oneWay,false);
  h.step({jump:true,down:true});
  assert.deepEqual(h.events,['jump']);
  const seam=actor({x:25,tile:(col,row)=>row===6 ? col===1 ? '=' : '#' : '.'});
  assert.equal(seam.state.oneWay,false,'solid ground takes priority over the one-way seam');
});

test('corner correction nudges a glancing jump in either direction but respects adjacent walls', () => {
  for (const [x,corrected] of [[24,22],[46,48],[26,26]]) {
    const h=actor({x,tile:(c,r)=>c===2 && r===3 ? '#' : floor(c,r)});
    run(h,5,jump);
    assert.equal(h.state.x,corrected);
    assert.equal(h.state.y<64,x!==corrected);
  }
  const h=actor({x:17,width:17,tile:(c,r)=>(c===0 && r===4 || c===2 && r===3) ? '#' : floor(c,r)});
  run(h,4,jump);
  assert.equal(h.state.x,17);
  assert.deepEqual(h.events,['ceiling']);
});

test('the wall kick is gated, limits sliding speed and locks away from the wall', () => {
  for (const wallKick of [false,true]) {
    const h=actor({x:38,y:0,tile:c=>c===3 ? '#' : '.',abilities:{wallKick},tuning:{kickTicks:3}});
    run(h,7,right);
    assert.equal(h.state.wall,1);
    assert.equal(h.state.vy===1.5,wallKick);
    h.step({...jump,...right});
    assert.equal(h.state.vy<0,wallKick);
    if (wallKick) {
      assert.deepEqual(h.events,['wallKick']);
      assert.equal(run(h,2,right).vx,-h.tuning.kickSpeed);
      assert.ok(h.step(right).vx > -h.tuning.kickSpeed);
    }
  }
});

test('a second jump requires a fresh press and recharges on landing', () => {
  const h=actor({tuning:{bufferTicks:0}});
  h.step(jump);
  h.step();
  h.step(jump);
  assert.deepEqual(h.events,[]);
  h.setAbilities({doubleJump:true});
  h.step();
  h.step(jump);
  assert.deepEqual(h.events,['doubleJump']);
  h.step();
  h.step(jump);
  assert.deepEqual(h.events,[]);
  assert.equal(run(h,60).doubleUsed,false);
  assert.equal(h.reset().abilities.doubleJump,false);
});

test('a fast dash stops at the first wall, including on negative map coordinates', () => {
  for (const direction of [-1,1]) {
    const h=actor({x:0,tile:col=>col===direction*3 ? '#' : '.',abilities:{dash:true},tuning:{dashSpeed:160}});
    const s=h.step({left:direction<0,dash:true});
    assert.deepEqual(h.events,['dash']);
    assert.equal(s.x,direction===1 ? 38 : -32);
    assert.equal(s.wall,direction);
    assert.equal(s.vx,0);
    assert.equal(s.dashTicks,0);
    assert.equal(s.dashCooldown,h.tuning.dashCooldown);
  }
});

test('an air dash has a fixed duration and recharges after landing', () => {
  const h=actor({y:0,abilities:{dash:true},tuning:{dashTicks:3,dashCooldown:1}});
  const s=run(h,3,{dash:true});
  assert.equal(s.y,0);
  assert.equal(s.x,20+3*h.tuning.dashSpeed);
  h.step();
  h.step({dash:true});
  assert.deepEqual(h.events,[]);
  assert.equal(run(h,40).grounded,true);
  h.step({dash:true});
  assert.deepEqual(h.events,['dash']);
});

test('swept vertical motion checks the first crossed platform', () => {
  const h=actor({y:-100,tile:(col,row)=>row===-2 ? '=' : floor(col,row),tuning:{gravity:200,fallSpeed:200}});
  assert.equal(h.step().y,-46);
  assert.equal(h.state.oneWay,true);
  assert.equal(h.step({down:true,jump:true}).y,82);
});

test('a frozen snapshot survives JSON replay mid-dash including held inputs and pending jumps', () => {
  const h=actor({abilities:{dash:true,doubleJump:true}});
  run(h,4,{jump:true,right:true});
  run(h,4,{dash:true,left:true});
  const start=h.snapshot();
  assert.ok(start.dashTicks>0 && start.dashHeld);
  assert.ok(Object.isFrozen(start) && Object.isFrozen(start.abilities));
  const replay=hero=>Array.from({length:48},(_,i)=>{
    const s=hero.step({left:i<12,jump:i<7,dash:i===0});
    return [s,hero.events];
  });
  const expected=replay(h);
  assert.ok(expected.some(([,events])=>events.includes('doubleJump')));
  const copy=actor();
  copy.restore(JSON.parse(JSON.stringify(start)));
  assert.deepEqual(replay(copy),expected);
  assert.deepEqual(copy.state,h.state);
});

test('invalid settings, controls and snapshots fail without changing live state', () => {
  for (const bad of [{tileSize:0},{x:NaN},{y:90},{width:Infinity},{height:-1},
    {abilities:{dash:1}},{tuning:{gravity:0}},{tuning:{dashTicks:1.5}},{tuning:{speed:Infinity}}])
    assert.throws(()=>actor(bad));
  const h=actor(), start=h.snapshot();
  assert.throws(()=>h.step({jump:'yes'}));
  assert.throws(()=>h.setAbilities({warp:true}));
  for (const bad of [{vy:NaN},{vx:Infinity},{y:85},{wall:-1},{abilities:{}},{dashTicks:4},{buffer:-1},{tick:1.5}])
    assert.throws(()=>h.restore({...start,...bad}));
  assert.equal(h.state,start);
});

test('canceling a dash preserves other unlocks and a released dash can be used again', () => {
  const h=actor({abilities:{dash:true,wallKick:true}});
  assert.equal(h.step({dash:true}).dashTicks,7);
  h.setAbilities({dash:false});
  assert.equal(h.state.dashTicks,0);
  assert.equal(h.state.abilities.wallKick,true);
  h.setAbilities({dash:true});
  assert.equal(h.step({dash:true}).dashTicks,0);
  h.step();
  assert.equal(h.step({dash:true}).dashTicks,7);
});

test('fractional movement on a small tile grid keeps every intermediate snapshot restorable', () => {
  const grid=['########','#      #','#  ==  #','#    ###','#      #','########'];
  const h=createPlatformer({x:8.5,y:29,tileSize:7,width:5,height:6,tile:(x,y)=>grid[y]?.[x],
    abilities:{dash:true,wallKick:true,doubleJump:true},tuning:{speed:1.7,dashSpeed:12.3,gravity:.45}});
  for (let i=0;i<512;i++) {
    const s=h.step({left:i%53<25,right:i%53>=25,jump:i%17<4,dash:i%37===0,down:i%11===0});
    assert.deepEqual(h.restore(s),s);
  }
});
