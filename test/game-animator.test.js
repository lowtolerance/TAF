import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhysicsWorld} from '@lowtolerance/taf/physics';
import {createPhysicsController,createAnimator,createWorld,createRig,loadGameAssets,packGameAssets} from '@lowtolerance/taf/game';

const zero={x:0,y:0,z:0};
function courier() {
  return createAnimator({
    initial:'idle',fadeTicks:4,rest:{knee:.1},
    clips:{
      idle:{frames:[{sprite:'stand',ticks:8}]},
      run:{frames:[
        {sprite:'left',ticks:2,pose:{hip:1},event:'foot',root:{x:4}},
        {sprite:'right',ticks:2,pose:{hip:-1},event:'foot',root:{x:4}},
      ],events:[{tick:0,name:'dust'},{tick:1,name:'lift'}]},
      dash:{loop:false,next:'run',frames:[
        {sprite:'dash',ticks:3,pose:{hip:1.5,knee:.6},event:'launch',root:{x:9,y:3,z:-6}},
      ]},
      rest:{loop:false,frames:[{ticks:2,event:'sit',pose:{knee:2},root:{y:1}}]},
    },
  });
}

test('ANSI 16 first and G3 sprite animation with the same pose clock on every tier',()=>{
  const assets=loadGameAssets(packGameAssets({version:1,
    sprites:{l:{glyph:'L',fg:11},r:{glyph:'R',fg:14}},
    animations:{stride:{frames:[{ticks:2,sprite:'l'},{ticks:2,sprite:'r'}]}},
  }));
  const anim=createAnimator({initial:'walk',assets,clips:{
    walk:{animation:'stride',frames:[{ticks:2,pose:{hip:0}},{ticks:2,pose:{hip:1}}]},
  }});
  let state=anim.start();
  assert.equal(assets.cell(anim.sample(state).sprite).glyph,'L');
  for (const [glyph,angle] of [['L',0],['L',.5],['R',1],['R',.5],['L',0]]) {
    const step=anim.step(state);
    state=step.state;
    assert.equal(step.pose.hip,angle);
    for (const tier of ['ansi16','indexed256','truecolor','graphics']) {
      assert.equal(assets.cell(step.sprite,tier).glyph,glyph);
      assert.equal(assets.sprite(step.sprite,tier).width,1);
      assert.equal(anim.sample(state).sprite,step.sprite);
    }
  }
});

test('skipping draws retains root displacement and all events exactly once across loops',()=>{
  const anim=courier();
  const start=anim.start();
  const run=anim.step(start,{clip:'run',ticks:5});
  assert.deepEqual(run.events.map(e=>[e.tick,e.name]),[
    [0,'foot'],[0,'dust'],[1,'lift'],[2,'foot'],[4,'foot'],[4,'dust'],
  ]);
  assert.deepEqual(run.root,{x:10,y:0,z:0});
  assert.equal(run.state.elapsed,5);
  assert.equal(run.state.tick,5);
  assert.deepEqual(start,anim.start());
  assert.deepEqual(anim.step(run.state,{clip:'run'}).events,[{name:'lift',clip:'run',tick:5}]);
  const restarted=anim.step(run.state,{restart:true});
  assert.equal(restarted.state.elapsed,1);
  assert.deepEqual(restarted.events.map(e=>e.name),['foot','dust']);
});

test('interruption fades from the last mixed pose and survives G1 save and restore',()=>{
  const anim=courier(), world=createWorld();
  const first=anim.step(anim.start(),{clip:'run'});
  assert.equal(first.weight,.25);
  assert.equal(first.sprite,'stand');
  assert.equal(first.targetSprite,'left');
  assert.equal(first.pose.hip,.25);
  const dash=anim.step(first.state,{clip:'dash'});
  assert.equal(dash.sourceSprite,'stand');
  assert.equal(dash.weight,1/3);
  assert.ok(Math.abs(dash.pose.hip-(.25+1.25/3))<1e-12);
  assert.equal(dash.events.length,1);
  assert.deepEqual(dash.root,{x:3,y:1,z:-2});
  const id=world.spawn({cursor:dash.state});
  const save=JSON.parse(JSON.stringify(world.snapshot()));
  const expected=anim.step(dash.state,{ticks:9});
  world.restore(save);
  const restored=world.get(id,'cursor');
  assert.deepEqual(anim.step(restored,{ticks:9}),expected);
  assert.deepEqual(expected.events[0],{name:'foot',clip:'run',tick:4});
  assert.deepEqual(expected.root,{x:20,y:2,z:-4});
  const view=anim.sample(restored);
  view.pose.knee=0;
  assert.deepEqual(anim.sample(restored).pose,dash.pose);
});

test('one-shot returns on the following tick or holds without repeating motion and markers',()=>{
  const anim=courier();
  const dash=anim.step(anim.start(),{clip:'dash',ticks:3});
  assert.equal(dash.finished,true);
  assert.equal(dash.sprite,'dash');
  assert.equal(dash.state.fade,null);
  const run=anim.step(dash.state);
  assert.equal(run.clip,'run');
  assert.equal(run.finished,false);
  assert.equal(run.sourceSprite,'dash');
  const hold=anim.step(dash.state,{clip:'rest',ticks:20});
  assert.equal(hold.clip,'rest');
  assert.equal(hold.events.length,1);
  assert.deepEqual(hold.root,{x:0,y:1,z:0});
  assert.deepEqual(hold.pose,{knee:2,hip:0});
  const more=anim.step(hold.state);
  assert.deepEqual(more.root,zero);
  assert.deepEqual(more.events,[]);
  assert.equal(more.state.tick,24);
  assert.equal(more.state.elapsed,2);
});

test('sparse keys use rest angles, shortest rotation crosses pi and drives the planar rig',()=>{
  const degrees=Math.PI/180;
  const frames=[{ticks:2,pose:{arm:170*degrees}},{ticks:2,pose:{arm:-170*degrees}}];
  const anim=createAnimator({initial:'turn',clips:{turn:{frames}},rest:{hand:.25}});
  frames[1].pose.arm=0;
  frames[1].ticks=75;
  const step=anim.step(anim.start(),{ticks:2});
  const rig=createRig({bones:[{name:'arm',length:4},{name:'hand',length:1,parent:'arm'}]});
  const pose=rig.forward(step.pose);
  assert.ok(Math.abs(pose.arm.endX+4)<1e-10);
  assert.ok(Math.abs(pose.arm.endY)<1e-10);
  assert.equal(step.pose.hand,.25);
});

test('batched ticks match single updates with repeated transitions and mid-blend restores',()=>{
  const anim=courier();
  let state=anim.start();
  for (let i=0;i<128;i++) {
    const command={clip:['idle','run','dash','rest'][i%4],fadeTicks:i%8,restart:i%3===0};
    const ticks=1+i%17;
    const batch=anim.step(state,{...command,ticks});
    const expected=[],root={...zero};
    for (let j=0;j<ticks;j++) {
      const tick=anim.step(JSON.parse(JSON.stringify(state)),j===0 ? command : {});
      state=tick.state;
      expected.push(...tick.events);
      for (const axis of ['x','y','z']) root[axis]+=tick.root[axis];
    }
    assert.deepEqual(state,batch.state);
    assert.deepEqual(expected,batch.events);
    assert.deepEqual(root,batch.root);
  }
});

test('reject invalid definitions, impossible saved blends and excessive catch-up before mutation',()=>{
  const anim=courier(), start=anim.start();
  for (const frame of [{ticks:0},{ticks:3.5},{ticks:1,pose:{arm:Infinity}},
    {ticks:2,root:{x:NaN}},{ticks:3,event:''},{ticks:1,pose:{constructor:0}}]) {
    assert.throws(()=>createAnimator({initial:'a',clips:{a:{frames:[frame]}}}));
  }
  const frames=[{ticks:1}];
  for (const def of [{frames,next:'a'},{frames,next:'missing',loop:false},
    {frames,events:[{tick:1,name:'late'}]},{frames,animation:'missing'},{frames:[]},
    {frames,events:Array(17).fill({tick:0,name:'repeat'})}]) {
    assert.throws(()=>createAnimator({initial:'a',clips:{a:def}}));
  }
  for (const patch of [{tick:-1},{elapsed:2},{version:2},{clip:'missing'},
    {tick:3,elapsed:3,clip:'rest'},{tick:1,elapsed:1,fade:{duration:2,sprite:null,pose:{arm:1}}}]) {
    assert.throws(()=>anim.sample({...start,...patch}));
  }
  for (const options of [{ticks:4097},{ticks:-1},{fadeTicks:-1},{clip:'other'},{restart:1}])
    assert.throws(()=>anim.step(start,options));
  assert.throws(()=>anim.step({...start,tick:Number.MAX_SAFE_INTEGER}));
  assert.deepEqual(start,anim.start());
});

for (const dimensions of [2,3]) test(dimensions+'D root motion drives a real character and respects a wall',async t=>{
  // Isolate horizontal extraction and the wall from floor contact correction.
  const v=(x,y,z)=>[x,y,z].slice(0,dimensions);
  const physics=await createPhysicsWorld({dimensions,tickRate:60,gravity:v(0,0,0)});
  physics.box({type:'fixed',position:v(1.5,1,0),size:v(.5,3,10)});
  const actor=createPhysicsController(physics,{position:v(0,.91,0)});
  t.after(()=>{ actor.free(); physics.free(); });
  const anim=createAnimator({initial:'walk',clips:{
    walk:{frames:[{ticks:10,root:{x:.5,y:1,z:.1},event:'stride'}]},
  }});
  let state=anim.start(), strides=0;
  for (let i=0;i<40;i++) {
    const step=anim.step(state);
    state=step.state;
    strides+=step.events.length;
    actor.queue({root:step.root});
    physics.step();
    const resolved=actor.sync();
    assert.equal(resolved.tick,state.tick);
    if (i===9) assert.ok(Math.abs(resolved.x-.5)<.02);
  }
  assert.equal(strides,4);
  assert.ok(actor.state.x>.88 && actor.state.x<.96);
  assert.ok(Math.abs(actor.state.y-.9)<.04);
  assert.ok(Math.abs(actor.state.z-(dimensions===3 ? .4 : 0))<.04);
});
