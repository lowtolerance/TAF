import test from 'node:test';
import assert from 'node:assert/strict';
import {createBehaviorTree,createGame,createStateMachine,createUtilitySelector}
  from '@lowtolerance/taf/game';

test('global and local transitions resolve once in priority order and count completed ticks',()=>{
  const states = {
    watch:[{to:'pursue',when:c=>c.visible},{to:'listen',when:c=>c.noisy}],
    listen:[{to:'watch',when:(_,ticks)=>ticks>=2}],
    pursue:[{to:'watch',when:c=>!c.visible}],
  };
  const policy = createStateMachine({initial:'watch',states,
    any:[{to:'listen',when:(c,_,state)=>c.retreat && state!=='listen'}]});
  states.watch.length = 0;
  const start = Object.freeze(policy.start());
  const input = {visible:true,noisy:true,retreat:false};
  const next = policy.step(start,input);
  assert.deepEqual(next,{state:'pursue',ticks:1});
  assert.deepEqual(policy.step(next,input),{state:'pursue',ticks:2});
  const heard = policy.step(start,{...input,retreat:true});
  assert.deepEqual(heard,{state:'listen',ticks:1});
  assert.deepEqual(policy.step(policy.step(heard,input),input),{state:'watch',ticks:1});
  assert.deepEqual(start,{state:'watch',ticks:0});
});

test('utility choices score once each, skip null and use stable ties even below zero',()=>{
  const log = [];
  const select = createUtilitySelector(['hide','run','wait'].map(id=>({
    id,score:c=>{ log.push(id); return c[id]; },
  })));
  assert.equal(select({hide:-3,run:-1,wait:-1}),'run');
  assert.deepEqual(log,['hide','run','wait']);
  assert.equal(select({hide:null,run:null,wait:null}),null);
  assert.equal(select({hide:0,run:null,wait:-1}),'hide');
  for (const bad of [NaN,Infinity,false,undefined]) assert.throws(()=>select({hide:bad}));
  assert.throws(()=>createUtilitySelector([{id:'one',score:()=>0},{id:'one',score:()=>2}]));
});

test('higher priority interrupts a running branch and reentry restarts its own timer',()=>{
  const log = [];
  const tree = createBehaviorTree({selector:[
    {sequence:[{condition:c=>c.seen},{action:(_,age)=>{ log.push('warn '+age); return 'running'; }}],
      reactive:true},
    {sequence:[
      {action:()=>{ log.push('pick'); return 'success'; }},
      {action:(_,age)=>{ log.push('walk '+age); return age===2 ? 'success' : 'running'; }},
    ]},
  ]});
  let progress = tree.start();
  for (const seen of [false,false,true,true,false,false,false])
    progress = tree.step(progress,{seen});
  assert.deepEqual(log,['pick','walk 0','walk 1','warn 0','warn 1','pick','walk 0','walk 1','walk 2']);
  assert.deepEqual(progress,{status:'success',path:[],ticks:0});
});

test('remembered selector resumes the active branch, then fails over to the next action',()=>{
  let calls=0;
  const tree = createBehaviorTree({reactive:false,selector:[
    {condition:()=>{ calls++; return false; }},
    {action:(_,age)=>age===0 ? 'running' : 'failure'},
    {action:(_,age)=>{ assert.equal(age,0); return 'success'; }},
  ]});
  const saved = tree.step(tree.start());
  assert.deepEqual(saved,{status:'running',path:[1],ticks:1});
  assert.equal(tree.step(saved).status,'success');
  assert.equal(calls,1);
  assert.deepEqual(saved.path,[1]);
  const leaf = createBehaviorTree({action:(_,age)=>age ? 'failure' : 'running'});
  assert.equal(leaf.step(leaf.step(leaf.start())).status,'failure');
});

test('game saves resume two independent agents mid-action after a scene transition',()=>{
  function setup() {
    const machine = createStateMachine({initial:'wait',states:{
      wait:[{to:'work',when:c=>c.active}], work:[],
    }});
    const tree = createBehaviorTree({sequence:[
      {condition:c=>c.active},
      {action:(c,n)=>{ c.amount+=n+1; return n===2 ? 'success' : 'running'; }},
    ]});
    const game = createGame({scenes:{dock:{},sea:{}}});
    game.enter('dock');
    for (const start of [0,1]) game.world.spawn({persistent:true,agent:{
      start,amount:0,memory:tree.start(),mode:machine.start(),
    }});
    game.world.system('work',world=>{
      for (const id of world.query('agent')) {
        const agent = world.get(id,'agent');
        agent.active = world.tick>=agent.start;
        agent.mode = machine.step(agent.mode,agent);
        agent.memory = tree.step(agent.memory,agent);
      }
    });
    return game;
  }
  const a=setup(), b=setup();
  a.step();
  a.enter('sea');
  a.step();
  b.restore(JSON.parse(JSON.stringify(a.snapshot())));
  a.step();
  b.step();
  assert.deepEqual(b.snapshot(),a.snapshot());
  assert.deepEqual(b.world.query('agent').map(id=>b.world.get(id,'agent').amount),[6,3]);
  assert.deepEqual(b.world.query('agent').map(id=>b.world.get(id,'agent').mode.ticks),[3,2]);
});

test('invalid definitions, cycles and broken save paths fail before running actions',()=>{
  let actions=0;
  const action = ()=>{ actions++; return 'running'; };
  const tree = createBehaviorTree({sequence:[{condition:()=>true},{action}]});
  for (const path of [[],[0],[2],[-1],[1,0],[1.5],['1']])
    assert.throws(()=>tree.step({status:'running',path,ticks:1}));
  assert.throws(()=>tree.step({status:'ready',path:[1],ticks:0}));
  assert.throws(()=>tree.step({status:'running',path:[1],ticks:0}));
  const cycle = {selector:[]};
  cycle.selector.push(cycle);
  for (const bad of [cycle,{sequence:[]},{condition:()=>true,action},
    {action:async ()=>'success'},{selector:Array(1024).fill({action})}])
    assert.throws(()=>createBehaviorTree(bad));
  assert.equal(actions,0);
  const machine = createStateMachine({initial:'ok',states:{ok:[]}});
  assert.throws(()=>machine.step({state:'absent',ticks:0}));
  assert.throws(()=>machine.step({state:'ok',ticks:Number.MAX_SAFE_INTEGER}));
  assert.throws(()=>createStateMachine({initial:'ok',states:{ok:[{to:'typo',when:()=>true}]}}));
  for (const bad of [{condition:()=>1},{action:()=>true},{action:()=>Promise.resolve('success')}]) {
    const policy = createBehaviorTree(bad);
    assert.throws(()=>policy.step(policy.start()));
  }
});
