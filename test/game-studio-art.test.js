import test from 'node:test';
import assert from 'node:assert/strict';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {createRenderer2D} from '@lowtolerance/taf/2d';
import {createEditor,starterProject} from '../src/game/studio-project.js';
import {createSimulation} from '../src/game/studio-sim.js';
import {cells,bitmap,palette,size} from '../examples/game-studio/art.js';

const textTiers=['ansi16','indexed256','truecolor'];
const all=[...textTiers,'graphics'];
const paint=(sim,tier,overlay={})=>tier==='graphics'?
  bitmap(sim.project,sim.frame,overlay).pixels:
  cells(sim.project,sim.frame,tier,80,20,overlay).snapshot();

test('Skyglass keeps the pilot, warden and gate legible at compact and odd sizes in CP437',()=>{
  const project=starterProject(),frame=createSimulation(project).frame,caps=makeCaps('ansi');
  for (const [w,h] of [[32,8],[40,8],[57,14],[60,16],[80,20],[96,25]]) {
    const screen=cells(project,frame,'ansi16',w,h);
    assert.equal(screen.ch.length,w*h);
    assert.ok(screen.coverage.every(a=>a===255));
    const glyphs=screen.ch.join('');
    assert.match(glyphs,/^[▀▄█░▒]+$/u);
    assert.match(glyphs,/[░▒]/u);
    assert.equal(caps.decode(caps.encode(glyphs)),glyphs);
    assert.ok(screen.fg.every(c=>c>=0 && c<16));
    assert.ok(screen.bg.every(c=>c>=0 && c<8));
    assert.ok(new Set([...screen.fg,...screen.bg]).size>=13);
    const ink=(color,x,y)=>screen.fg.some((c,i)=>c===color &&
      Math.abs(i%w-w*(x+.5)/16)<w*.095 && Math.abs(Math.floor(i/w)-h*(y+.5)/9)<3);
    assert.ok(ink(14,1,4),'pilot canopy at '+w);
    assert.ok(ink(9,12,3),'warden at '+w);
    assert.ok(ink(14,14,4),'gate at '+w);
  }
});

test('Skyglass uses authored inks in richer tiers and supports a reusable RGB565 target',()=>{
  const project=starterProject(),frame=createSimulation(project).frame;
  for (const tier of textTiers) {
    const screen=cells(project,frame,tier,80,20);
    const colors=new Set([...screen.fg,...screen.bg]);
    const index=textTiers.indexOf(tier);
    for (const c of ['a','b','e','9']) {
      const ink=palette[c][index];
      assert.ok(colors.has(index===2?ink|0x1000000:ink),tier+' '+c);
    }
  }
  const renderer=createRenderer2D(size);
  const pixels=bitmap(project,frame,{},renderer).pixels;
  assert.equal(pixels.length,size.width*size.height);
  assert.ok(new Set(pixels).size>100);
  const snapshot=pixels.slice();
  assert.equal(bitmap(project,frame,{nav:true},renderer).pixels,pixels);
  assert.notDeepEqual(snapshot,pixels);
  assert.deepEqual(snapshot,bitmap(project,frame,{},renderer).pixels);
});

test('Studio paint, pose and collider edits propagate to all four renderers',()=>{
  const editor=createEditor(),sim=createSimulation(editor.project);
  function change(fn,overlay) {
    const before=all.map(tier=>paint(sim,tier,overlay));
    fn();
    sim.reload(editor.project);
    for (const [i,tier] of all.entries()) assert.notDeepEqual(paint(sim,tier,overlay),before[i],tier);
  }
  change(()=>editor.paint(0,0,'#'));
  change(()=>editor.pixel('ship',0,7,3,'1'));
  change(()=>editor.edit(d=>{d.entities[0].shape='circle';d.entities[0].radius=.45;}),{collision:true});
  change(()=>editor.edit(d=>{d.network.enabled=false;}));
});

test('Studio overlays never step the simulation and reduced motion freezes decorative animation',()=>{
  const project=starterProject(),sim=createSimulation(project),f=sim.frame;
  for (const tier of all) {
    const base=paint(sim,tier);
    for (const overlay of [{selected:'pilot'},{cursor:{x:15,y:8}},{nav:true},{path:true},{collision:true}])
      assert.notDeepEqual(base,paint(sim,tier,overlay),tier);
    const later={project,frame:{...f,tick:15,particles:[{x:5,y:6,color:'e'}],
      bodies:f.bodies.map(b=>({...b,frame:1}))}};
    assert.notDeepEqual(base,paint(later,tier));
    assert.deepEqual(paint(sim,tier,{reduced:true}),paint(later,tier,{reduced:true}));
    assert.equal(f,sim.frame);
  }
});

test('Skyglass brush leaves the cockpit visible and the mesh follows live faces',()=>{
  const project=starterProject(),frame=createSimulation(project).frame;
  const cursor={x:1,y:4};
  for (const [w,h] of [[20,3],[32,8],[40,18],[58,19],[80,20]]) {
    const scene=cells(project,frame,'ansi16',w,h,{cursor,selected:'pilot'});
    assert.ok(scene.fg.some((c,i)=>c===14 && i%w<.2*w),'pilot at '+w);
    const mesh=f=>cells(project,f,'ansi16',w,h,{nav:true}).snapshot();
    const base=mesh(frame);
    assert.notDeepEqual(base,mesh({...frame,path:[]}));
    if (w>=32) assert.notDeepEqual(base,mesh({...frame,triangles:[]}));
  }
});
