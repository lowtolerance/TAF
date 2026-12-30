import {test} from 'node:test';
import assert from 'node:assert/strict';
import {solveLevel,replayRoute} from '@lowtolerance/taf/levels';
import {course,findPath} from '../examples/lantern-run/app.js';

// A tiny deterministic game makes the search and independent replay observable.
function corridor({target=6,drift=0,onStep}={}) {
  const games=[], input=Object.freeze({right:true});
  const level={
    id:'corridor/1',moves:[{name:'run',ticks:3,input}],key:x=>x,goal:x=>x>=target,
    create(seed) {
      const log={seed,steps:0,snapshots:0,restores:0,frees:0};
      games.push(log);
      let x=seed%3;
      return {
        get state(){return x;},
        step(controls){assert.equal(controls,input); log.steps++; x++; onStep?.();},
        snapshot(){log.snapshots++; return x;},
        restore(saved){log.restores++; x=saved+drift;},
        free(){log.frees++;},
      };
    },
  };
  return {level,games};
}
const route={version:1,level:'corridor/1',seed:1,ticks:5,steps:[{move:'run',ticks:3},{move:'run',ticks:2}]};

test('a goal partway through a move is trimmed and replayed from a fresh seeded spawn',()=>{
  const {level,games}=corridor();
  assert.deepEqual(solveLevel(level,{seed:1,maxSteps:5,maxTicks:5,width:1}),{status:'solved',simulated:5,route});
  assert.equal(games.length,2);
  assert.ok(games[0].restores>0);
  assert.deepEqual(games[1],{seed:1,steps:5,snapshots:0,restores:0,frees:1});
  const saved=JSON.parse(JSON.stringify(route));
  saved.steps[0].input={right:false}; // Recorded input must never override game bindings.
  assert.deepEqual(replayRoute(level,saved),{verified:true,tick:5});
  assert.ok(games.every(g=>g.frees===1));
});

test('both work and route budgets stop exactly, failed states take precedence and spawn may already win',()=>{
  for (const options of [{maxSteps:4},{maxTicks:4}]) {
    const {level,games}=corridor();
    assert.deepEqual(solveLevel(level,{seed:1,...options}),{status:'unresolved',simulated:4});
    assert.deepEqual(games.map(g=>[g.steps,g.frees]),[[4,1]]);
  }
  const {level,games}=corridor({target:0});
  assert.deepEqual(solveLevel(level),{status:'solved',simulated:0,route:{...route,seed:0,ticks:0,steps:[]}});
  assert.deepEqual(solveLevel({...level,failed:()=>true}),{status:'unresolved',simulated:0});
  assert.ok(games.every(g=>g.frees===1 && g.steps===0));
});

test('a narrow search can miss a route that a wider beam verifies',()=>{
  const {level}=corridor({target:3});
  const fork={...level,moves:[{name:'fast',ticks:1,input:2},{name:'slow',ticks:1,input:1}],
    goal:s=>s===3,score:s=>s,
    create:()=>({
      state:0,step(move){if (!this.state) this.state=move; else if (this.state===1) this.state=3;},
      snapshot(){return this.state;},restore(s){this.state=s;},
    })};
  assert.equal(solveLevel(fork,{width:1}).status,'unresolved');
  const result=solveLevel(fork,{width:2});
  assert.equal(result.status,'solved');
  assert.equal(result.route.steps[0].move,'slow');
  assert.deepEqual(replayRoute(fork,result.route),{verified:true,tick:2});
});

test('replay rejects truncated routes and stops at the first terminal tick',()=>{
  for (const [target,failed,expected] of [[7,()=>false,5],[4,()=>false,3],[6,x=>x===3,2],[6,x=>x===6,5]]) {
    const {level,games}=corridor({target});
    assert.deepEqual(replayRoute({...level,failed},route),{verified:false,tick:expected});
    assert.deepEqual(games.map(g=>[g.steps,g.frees]),[[expected,1]]);
  }
});

test('a divergent restore, bad heuristic, cancellation or game exception releases every simulator',()=>{
  const drift=corridor({drift:1});
  assert.throws(()=>solveLevel(drift.level),/diverged/i);
  assert.deepEqual(drift.games.map(g=>g.frees),[1,1]);
  const {level,games}=corridor();
  assert.throws(()=>solveLevel({...level,score:()=>Infinity}),/finite/i);
  const c=new AbortController();
  const aborted=corridor({target:1,onStep:()=>c.abort()});
  assert.throws(()=>solveLevel(aborted.level,{signal:c.signal}),{name:'AbortError'});
  assert.deepEqual(aborted.games.map(g=>g.frees),[1]);
  assert.throws(()=>solveLevel(level,{signal:c.signal}),{name:'AbortError'});
  assert.deepEqual(games.map(g=>g.frees),[1]);
  const broken=corridor({onStep(){throw Error('step failed');}});
  assert.throws(()=>replayRoute(broken.level,route),/step failed/);
  assert.throws(()=>solveLevel(broken.level),/step failed/);
  assert.deepEqual(broken.games.map(g=>g.frees),[1,1]);
});

test('invalid route data, moves and budgets fail before allocating a simulator',()=>{
  const {level,games}=corridor();
  for (const change of [{version:2},{level:'corridor/2'},{seed:-1},{seed:2**32},{ticks:60001},
    {ticks:4},{ticks:6},{steps:null},{steps:Array(4097).fill(route.steps[0])},{steps:[null]},
    {steps:[{move:'bogus',ticks:1}]},{steps:[{move:'run',ticks:4}]},{steps:[{move:'run',ticks:0}]},
    {steps:[{move:'run',ticks:1.5}]}]) assert.throws(()=>replayRoute(level,{...route,...change}),TypeError);
  for (const change of [{id:''},{create:null},{goal:null},{key:null},{moves:[]},{moves:[...level.moves,...level.moves]},
    {moves:[{name:'bad name',ticks:1}]},{moves:[{name:'run',ticks:241}]}])
    assert.throws(()=>solveLevel({...level,...change}),TypeError);
  for (const options of [{seed:1.5},{width:0},{width:257},{maxTicks:4097},{maxSteps:1000001},{maxSteps:0}])
    assert.throws(()=>solveLevel(level,options),RangeError);
  assert.deepEqual(games,[]);
});

test('Lantern Run repeats the same result and reaches the lantern through ordinary held and released controls',()=>{
  const result=findPath();
  assert.equal(result.status,'solved');
  assert.deepEqual(findPath(),result);
  const saved=JSON.parse(JSON.stringify(result.route));
  assert.ok(result.simulated<=12000 && saved.ticks<=240);
  assert.deepEqual(replayRoute(course,saved),{verified:true,tick:saved.ticks});
  const runner=course.create(saved.seed);
  const released=new Set();
  for (const step of saved.steps) {
    const {input}=course.moves.find(m=>m.name===step.move);
    for (let tick=0;tick<step.ticks;tick++) {
      assert.equal(course.goal(runner.state),false);
      const before=runner.state;
      const state=runner.step(input);
      for (const key of ['jumpHeld','dashHeld']) if (before[key] && !state[key]) released.add(key);
      assert.equal(course.failed(state),false);
    }
  }
  assert.deepEqual(released,new Set(['jumpHeld','dashHeld']));
  assert.equal(runner.state.tick,saved.ticks);
  assert.equal(course.goal(runner.state),true);
});
