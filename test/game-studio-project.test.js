import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createEditor,starterProject,readProject,writeProject} from '../src/game/studio-project.js';

const draft=()=>JSON.parse(writeProject(starterProject()));

test('Skyglass round trips as inert JSON with separate animation frames and independent sessions',()=>{
  const original=starterProject();
  assert.deepEqual(readProject(writeProject(original)),original);
  assert.deepEqual(readProject(original),original);
  assert.notEqual(readProject(original),original);
  assert.equal(original.tiles.join('').split('*').length,4);
  for (const {frames} of Object.values(original.sprites)) {
    assert.ok(Object.isFrozen(frames[0]));
    assert.notDeepEqual(frames[0],frames[1]);
    assert.ok(new Set(frames[0].join('')).size>=7);
  }
  const source=draft(),editor=createEditor(source),other=createEditor(source);
  source.entities[0].speed=6;
  assert.throws(()=>{editor.project.sprites.wisp.frames[1][0]='..........';},TypeError);
  assert.throws(()=>editor.project.entities.pop(),TypeError);
  editor.edit(d=>{ d.behavior.nodes.reverse(); });
  assert.deepEqual(other.project,original);
  assert.equal(editor.project.entities[0].speed,4);
  assert.notDeepEqual(editor.project.behavior.nodes,other.project.behavior.nodes);
});

test('a compound scene edit is atomic and detached even when the caller retains a draft',()=>{
  const editor=createEditor();
  let saved;
  assert.equal(editor.edit(d=>{
    saved=d;
    d.name='Aurora';
    d.entities[0].shape='circle';
    d.entities[0].radius=.45;
    d.entities[1].sprite='ship';
    d.sprites.ship.period=1;
    d.sprites.ship.frames.push([...d.sprites.ship.frames[0]]);
    d.behavior={root:'sequence',nodes:['near','seek','idle'],range:8};
    d.particles={count:8,life:24,color:'f'};
    d.mix.master=0;
    d.network={enabled:true,lag:12,loss:100};
  }),true);
  assert.deepEqual(editor.project,saved);
  saved.sprites.ship.frames[2][0]='..........';
  assert.notEqual(editor.project.sprites.ship.frames[2][0],saved.sprites.ship.frames[2][0]);
  const after=editor.project;
  assert.equal(editor.revision,1);
  assert.equal(editor.undo(),true);
  assert.deepEqual(editor.project,starterProject());
  assert.equal(editor.redo(),true);
  assert.strictEqual(editor.project,after);
  assert.equal(editor.revision,3);
});

test('painting moves the only gate and rejects spawn obstruction or erasing the exit',()=>{
  const editor=createEditor();
  assert.equal(editor.paint(14,4,'O'),false);
  assert.equal(editor.paint(4,4,'O'),true);
  assert.equal(editor.project.tiles[4][4],'O');
  assert.equal(editor.project.tiles[4][14],'.');
  for (const args of [[4,4,'.'],[4,4,'#'],[12,3,'#'],[2,6,'#'],[1,4,'#'],
    [16,0,'*'],[0,-1,'.'],[.5,2,'*'],[0,0,''],[0,0,'oo']]) {
    assert.throws(()=>editor.paint(...args));
  }
  assert.equal(editor.revision,1);
  editor.undo();
  assert.equal(editor.project.tiles[4][4],'*');
  assert.equal(editor.project.tiles[4][14],'O');
  assert.equal(editor.paint(15,8,'#'),true);
  assert.equal(editor.canRedo,false);
  assert.equal(editor.paint(15,8,'.'),true);
});

test('the pixel brush edits one 10 × 8 frame including fully black ink and transparency',()=>{
  const editor=createEditor();
  const original=editor.project.sprites.ship;
  assert.equal(editor.pixel('ship',0,9,7,'0'),true);
  assert.equal(editor.pixel('ship',0,9,7,'0'),false);
  assert.equal(editor.project.sprites.ship.frames[0][7][9],'0');
  assert.deepEqual(editor.project.sprites.ship.frames[1],original.frames[1]);
  assert.equal(editor.pixel('ship',0,9,7,'.'),true);
  assert.deepEqual(editor.project.sprites.ship,original);
  for (const args of [['kite',2,0,0,'f'],['ship',-1,0,0,'f'],['kite',1,10,0,'b'],
    ['wisp',1,0,8,'a'],['ship',0,1,1,'ff'],['ship',0,1,1,'X'],['constructor',0,0,0,'.']])
    assert.throws(()=>editor.pixel(...args));
  assert.equal(editor.revision,2);
});

test('failed, nested and no-op edits preserve revision, document and redo branch',()=>{
  const e=createEditor();
  e.paint(0,0,'*');
  e.undo();
  const {project,revision}=e;
  assert.equal(e.edit(()=>{}),false);
  assert.equal(e.load(Object.fromEntries(Object.entries(project).reverse()),revision),false);
  assert.throws(()=>e.edit(d=>{d.name='partial'; throw Error('cancel');}),/cancel/);
  assert.throws(()=>e.edit(d=>{d.name='partial';d.mix.master=101;}),/volume/);
  assert.throws(()=>e.edit(()=>e.redo()),/in progress/);
  assert.throws(()=>e.edit(()=>e.paint(5,3,'*')),/in progress/);
  assert.throws(()=>e.edit(async d=>{d.name='late';}),/synchronous/);
  assert.equal(e.revision,revision);
  assert.strictEqual(e.project,project);
  assert.equal(e.canRedo,true);
  assert.equal(e.redo(),true);
  assert.equal(e.project.tiles[0][0],'*');
});

test('load validates before commit and detects stale revisions across undo and redo',()=>{
  const e=createEditor(),external=draft();
  external.name='Summer';
  const baseline=e.revision;
  e.paint(0,0,'*');
  e.undo();
  assert.throws(()=>e.load(external,baseline),/revision conflict/);
  assert.throws(()=>e.load('{',baseline),/revision conflict/);
  assert.throws(()=>e.load('{',e.revision),SyntaxError);
  assert.equal(e.revision,2);
  assert.equal(e.canRedo,true);
  assert.equal(e.load(writeProject(external),e.revision),true);
  assert.equal(e.canRedo,false);
  assert.equal(e.project.name,'Summer');
  assert.equal(e.undo(),true);
  assert.equal(e.project.name,'Skyglass');
  const old=e.revision;
  e.redo();
  assert.throws(()=>e.load(external,old),/revision conflict/);
});

test('undo history holds only the newest 64 changes and redo does not duplicate entries',()=>{
  const e=createEditor();
  for (let i=1;i<=70;i++) e.edit(d=>d.name='scene '+i);
  for (let i=0;i<64;i++) assert.equal(e.undo(),true);
  assert.equal(e.undo(),false);
  assert.equal(e.canUndo,false);
  assert.equal(e.project.name,'scene 6');
  for (let i=0;i<64;i++) assert.equal(e.redo(),true);
  assert.equal(e.redo(),false);
  assert.equal(e.canRedo,false);
  assert.equal(e.project.name,'scene 70');
  assert.equal(e.revision,198);
});

test('malformed maps, sprite data, roles and tuning never become live project data',()=>{
  const e=createEditor(),original=e.project;
  for (const mutate of [
    d=>d.version=2,d=>d.external=true,d=>d.name='   ',d=>d.name='A\x1b[2J',
    d=>d.tiles.pop(),d=>d.tiles[0]='X'.repeat(16),d=>d.tiles[0]='O'.repeat(16),
    d=>d.entities.reverse(),d=>d.entities[2].x=16,d=>d.entities[0].sprite='missing',
    d=>Object.assign(d.entities[1],{x:1,y:4}),d=>d.entities[0].radius=.5,
    d=>d.entities[1].speed=0,d=>d.entities[1].shape='triangle',d=>d.entities[2].extra=2,
    d=>delete d.sprites.kite,d=>d.sprites.kite.period=13,d=>d.sprites.kite.frames=[],
    d=>d.sprites.ship.frames[0][0]='x'.repeat(10),d=>d.sprites.wisp.frames[0].pop(),
    d=>d.behavior.root='idle',d=>d.behavior.range=17,d=>d.behavior.nodes=['fetch'],
    d=>d.behavior.nodes=Array(7).fill('near'),d=>d.particles.count=9,
    d=>d.particles.life=0,d=>d.particles.color='.',d=>d.mix.master=NaN,d=>d.mix.engine=-1,
    d=>d.network.loss=100.5,d=>d.network.lag=13,d=>d.network.enabled=1,
  ]) {
    const input=draft();
    mutate(input);
    assert.throws(()=>e.load(input),TypeError,mutate.toString());
    assert.strictEqual(e.project,original);
    assert.equal(e.revision,0);
  }
});

test('loading and exporting reject accessors, executable hooks, oversized or cyclic documents',()=>{
  let ran=0;
  const getter=draft(),hook=draft(),cycle=draft();
  Object.defineProperty(getter.entities[0],'x',{enumerable:true,get(){ ran++; return 2; }});
  hook.toJSON=()=>{ran++;return null;};
  cycle.self=cycle;
  for (const bad of [getter,hook,cycle,' '.repeat(262145),'{"__proto__":{}}',null,undefined]) {
    assert.throws(()=>readProject(bad));
    assert.throws(()=>writeProject(bad));
  }
  assert.equal(ran,0);
});
