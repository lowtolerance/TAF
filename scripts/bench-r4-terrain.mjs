// One headless Craft seat. Time the viewport, projection, surface copy and
// foreground together. Exclude simulation, assertions, hashing and transport.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createSurface} from '@lowtolerance/taf';
import {
  BLOCK,createPlayer,createVoxelViewport,createWorld,daylight,mine,step,target,
} from '@lowtolerance/taf/voxel';
import {paintCreatures,paintHUD,paintPeers} from '../examples/craft/hud.js';

const tiers=['ansi16','indexed256','truecolor','graphics'];
const cols=80, rows=25, width=320, height=180;
const times=[120,120.2,120.4,120.6,120.8,121,121.2,121.4,121.6,121.8,122,122.2,
  122.4,180,180,180,180,300,317,330,350,480,0,30];

function seat(tier,reuseTerrain,world=createWorld()) {
  return {
    tier,world,player:createPlayer(world),samples:[],
    view:createVoxelViewport({tier,cols,rows,width,height,reuseTerrain}),
    surface:tier==='graphics' ? null : createSurface(cols,rows),
  };
}

function advance({world,player},i) {
  if(i===3) assert.ok(world.set(-200,46,-200,BLOCK.LEAF));
  if(i===5) assert.equal(mine(world,player)?.id,BLOCK.CRYSTAL);
  if(i===7) assert.equal(mine(world,player)?.id,BLOCK.STONE);
  // The same block occludes an approaching peer, then casts a contact
  // shadow from outside the frame when looking down at the shelf.
  if(i===9 || i===14) assert.ok(world.set(0,13,2,BLOCK.WOOD));
  if(i===11 || i===16) assert.ok(world.set(0,13,2,BLOCK.AIR));
  if(i===13 || i===18)
    for(let n=0;n<3;n++) step(world,player,{look:i===13 ? -1 : 1},.7/3);
  if(i===19) step(world,player,{forward:1,turn:1},.12);
  if(i===21) step(world,player,{strafe:-1,look:.5},.16);
  if(i===23) assert.ok(world.set(-200,46,-200,BLOCK.AIR));
  return {
    sky:daylight(times[i]),
    peer:{x:i>=7 && i<=11 ? .5 : .5+(i%5)*.52,y:12.6,z:5.4},
    animal:{x:-1+(i%7)*.16,y:12.8,z:3.8},
  };
}

function compose({world,player,tier,view,surface},scene,{sky,peer,animal}) {
  const frame=surface??scene;
  if(surface) for(let i=0;i<scene.ch.length;i++)
    frame.set(i%cols,Math.floor(i/cols),scene.ch[i],scene.fg[i],scene.bg[i]);
  const other=view.project(world,player,peer), creature=view.project(world,player,animal);
  const markers=[];
  if(other) markers.push({...other,name:'Fern'});
  if(creature) markers.push({...creature,kind:'Mote',hp:1});
  for(const marker of markers.sort((a,b)=>b.depth-a.depth)) {
    if(marker.kind) paintCreatures(frame,tier,[marker]);
    else paintPeers(frame,tier,[marker]);
  }
  paintHUD(frame,tier,{player,sky,hit:target(world,player),selected:BLOCK.MOSS,
    survival:{health:10,food:9,rations:2},inventory:{[BLOCK.MOSS]:4},online:2});
  return frame;
}

function pixels(frame) {
  return frame.pixels ? frame : frame.snapshot();
}

// Replay once without timers. Check geometry before the bitmap HUD overwrites
// it and check every composed cell/attribute or RGB565 sample separately.
function validate(tier) {
  const full=seat(tier,false), reuse=seat(tier,true);
  let shelf;
  for(let i=0;i<times.length;i++) {
    const a=advance(full,i), b=advance(reuse,i);
    const expected=full.view.render(full.world,full.player,a.sky);
    const actual=reuse.view.render(reuse.world,reuse.player,b.sky);
    assert.deepEqual(actual,expected,tier+' terrain '+i);
    if(i===13) shelf=structuredClone(actual);
    if(i===14) assert.notDeepEqual(actual,shelf);
    if(i===16) assert.deepEqual(actual,shelf);
    if(i===8 || i===10 || i===11)
      assert.equal(!!reuse.view.project(reuse.world,reuse.player,b.peer),i!==10);
    assert.deepEqual(pixels(compose(reuse,actual,b)),pixels(compose(full,expected,a)),tier+' overlay '+i);
  }
  assert.ok(reuse.view.terrainStats.hits && reuse.view.terrainStats.misses);
  // Keep the warmed chunk caches. Undo mining and start each timed route
  // with a fresh viewport so the first sample is a miss in both modes.
  for(const {world} of [full,reuse]) {
    assert.ok(world.set(0,12,4,BLOCK.CRYSTAL));
    assert.ok(world.set(0,12,5,BLOCK.STONE));
    assert.deepEqual([...world.changes()],[]);
  }
  return [full.world,reuse.world];
}

function summary({view,samples}) {
  samples.sort((a,b)=>a-b);
  const p=q=>Number(samples[Math.ceil(q*samples.length)-1].toFixed(3));
  return {p50ms:p(.5),p95ms:p(.95),...view.terrainStats};
}

function measure(tier,[a,b]) {
  const full=seat(tier,false,a), reuse=seat(tier,true,b);
  const digest=createHash('sha256');
  for(let i=0;i<times.length;i++) {
    // Alternate first mover. The two seats have independent worlds and
    // buffers so a cache miss cannot warm its counterpart's chunk cache.
    for(const s of i%2 ? [reuse,full] : [full,reuse]) {
      const tick=advance(s,i);
      const start=performance.now();
      const scene=s.view.render(s.world,s.player,tick.sky);
      s.frame=compose(s,scene,tick);
      s.samples.push(performance.now()-start);
    }
    const frame=pixels(reuse.frame);
    assert.deepEqual(frame,pixels(full.frame));
    if(frame.pixels) digest.update(frame.pixels);
    else digest.update(JSON.stringify(frame.ch)).update(frame.fg).update(frame.bg).update(frame.at);
  }
  const outcome=s=>[s.player,[...s.world.changes()],target(s.world,s.player)];
  assert.deepEqual(outcome(full),outcome(reuse));
  digest.update(JSON.stringify(outcome(reuse)));
  return {tier,size:tier==='graphics' ? width+'x'+height : cols+'x'+rows,
    full:summary(full),reuse:summary(reuse),sha256:digest.digest('hex')};
}

const warm=tiers.map(validate);
const results=tiers.map((tier,i)=>measure(tier,warm[i]));
console.log(JSON.stringify({os:process.platform,node:process.version,frames:times.length,
  exactTerrain:true,exactOverlays:true,results}));
