import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhysicsController,createTileController,createWorld} from '@lowtolerance/taf/game';
import {createPhysicsWorld} from '@lowtolerance/taf/physics';

const floor=(_,row)=>row>=1 ? '#' : ' ';
const spawn=(options={})=>createTileController({tile:floor,y:2,...options});
const json=value=>JSON.parse(JSON.stringify(value));

test('tile controller accelerates, switches speed profiles without losing edge latches and restores a dash',()=>{
  const hero=spawn({abilities:{dash:true},sprintSpeed:4});
  assert.equal(hero.state.motion,'idle');
  assert.equal(hero.step({right:true}).motion,'walk');
  assert.equal(hero.state.vx,.5);
  for (let i=0;i<10;i++) hero.step({right:true,sprint:true});
  assert.equal(hero.state.motion,'run');
  assert.equal(hero.state.vx,4);
  assert.equal(hero.step({dash:true,sprint:true}).motion,'dash');
  assert.deepEqual(hero.events,['dash']);
  const ecs=createWorld();
  const id=ecs.spawn({player:hero.snapshot()});
  const other=spawn({sprintSpeed:4});
  other.restore(json(ecs.get(id,'player')));
  for (let i=0;i<30;i++) {
    const input={right:true,dash:true,sprint:i%2===1};
    assert.deepEqual(hero.step(input),other.step(input));
    assert.equal(hero.state.motion,i<7 ? 'dash' : input.sprint ? 'run' : 'walk');
    assert.deepEqual(hero.events,[]);
  }
  hero.step();
  hero.step({dash:true});
  assert.deepEqual(hero.events,['dash']);
  hero.setAbilities({dash:false});
  assert.notEqual(hero.state.motion,'dash');
  assert.equal(hero.reset().tick,0);
  assert.ok(hero.state.abilities.dash);
});

test('same-tick ability changes keep the final dash frame until disabled or advanced',()=>{
  const hero=spawn({abilities:{dash:true},tuning:{dashTicks:1}});
  const last=hero.step({dash:true});
  assert.equal(last.motion,'dash');
  assert.equal(last.dashTicks,0);
  assert.deepEqual(hero.setAbilities({}),last);
  assert.equal(hero.setAbilities({wallKick:true}).motion,'dash');
  assert.equal(hero.state.motionTicks,1);
  assert.notEqual(hero.step().motion,'dash');
  hero.restore(json(last));
  assert.notEqual(hero.setAbilities({dash:false}).motion,'dash');
});

test('tile contact phases, jump grace, buffered jump and landing poses follow simulation ticks',()=>{
  const hero=spawn({tile:(x,y)=>x<1 && y===1 ? '#' : ' ',x:15});
  hero.step({right:true});
  assert.ok(hero.step({right:true}).coyote>0);
  assert.equal(hero.step({jump:true}).motion,'jump');
  const fall=spawn({y:-1,landTicks:2});
  assert.equal(fall.step().motion,'fall');
  while (!fall.state.grounded) fall.step();
  assert.deepEqual(fall.events,['land']);
  assert.equal(fall.state.motion,'land');
  assert.equal(fall.step().motionTicks,2);
  assert.equal(fall.step().motion,'idle');
  const buffered=spawn({y:1});
  buffered.step({jump:true});
  assert.equal(buffered.step().motion,'land');
  assert.equal(buffered.step().motion,'jump');
  assert.deepEqual(buffered.events,['jump']);
});

test('wall slide and kick, cancel on wall, and reject malformed saves before changing the pose',()=>{
  const hero=spawn({tile:x=>x===1 ? '#' : ' ',x:6,abilities:{wallKick:true,dash:true}});
  assert.equal(hero.step({right:true}).motion,'slide');
  const save=hero.snapshot();
  hero.restore(json(save));
  assert.equal(hero.step({right:true,jump:true}).motion,'jump');
  assert.deepEqual(hero.events,['wallKick']);
  hero.reset();
  hero.step({right:true,dash:true});
  assert.equal(hero.state.dashTicks,0);
  assert.equal(hero.state.x,6);
  const before=hero.state;
  for (const bad of [{motion:'???'},{motionTicks:0},{sprint:1},{vx:Infinity},{x:18},{landTicks:1}])
    assert.throws(()=>hero.restore({...save,...bad}));
  assert.throws(()=>hero.step({sprint:true,jump:1}));
  assert.equal(hero.state,before);
  assert.throws(()=>spawn({sprintSpeed:1}));
  assert.throws(()=>spawn({landTicks:-1}));
});

for (const dimensions of [2,3]) {
  const v=(x,y,z=0)=>[x,y,z].slice(0,dimensions);
  async function scene(t) {
    const world=await createPhysicsWorld({dimensions});
    t.after(()=>world.free());
    world.box({type:'fixed',position:v(0,-.5),size:v(30,1,30)});
    const actor=createPhysicsController(world,{position:v(0,.91)});
    return {world,actor,move(input) {
      actor.queue(input);
      world.step();
      return actor.sync();
    }};
  }

  test(dimensions+'D kinematic input, shared world stepping and root motion respect a wall',async t=>{
    const {world,actor}=await scene(t);
    const friend=createPhysicsController(world,{position:v(-3,.91)});
    world.box({type:'fixed',position:v(1.5,1.5),size:v(1,3,6)});
    for (let i=0;i<50;i++) {
      actor.queue({root:{x:.1,y:10,z:dimensions===2 ? 10 : 0}});
      friend.queue({x:1,z:dimensions===3 ? 1 : 0,sprint:true});
      world.step();
      const s=actor.sync(), other=friend.sync();
      if (!i) {
        assert.ok(Math.abs(s.x-.1)<.001);
        assert.equal(other.motion,'run');
        assert.ok(Math.abs(Math.hypot(other.driveX,other.driveZ)-.5)<.0001);
      }
      assert.ok(s.x<=.705 && s.y<1);
      assert.equal(s.tick,other.tick);
      assert.ok(Math.hypot(other.driveX,other.driveZ)<=6.00001);
    }
    if (dimensions===3) assert.ok(friend.state.z>2);
    assert.ok(actor.state.x>.65);
    assert.equal(world.tick,50);
    friend.free();
    actor.free();
    actor.free();
    assert.equal(world.bodies.length,2);
    assert.throws(()=>actor.queue());
  });

  test(dimensions+'D a newly inserted floor enables one jump without crediting airborne presses',async t=>{
    const world=await createPhysicsWorld({dimensions});
    t.after(()=>world.free());
    const hero=createPhysicsController(world,{position:v(0,1)});
    function move(jump) {
      hero.queue({jump});
      world.step();
      return hero.sync();
    }
    assert.equal(move(false).grounded,false);
    world.box({type:'fixed',position:v(0,hero.state.y-.91-.5),size:v(20,1,20)});
    const launch=move(true);
    assert.ok(launch.vy>5);
    assert.deepEqual(hero.events,['jump']);
    assert.equal(launch.buffer,0);
    move(false);
    const airborne=move(true);
    assert.ok(airborne.vy>0);
    assert.deepEqual(hero.events,[]);
    assert.equal(airborne.buffer,5);
    assert.equal(move(false).buffer,4);
    assert.deepEqual(hero.events,[]);
  });

  test(dimensions+'D held jump is consumed once and an airborne tap can be buffered through contact',async t=>{
    const {actor,move}=await scene(t);
    let jumps=0, lands=0;
    for (let i=0;i<100;i++) {
      const state=move({jump:true});
      if (actor.events.includes('jump')) jumps++;
      if (actor.events.includes('land')) lands++;
      if (!i) assert.equal(state.motion,'jump');
      if (i>85) assert.equal(state.motion,'idle');
    }
    assert.equal(jumps,1);
    assert.equal(lands,1);
    move();
    move({jump:true});
    for (let i=0;i<100;i++) {
      const s=actor.state;
      move({jump:s.vy<0 && s.y<1.15});
      if (actor.events.includes('land')) break;
    }
    assert.equal(actor.state.motion,'land');
    assert.equal(move().motion,'jump');
    assert.deepEqual(actor.events,['jump']);
  });

  test(dimensions+'D queue validates input and enforces one step per world tick',async t=>{
    const {world,actor}=await scene(t);
    for (const input of [{x:1.1},{z:Infinity},{root:{x:NaN}},{jump:1},{sprint:'yes'}])
      assert.throws(()=>actor.queue(input));
    if (dimensions===2) assert.throws(()=>actor.queue({z:1}));
    assert.throws(()=>actor.sync());
    actor.queue();
    assert.throws(()=>actor.sync());
    assert.throws(()=>actor.queue());
    world.step();
    assert.equal(actor.sync().tick,1);
    assert.throws(()=>actor.sync());
    assert.equal(world.bodies.length,2);
    assert.throws(()=>createPhysicsController(world,{position:v(0,1),sprintSpeed:-3}));
    assert.equal(world.bodies.length,2);
  });
}
