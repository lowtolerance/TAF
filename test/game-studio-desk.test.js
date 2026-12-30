import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDesk,clips,tools,shortcuts,inks,buses} from '../examples/game-studio/desk.js';
import {readProject} from '@lowtolerance/taf/game/studio';

function press(d,...keys) {
  for (const key of keys) d.key(key);
}

test('every tool is reachable by keyboard, with one scene shared by tier changes',()=>{
  const d=createDesk();
  assert.equal(d.slot,0);
  assert.equal(d.play,false);
  const before=d.state;
  for (let i=0;i<tools.length;i++) {
    d.key(shortcuts[i]);
    assert.equal(d.title,tools[i]);
    d.key('tab');
    assert.equal(d.title,tools[(i+1)%tools.length]);
    d.key('backtab');
    assert.equal(d.title,tools[i]);
  }
  press(d,'1','v');
  assert.equal(d.compare,true);
  for (const slot of [1,2,3,0]) {
    d.key('t',3);
    assert.equal(d.slot,slot);
    assert.equal(d.compare,false);
  }
  d.key('t',0);
  d.key('v',0);
  assert.equal(d.slot,0);
  assert.equal(d.compare,false);
  d.key('v',3);
  d.key('3');
  assert.equal(d.compare,false);
  assert.strictEqual(d.state,before);
  assert.equal(d.editor.revision,0);
});

test('scene placement, pointer dragging, body dimensions and route overlays stay in sync',()=>{
  const d=createDesk();
  const original=d.project;
  d.point(12,3);
  assert.equal(d.entity.id,'warden');
  d.point(11,3,true);
  assert.equal(d.entity.x,11);
  assert.equal(d.body.x,11);
  press(d,'right','enter');
  assert.equal(d.body.x,12);
  d.point(9,4,true); // Solid island.
  assert.equal(d.entity.x,12);
  assert.match(d.notice,/spawn/i);
  press(d,'z','+');
  assert.equal(d.entity.speed,original.entities[0].speed+.5);
  press(d,'4','x','right');
  assert.equal(d.entity.shape,'circle');
  assert.equal(d.entity.radius,.35);
  press(d,'down','up');
  assert.equal(d.actor,0);
  press(d,'5','x','z','right');
  assert.equal(d.mesh,false);
  assert.equal(d.showBody,true);
  assert.equal(d.project.behavior.range,original.behavior.range+1);
  assert.equal(d.state.tick,0);
  d.key('c');
  assert.equal(d.title,'Brain');
  assert.deepEqual(d.sim.project,d.project);
});

test('tile strokes rebuild the mesh, reject blocked spawns and undo the gate as one change',()=>{
  const d=createDesk();
  const open=d.state.mesh.length;
  press(d,'2','-'); // Island brush.
  assert.equal(d.point(1,4),false);
  assert.equal(d.editor.revision,0);
  assert.equal(d.point(5,4),true);
  assert.equal(d.project.tiles[4][5],'#');
  assert.equal(d.state.mesh.length,open-1);
  assert.equal(d.state.tiles[4][5],'#');
  d.key('u');
  assert.equal(d.state.mesh.length,open);
  d.key('y');
  assert.equal(d.state.mesh.length,open-1);
  press(d,'c','-','right','x');
  assert.equal(d.project.tiles[4][5],'.');
  assert.equal(d.project.tiles[4][6],'O');
  assert.equal(d.state.tiles[4][14],'.');
  d.key('u');
  assert.equal(d.state.tiles[4][14],'O');
  assert.equal(d.state.tiles[4][6],'.');
});

test('asset browser opens the selected clip and bus, and frame copies take independent edits',()=>{
  const d=createDesk();
  press(d,'a','z','x');
  assert.equal(d.title,'Sprite');
  assert.equal(clips[d.sprite],'kite');
  const original=d.clip;
  d.key('d');
  assert.equal(d.frame,1);
  assert.deepEqual(d.clip.frames[1],original.frames[0]);
  d.point(0,7);
  assert.equal(d.clip.frames[1][7][0],inks[d.ink]);
  assert.deepEqual(d.clip.frames[0],original.frames[0]);
  press(d,'z','right','enter','+');
  assert.equal(d.clip.frames[1][7][1],inks[d.ink]);
  assert.equal(d.clip.period,original.period+1);
  press(d,'c','[',']','delete');
  assert.equal(d.frame,1);
  assert.equal(d.clip.frames.length,2);
  press(d,'delete','delete');
  assert.equal(d.clip.frames.length,1);
  assert.equal(d.frame,0);
  assert.match(d.notice,/animation/i);
  press(d,'a','z','z','x');
  assert.equal(d.title,'Mix');
  assert.equal(buses[d.bus],'engine');
});

test('behavior editing inserts, reorders and removes nodes without losing selection',()=>{
  const d=createDesk();
  press(d,'6','d');
  assert.deepEqual(d.project.behavior.nodes,['seek','idle','patrol']);
  assert.equal(d.node,1);
  press(d,'x','+','c');
  assert.deepEqual(d.project.behavior,{root:'sequence',nodes:['seek','patrol','near'],range:5});
  assert.equal(d.node,2);
  press(d,'delete','backspace','delete');
  assert.deepEqual(d.project.behavior.nodes,['seek']);
  assert.equal(d.node,0);
  assert.match(d.notice,/behavior/i);
  press(d,'u','u');
  assert.deepEqual(d.project.behavior.nodes,['seek','patrol','near']);
  press(d,'down','right');
  assert.deepEqual(d.sim.project.behavior.nodes,['seek','idle','near']);
  assert.equal(d.editor.canRedo,false);
});

test('FX, mixer and simulated peers affect the running frame and audible cues',()=>{
  const cues=[];
  const d=createDesk({audition:(bus,gain)=>{cues.push({bus,gain});return gain>0;}});
  press(d,'7','+','c','z','x');
  assert.equal(d.state.particles.length,4);
  assert.ok(d.state.particles.every(p=>p.color==='f' && p.life===8));
  assert.equal(cues[0].bus,'engine');
  press(d,'8','down','right','x');
  assert.deepEqual(cues.at(-1),{bus:'engine',gain:.21});
  press(d,'c','x');
  assert.equal(cues.at(-1).gain,0);
  press(d,'c','x');
  assert.equal(cues.at(-1).gain,.21);
  press(d,'9','z','c','n');
  assert.deepEqual(d.project.network,{enabled:true,lag:4,loss:15});
  assert.equal(d.state.network.sent,1);
  assert.equal(d.state.network.queued,1);
  d.key('x');
  assert.equal(d.state.bodies.some(b=>b.id==='wing'),false);
  d.key('u');
  assert.equal(d.state.bodies.some(b=>b.id==='wing'),true);
});

test('saved and in-memory checkpoints restore edits, and failed saves preserve the prior checkpoint',()=>{
  let exported;
  const d=createDesk({save:data=>{
    if (exported) throw Error('exclusive output already exists');
    exported=data;
  }});
  press(d,'+','s');
  assert.deepEqual(readProject(exported),d.project);
  press(d,'+','s');
  const modified=d.project;
  assert.match(d.notice,/failed/i);
  d.key('l');
  assert.deepEqual(d.project,readProject(exported));
  d.key('u');
  assert.deepEqual(d.project,modified);
  const memory=createDesk();
  press(memory,'+','s');
  const saved=memory.project;
  press(memory,'+','l');
  assert.deepEqual(memory.project,saved);
});

test('invalid or stale imports preserve the draft, frame, selection and game history',()=>{
  const d=createDesk();
  press(d,'6','z','+','n','n');
  const {state,project,node}=d;
  const revision=d.editor.revision;
  assert.equal(d.load('{'),false);
  assert.match(d.notice,/JSON/);
  assert.equal(d.load({...project,version:2}),false);
  assert.equal(d.load(d.export(),revision-1),false);
  assert.match(d.notice,/conflict/i);
  assert.strictEqual(d.state,state);
  assert.strictEqual(d.project,project);
  assert.equal(d.editor.revision,revision);
  assert.equal(d.node,node);
  assert.equal(d.sim.canRewind,true);
  const external=JSON.parse(d.export());
  external.behavior.nodes=['idle'];
  assert.equal(d.load(external,revision),true);
  assert.equal(d.node,0);
  assert.equal(d.state.tick,state.tick);
  assert.equal(d.sim.canRewind,false);
  assert.equal(d.state.intent,'idle');
});

test('frame stepping, rewind and replay are independent of edit undo and redo',()=>{
  const d=createDesk();
  press(d,'+','0','right','x');
  const second=d.state;
  assert.equal(second.tick,2);
  d.key('z');
  assert.equal(d.state.tick,1);
  d.key('c');
  assert.deepEqual(d.state,second);
  assert.equal(d.editor.revision,1);
  d.key('u');
  assert.equal(d.state.tick,2);
  assert.equal(d.sim.canRewind,false);
  assert.equal(d.editor.canRedo,true);
  press(d,'n','b','f');
  assert.equal(d.state.tick,3);
  assert.equal(d.editor.canRedo,true);
  press(d,'y','r');
  assert.equal(d.state.tick,0);
  assert.equal(d.entity.speed,4.5);
  for (let i=0;i<68;i++) d.key('n');
  assert.equal(d.stats.sim.length,60);
  assert.ok(Number.isFinite(Number(d.stats.cost('sim'))));
  assert.equal(d.stats.cost('draw'),'--');
});

test('loading a new costume or undoing a change opens the matching sprite clip',()=>{
  const source=JSON.parse(createDesk().export());
  source.entities[0].sprite='kite';
  const d=createDesk({project:source});
  d.key('3');
  assert.equal(clips[d.sprite],'kite');
  press(d,'1','c');
  assert.equal(d.entity.sprite,'wisp');
  press(d,'u','3');
  assert.equal(d.entity.sprite,'kite');
  assert.equal(clips[d.sprite],d.entity.sprite);
  press(d,'1','y','3');
  assert.equal(clips[d.sprite],d.entity.sprite);
  assert.equal(d.entity.sprite,'wisp');
});

test('the guide completes the starter course through regular inputs and surrenders to manual flight',()=>{
  const d=createDesk();
  d.key('g');
  for (let i=0;i<120 && d.play;i++) d.update();
  assert.equal(d.state.won,true);
  assert.equal(d.state.score,3);
  assert.equal(d.play,false);
  assert.equal(d.guide,false);
  assert.equal(d.editor.revision,0);
  d.key('b');
  assert.equal(d.state.won,false);
  d.key('f');
  assert.equal(d.state.won,true);
  d.key('g');
  d.update();
  d.key('right');
  assert.equal(d.guide,false);
  const x=d.body.x;
  for (let i=0;i<5;i++) d.update();
  assert.ok(Math.abs(d.body.x-x-1)<1e-6);
  d.key('?');
  assert.equal(d.play,false);
  const state=d.state;
  d.key('n');
  assert.equal(d.help,false);
  assert.strictEqual(d.state,state);
});
