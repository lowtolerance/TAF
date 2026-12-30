import test from 'node:test';
import assert from 'node:assert/strict';
import {createEditor,starterProject} from '../src/game/studio-project.js';
import {createSimulation} from '../src/game/studio-sim.js';

const game=edit=>{
  const editor=createEditor();
  if (edit) editor.edit(edit);
  return createSimulation(editor.project);
};
const drive=(s,n,input)=>{
  for (let i=0;i<n;i++) s.step(input);
  return s.frame;
};
const actor=(s,id='pilot')=>s.frame.bodies.find(body=>body.id===id);
const right={x:1};
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
const quiet=project=>{
  project.network.enabled=false;
  project.behavior.nodes=['idle'];
};

test('the unedited Skyglass scene is winnable and replays the entire flight',()=>{
  const s=game(),opening=s.frame;
  const frames=[opening],inputs={r:right,u:{y:-1},d:{y:1},'.':{}};
  const route='.'.repeat(10)+Array.from('rrrrrruurrrrdddrrru',k=>k.repeat(3)).join('');
  for (const key of route) {
    if (s.frame.won) break;
    frames.push(s.step(inputs[key]));
  }
  const win=s.frame;
  assert.equal(win.tick,66);
  assert.equal(win.won,true);
  assert.equal(win.score,3);
  assert.equal(win.tiles.join('').includes('*'),false);
  assert.equal(s.step(),win);
  assert.equal(opening.score,0);
  assert.equal(opening.tiles[4][4],'*');
  assert.equal(s.rewind(67),false);
  assert.equal(s.frame,win);
  assert.equal(s.rewind(66),true);
  assert.equal(s.frame,opening);
  assert.equal(s.canRewind,false);
  for (const expected of frames.slice(1)) {
    assert.ok(s.canReplay && s.replay());
    assert.deepEqual(s.frame,expected);
  }
  assert.equal(s.replay(),false);
  s.reset();
  assert.deepEqual(s.frame,opening);
  assert.equal(s.canRewind || s.canReplay,false);
});

test('waiting never loses the ship to autopilot or double-occupies pilot and wing',()=>{
  const s=game();
  const f=drive(s,100);
  assert.equal(f.grace,0);
  assert.equal(f.score,0);
  near(actor(s).x,1);
  near(actor(s).y,4);
  assert.ok(actor(s,'wing').x!==1 || actor(s,'wing').y!==4);
  assert.notEqual(actor(s,'warden').x,s.project.entities[2].x);
});

test('project and frame trees are isolated. Invalid input cannot trim the replay',()=>{
  const s=game(),other=game();
  const input={x:1};
  const result=s.step(input);
  input.x=-1;
  assert.equal(other.frame.tick,0);
  assert.throws(()=>{s.frame.bodies[0].x=99;},TypeError);
  assert.throws(()=>{s.frame.triangles[0][0].x=99;},TypeError);
  assert.throws(()=>{s.frame.particles[0].life=100;},TypeError);
  assert.ok(s.rewind());
  for (const value of [null,false,[],{x:NaN},{wingX:1.1},{y:'-1'},{typo:0}])
    assert.throws(()=>s.step(value));
  let ran=false;
  assert.throws(()=>s.step({get y(){ran=true;return 1;}}));
  assert.equal(ran,false);
  assert.throws(()=>s.rewind(0));
  assert.equal(s.frame.tick,0);
  assert.ok(s.replay());
  assert.deepEqual(s.frame,result);
  assert.ok(s.rewind());
  s.step({y:-1});
  assert.equal(s.canReplay,false);
  assert.ok(actor(s).y<4);
});

test('rewind storage stays bounded and unavailable seeks preserve history',()=>{
  const s=game(quiet);
  drive(s,191);
  assert.equal(s.rewind(181),false);
  assert.equal(s.rewind(180),true);
  assert.equal(s.frame.tick,11);
  assert.equal(s.canRewind,false);
  assert.equal(s.replay(),true);
  assert.equal(s.frame.tick,12);
});

test('the collider shape changes corner clearance, and a blocked axis can slide',()=>{
  for (const shape of ['circle','box']) {
    const s=game(p=>{
      quiet(p);
      Object.assign(p.entities[0],{shape,speed:6});
    });
    s.step({y:.5});
    drive(s,4,right);
    const r=shape==='box' ? .3 : Math.sqrt(.3**2-.25**2);
    near(actor(s).x,2.5-r);
    near(actor(s).y,4.25);
    assert.ok(s.frame.contacts.includes('pilot wall 3,5'));
    assert.ok(s.frame.sounds.some(e=>e.bus==='impact'));
    s.step({x:1,y:-1});
    assert.ok(actor(s).y<4.25);
    drive(s,25,{x:-1});
    near(actor(s).x,-.2);
    assert.ok(s.frame.contacts.includes('pilot edge'));
    near(actor(s).vx,0);
  }
});

test('the warden sensor catches even two small ships crossing between frames',()=>{
  const s=game(p=>{
    quiet(p);
    p.behavior.nodes=['seek'];
    Object.assign(p.entities[0],{shape:'circle',radius:.15,speed:6});
    Object.assign(p.entities[2],{x:2,y:4,radius:.15,speed:6});
  });
  s.step({x:.2});
  near(actor(s).x,1.1);
  near(actor(s,'warden').x,1.5);
  assert.equal(s.frame.grace,0);
  const impact=s.step(right);
  assert.ok(impact.contacts.includes('pilot warden'));
  near(actor(s).x,1);
  assert.equal(impact.grace,18);
  drive(s,18);
  assert.equal(s.frame.grace,0);
  assert.equal(s.step().grace,18);
});

test('path overlays follow edge-connected triangles and exclude blocked faces after a reload',()=>{
  const s=game(),start=s.frame;
  assert.equal(start.mesh.length,start.tiles.join('').replaceAll('#','').length);
  assert.equal(start.triangles.length,start.mesh.length*2);
  assert.equal(start.intent,'patrol');
  assert.ok(start.path.length>1);
  for (const [i,p] of start.path.entries()) {
    assert.notEqual(start.tiles[p.y][p.x],'#');
    const before=start.path[i-1];
    if (before) assert.equal(Math.abs(p.x-before.x)+Math.abs(p.y-before.y),1);
  }
  const e=createEditor(s.project);
  for (const [x,y] of [[11,3],[13,3],[12,2],[12,4]]) e.paint(x,y,'#');
  e.edit(p=>{p.behavior={root:'selector',nodes:['seek','idle'],range:16};});
  s.reload(e.project);
  assert.equal(s.frame.mesh.length,start.mesh.length-4);
  assert.equal(s.step().activeNode,1);
  assert.deepEqual(s.frame.path,[]);
  assert.equal(s.frame.intent,'idle');
  near(actor(s,'warden').x,12);
});

test('selector priority and sequence guards change actual decisions and movement',()=>{
  const e=createEditor(),s=createSimulation(e.project);
  assert.equal(s.step().activeNode,1);
  e.edit(p=>{p.behavior={root:'sequence',nodes:['near','seek','patrol'],range:1};});
  s.reload(e.project);
  const before=actor(s,'warden');
  assert.equal(s.step().activeNode,-1);
  near(actor(s,'warden').x,before.x);
  e.edit(p=>{p.behavior.range=16;});
  s.reload(e.project);
  assert.equal(s.step().intent,'seek');
  assert.ok(actor(s,'warden').x<before.x);
  drive(s,11);
  assert.equal(s.step().intent,'patrol');
  e.edit(p=>{p.behavior={root:'selector',nodes:['idle','seek'],range:16};});
  s.reload(e.project);
  assert.equal(s.step().activeNode,0);
  assert.equal(s.frame.intent,'idle');
});

test('wing inputs traverse the delay queue, loss and disabled peer paths',()=>{
  const s=game(p=>{p.network={enabled:true,lag:2,loss:50};});
  const cmd={wingX:1};
  drive(s,2,cmd);
  near(actor(s,'wing').x,2);
  s.step(cmd);
  near(actor(s,'wing').x,2.25);
  assert.deepEqual(s.frame.network,{sent:3,dropped:1,delivered:1,queued:1});
  const e=createEditor(s.project);
  e.edit(p=>{p.network.loss=100;});
  s.reload(e.project);
  drive(s,10,cmd);
  assert.deepEqual(s.frame.network,{sent:10,dropped:10,delivered:0,queued:0});
  near(actor(s,'wing').x,2.25);
  e.edit(p=>{p.network.enabled=false;});
  s.reload(e.project);
  assert.equal(s.frame.bodies.length,2);
  assert.equal(actor(s,'wing'),undefined);
  assert.equal(s.step().network.sent,0);
});

test('a peer can collect a shard for the team and emits a positional cue',()=>{
  const s=game(p=>{
    p.network={enabled:true,lag:0,loss:0};
    p.tiles[6]=p.tiles[6].slice(0,3)+'*'+p.tiles[6].slice(4);
  });
  const f=drive(s,2,{wingX:1});
  assert.equal(f.score,1);
  assert.equal(f.tiles[6][3],'.');
  assert.ok(f.sounds.some(c=>c.bus==='pickup' && c.pan>0 && c.gain>0));
  assert.equal(s.step({wingX:0}).score,1);
});

test('emitter lifetime, animation timing, thrust, volume and mute affect the same frame',()=>{
  const s=game(p=>{
    quiet(p);
    p.particles={count:3,color:'d',life:2};
    p.mix.master=80;
    p.mix.engine=50;
    p.sprites.ship.period=2;
  });
  const f=s.step({x:1,y:-1});
  near(Math.hypot(actor(s).vx,actor(s).vy),4);
  assert.equal(f.particles.length,3);
  assert.ok(f.particles.every(p=>p.life===2 && p.color==='d'));
  assert.equal(f.sounds[0].bus,'engine');
  near(f.sounds[0].gain,.4);
  assert.equal(f.bodies[0].frame,0);
  assert.equal(s.step().particles[0].life,1);
  assert.equal(actor(s).frame,1);
  assert.equal(s.step().particles.length,0);
  const e=createEditor(s.project);
  e.edit(p=>{p.mix.master=0;p.particles.count=0;});
  s.reload(e.project);
  assert.equal(s.step(right).sounds[0].gain,0);
  assert.equal(s.frame.particles.length,0);
});

test('hot reload preserves live position, collected shards and queued packets, or relocates unsafe bodies',()=>{
  const s=game(),e=createEditor();
  const live=drive(s,10,right);
  assert.equal(live.score,1);
  assert.throws(()=>s.reload({...s.project,tiles:[]}));
  assert.equal(s.frame,live);
  assert.ok(s.canRewind);
  s.reload(starterProject());
  s.reload(Object.fromEntries(Object.entries(s.project).reverse()));
  assert.equal(s.frame,live);
  e.edit(p=>{p.sprites.ship.period=4;});
  s.reload(e.project);
  assert.equal(s.frame.tick,10);
  assert.equal(s.frame.score,1);
  assert.deepEqual(s.frame.network,live.network);
  near(actor(s).x,live.bodies[0].x);
  assert.equal(s.canRewind,false);
  e.paint(4,4,'#');
  s.reload(e.project);
  assert.equal(s.frame.score,0);
  near(actor(s).x,1);
  e.paint(4,4,'*');
  s.reload(e.project);
  assert.equal(s.frame.tiles[4][4],'*');
  e.edit(p=>{p.entities[0].x=5;});
  s.reload(e.project);
  near(actor(s).x,5);
  assert.equal(s.frame.tick,10);
});
