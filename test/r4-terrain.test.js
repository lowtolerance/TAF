import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOCK, createPlayer, createVoxelViewport, createWorld, daylight, mine, place, step,
} from '@lowtolerance/taf/voxel';
import { paintCreatures, paintPeers } from '../examples/craft/hud.js';

const size={cols:41,rows:15,width:97,height:55};
const tiers=['ansi16','indexed256','truecolor','graphics'];

// Deliberately paint directly into the returned buffers. A later hit must
// erase a previous actor even when neither the terrain nor clock changed.
function overlay(frame,tier,peer,animal) {
  const dst=frame.pixels ? frame : {...frame,set(x,y,ch,fg,bg) {
    const i=y*frame.cols+x;
    frame.ch[i]=ch;
    frame.fg[i]=fg;
    frame.bg[i]=bg;
  }};
  if(peer) paintPeers(dst,tier,[{...peer,name:'Fern'}]);
  if(animal) paintCreatures(dst,tier,[{...animal,kind:'Mote'}]);
}

for(const tier of tiers) {
  test(tier+' cached terrain matches a fresh trace before and after moving labels',()=>{
    const world=createWorld(), p=createPlayer(world);
    const options={tier,...size};
    const view=createVoxelViewport({...options,reuseTerrain:true});
    const count=tier==='graphics' ? size.width*size.height : size.cols*size.rows*2;
    const bytes=count*(tier==='graphics' || tier==='truecolor' ? 10 : 2);
    let hits=0, misses=0;
    function check(reuse,time,x=.5) {
      const fresh=createVoxelViewport(options);
      const sky=time===undefined ? undefined : daylight(time);
      const actual=view.render(world,p,sky), expected=fresh.render(world,p,sky);
      assert.deepEqual(actual,expected);
      if(reuse) hits++; else misses++;
      assert.deepEqual(view.terrainStats,{hits,misses,bytes});
      assert.deepEqual(fresh.terrainStats,{hits:0,misses:1,bytes:0});
      const project=v=>[
        v.project(world,p,{x,y:12.6,z:5.4}),
        v.project(world,p,{x:-x,y:12.8,z:3.5}),
      ];
      const points=project(view);
      assert.deepEqual(points,project(fresh));
      overlay(actual,tier,...points);
      overlay(expected,tier,...points);
      assert.deepEqual(actual,expected);
      return points[0];
    }
    assert.equal(check(false,120),null); // hidden behind crystal
    assert.ok(check(true,120,2));         // moving into view
    assert.ok(check(true,120,-1));
    for(const t of [120.2,0,17.5,30,329.8,480,undefined]) check(true,t);
    assert.ok(world.set(-200,46,-200,BLOCK.LEAF));
    check(true,480);
    assert.equal(world.set(-200,46,-200,BLOCK.LEAF),false);
    check(true,480);
    assert.equal(mine(world,p).id,BLOCK.CRYSTAL);
    check(false,480);
    assert.ok(place(world,p,BLOCK.CRYSTAL));
    check(false,480);
    assert.ok(mine(world,p));
    assert.ok(world.set(-200,46,-200,BLOCK.AIR)); // near change, then a distant undo
    check(false,480);
    assert.ok(mine(world,p));
    assert.ok(check(false,480));
    assert.ok(world.set(0,13,2,BLOCK.WOOD)); // an empty ray now has an occluder
    assert.equal(check(false,480),null);
    assert.equal(check(true,480),null);
    assert.ok(world.set(0,13,2,BLOCK.AIR));
    assert.ok(check(false,480));
    for(const input of [{look:1},{turn:-1},{forward:1},{strafe:1},{jump:true}]) {
      step(world,p,input,.08);
      check(false,340);
      check(true,341);
    }
    Object.assign(p,{x:.5,y:5,z:-20.5,yaw:Math.PI/2,pitch:-.9});
    check(false,20);
    assert.ok(mine(world,p));
    check(false,20);
    check(true,21);
  });

  test(tier+' invalidates a visible contact shadow when its caster is offscreen',()=>{
    const world=createWorld(), p=createPlayer(world);
    const options={tier,...size};
    const view=createVoxelViewport({...options,reuseTerrain:true});
    p.pitch=-1.46;
    const before=structuredClone(view.render(world,p));
    assert.equal(view.project(world,p,{x:.5,y:13.5,z:2.5}),null);
    assert.ok(world.set(0,13,2,BLOCK.WOOD));
    const after=view.render(world,p);
    assert.notDeepEqual(after,before);
    assert.deepEqual(after,createVoxelViewport(options).render(world,p));
    assert.ok(world.set(0,13,2,BLOCK.AIR));
    assert.deepEqual(view.render(world,p),before);
    assert.equal(view.terrainStats.misses,3);
  });
}

test('cache keys isolate seats, dimensions, worlds and custom readers',()=>{
  const world=createWorld(), other=createWorld(81), p=createPlayer(world);
  const a=createVoxelViewport({reuseTerrain:true}), b=createVoxelViewport({...size,reuseTerrain:true});
  const frame=a.render(world,p), snapshot=structuredClone(frame);
  b.render(world,p).ch.fill('!');
  assert.deepEqual(frame,snapshot);
  assert.deepEqual(a.render(world,p),snapshot);
  assert.deepEqual(b.render(world,p),createVoxelViewport(size).render(world,p));
  assert.equal(a.terrainStats.hits,1);
  assert.equal(b.terrainStats.hits,1);
  assert.deepEqual(a.render(other,p),createVoxelViewport().render(other,p));
  assert.equal(a.terrainStats.misses,2);

  const wrapper={...world};
  assert.equal(wrapper.lastEdit(),undefined);
  a.render(wrapper,p);
  assert.ok(world.set(0,13,2,BLOCK.WOOD));
  assert.notDeepEqual(a.render(wrapper,p),snapshot);
  delete wrapper.lastEdit;
  a.render(wrapper,p);
  a.render(wrapper,p);
  assert.equal(a.terrainStats.hits,1);
  assert.equal(a.terrainStats.misses,6);
});
