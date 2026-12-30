import test from 'node:test';
import assert from 'node:assert/strict';
import {captureApp,assertAccessible,assertCleanCapture} from '@lowtolerance/taf/testing';
import {createLab} from '../examples/physics-lab/lab.js';
import lab,{createDisplay} from '../examples/physics-lab/app.js';
import {BLOCK} from '@lowtolerance/taf/voxel/world';
import {encodeCP437,decodeCP437} from '@lowtolerance/taf/term/cp437';

const samples=[0,45,100,142,157,165,240,330,410,450];
function checkFrame(frame,tier) {
  if(tier==='graphics') {
    assert.equal(frame.pixels.length,480*288);
    assert.ok(new Set(frame.pixels).size>50);
    return;
  }
  const text=frame.ch.join('');
  assert.match(text,/BREACH/);
  if(tier==='ansi16'){
    assert.equal(decodeCP437(encodeCP437(text)),text);
    assert.ok(frame.fg.every(n=>n<16) && frame.bg.every(n=>n<8));
  } else if(tier==='indexed256') {
    assert.ok(frame.fg.some(n=>n>15) && frame.fg.every(n=>n<256));
  } else assert.ok(frame.fg.some(n=>n>=0x1000000));
}

async function cross(dimension,tier) {
  const room=await createLab(), player=room.join();
  try {
    if(dimension===3) player.input('d');
    player.input('m');
    const {bay}=room, render=createDisplay();
    const runner=bay.runners.get(player), hero=runner.hero;
    const trace=[], surfaces=new Set();
    let boarded,first;
    for(let tick=0;tick<=450;tick++){
      // Wait on the landing, open a hole, board the ferry and walk through the wall.
      if(!(tick%8) && (tick>=8&&tick<=120 || tick>=216&&tick<=232 || tick>=360&&!runner.done))
        player.input('right');
      if(tick===151) player.input('f');
      player.update();
      if(hero.grounded) surfaces.add(bay.pieces.get(hero.support));
      if(tick===157) assert.equal(bay.shots.size,1);
      if(tick===165) {
        assert.ok(bay.flashes.length && bay.dug>0);
        assert.equal(bay.source.get(5,4,0),BLOCK.AIR);
        assert.ok([...bay.pieces.values()].includes('chip'));
      }
      if(tick===240) {
        assert.equal(hero.support,bay.platform);
        boarded=hero.body.position[0];
      }
      if(tick===330) {
        assert.equal(hero.support,bay.platform);
        assert.ok(hero.body.position[0]-boarded>2.5);
      }
      if(!samples.includes(tick)) continue;
      trace.push([hero.body.position,bay.hits,bay.dug,bay.platform.position]);
      const frame=render(room,player,tier,80,25);
      checkFrame(frame,tier);
      const data=frame.pixels??frame.fg;
      if(!tick) first=data.slice();
      if(tick===450) assert.notDeepEqual(data,first);
    }
    for(const name of ['step','ramp','landing','ferry']) assert.ok(surfaces.has(name),name);
    assert.ok(runner.done);
    assert.equal(bay.hits,1);
    assert.equal(bay.shots.size,0);
    assert.equal(bay.flashes.length,0);
    assert.equal(bay.pieces.size,8);
    assert.equal(bay.dug+bay.terrain.cells.length,dimension===3?96:16);
    return trace;
  } finally { player.leave(); room.free(); }
}

for(const dimension of [2,3]) test(dimension+'D Breach crosses from spawn to exit at all four tiers',async()=>{
  const reference=await cross(dimension,'ansi16');
  for(const tier of ['indexed256','truecolor','graphics']) {
    assert.deepEqual(await cross(dimension,tier),reference,tier);
  }
});

test('Lab keeps independent controls, reuses the same course and retires absent players',async()=>{
  const room=await createLab(), one=room.join(),two=room.join();
  try {
    one.input('m');
    const course=room.bay;
    one.input('p'); two.input('f');
    for(let i=0;i<5;i++) one.update();
    assert.equal(course.world.tick,0);
    one.input('n');
    assert.equal(course.shots.size,1);
    one.input('p'); two.input('up');two.input('right');
    for(let i=0;i<30;i++) one.update();
    const first=course.runners.get(one),second=course.runners.get(two);
    assert.equal(first.aim,0);
    assert.equal(second.aim,1);
    const height=first.hero.body.position[1];
    one.input(' ');
    for(let i=0;i<20;i++) one.update();
    assert.ok(first.hero.body.position[1]>height+1);
    two.input('m');one.leave();
    assert.equal(course.runners.size,1);
    assert.throws(()=>first.hero.body.position);
    two.input('m');
    assert.equal(room.bay,course);
    two.input('r'); two.update();
    assert.equal(course.shots.size,0);
    assert.equal(course.dug,0);
    assert.equal(course.terrain.cells.length,16);
    assert.equal(course.runners.size,1);
    assert.equal(course.elapsed,1);
  } finally {one.leave();two.leave();room.free();}
});

test('Breach controls are readable at 40x14, in plain mode and after a resize',async()=>{
  for(const plain of [false,true]){
    const report=await captureApp(lab,{profile:'ansi',inspect:true,plain,reducedMotion:true,timeoutMs:15000,
      steps:[{key:'m'},{key:'d'},{key:'p'},{key:'up'},{key:'f'},{key:'n'},{resize:[40,14]}]});
    assertCleanCapture(report);assertAccessible(report);
    assert.match(report.text,/Breach|BREACH/);
    assert.match(report.text,/AIM 1/);
    if(plain) assert.doesNotMatch(report.text,/[▀▄█\x1b]/);
    else assert.match(report.text,/ANSI 16/);
  }
});
