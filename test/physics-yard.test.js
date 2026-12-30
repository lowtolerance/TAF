import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhysicsReplica} from '@lowtolerance/taf/physics';
import {encodeCP437,decodeCP437} from '@lowtolerance/taf/term/cp437';
import {captureApp,assertAccessible,assertCleanCapture} from '@lowtolerance/taf/testing';
import {createLab} from '../examples/physics-lab/lab.js';
import lab,{createDisplay} from '../examples/physics-lab/app.js';
import {labView,replayView} from '../examples/physics-lab/replay.js';

const tiers=['ansi16','indexed256','truecolor','graphics'];
for(const d of [2,3]) test(d+'D Foundry clamp, gate, materials and replicas agree in all four tiers',async t=>{
  const room=await createLab(),p=room.join(),peer=room.join(),replica=createPhysicsReplica();
  t.after(()=>{p.leave();peer.leave();room.free();});
  p.input('y');
  if(d===3) p.input('d');
  const {bay}=room, {world}=bay;
  const live=tiers.map(()=>createDisplay()), mirror=tiers.map(()=>createDisplay());
  function check() {
    const packet=JSON.parse(JSON.stringify(room.packet(replica.sequence)));
    assert.ok(replica.receive(packet));
    const remote=labView(replica.current,p);
    assert.deepEqual(remote.room.bay.machine,bay.machine);
    for(const [i,tier] of tiers.entries()){
      const frame=live[i](room,p,tier,80,25);
      const other=mirror[i](remote.room,remote.player,tier,80,25);
      if(i===3) {
        assert.deepEqual(other.pixels,frame.pixels);
        assert.ok(new Set(frame.pixels).size>28);
        continue;
      }
      for(const key of ['ch','fg','bg']) assert.deepEqual(other[key],frame[key]);
      const text=frame.ch.join('');
      assert.match(text,/FOUNDRY/);
      assert.ok(text.includes('GATE '+bay.hits));
      if(i===0) {
        assert.ok(frame.fg.every(n=>n<16) && frame.bg.every(n=>n<8));
        assert.equal(decodeCP437(encodeCP437(text)),text);
      } else if(i===1) assert.ok(frame.fg.some(v=>v>=16) && frame.fg.every(v=>v<256));
      else assert.ok(frame.fg.some(v=>v>=0x1000000));
    }
  }
  const torso=[...bay.pieces].find(([,name])=>name==='torso')[0];
  const rotors=world.joints.filter(j=>j.b.shape==='compound');
  assert.equal(rotors.length,2);
  assert.equal(bay.machine.held,true);
  assert.ok(bay.machine.range<.5);
  check();
  peer.input('b');
  assert.match(peer.notice,/dummy/);
  assert.ok(peer.submit(1,' '));
  assert.equal(peer.submit(1,' '),false);
  p.update();
  assert.equal(world.breaks[0].joint.b,torso);
  assert.equal(bay.machine.cuts,1);
  assert.equal(bay.machine.held,false);
  check();
  let passed=false;
  while(world.tick<125) {
    p.update();
    if(!world.triggers.some(t=>t.type==='enter' && t.other===torso)) continue;
    passed=true;
    assert.ok(bay.machine.flash);
    assert.equal(bay.hits,1);
    check();
  }
  assert.ok(passed);
  assert.throws(()=>torso.position);
  assert.equal(bay.machine.cuts,1);
  assert.ok(peer.submit(2,'g'));
  assert.equal(rotors[0].motor.velocity,1.65);
  assert.ok(peer.submit(3,'up'));
  assert.ok(peer.submit(4,'c'));
  const crate=world.bodies.at(-1);
  assert.equal(crate.shape,'box');
  assert.equal(crate.material,'wood');
  peer.input('b');
  assert.match(peer.notice,/blocked/);
  peer.input('left');
  for(let i=0;i<65;i++) p.update();
  assert.ok(bay.machine.x<-1.35);
  check();
  p.input('v');
  assert.equal(replayView(p).room.bay.machine.held,true);
  p.input('n');
  assert.equal(replayView(p).room.bay.world.breaks[0].joint.b.id,torso.id);
  p.input('v');
  peer.input('r');
  assert.equal(bay.hits,0);
  assert.equal(bay.machine.held,true);
  assert.equal(bay.machine.cuts,0);
  assert.throws(()=>crate.position);
  p.leave();
  const tick=world.tick;
  peer.update();
  assert.equal(world.tick,tick+1);
  peer.input('y');
  assert.equal(peer.submit(5,'g'),false);
});

test('Foundry is playable at 40x14 with a gate readout, keyboard help and a plain summary',async()=>{
  async function show(keys,plain=false) {
    const result=await captureApp(lab,{profile:'ansi',cols:40,rows:14,plain,reducedMotion:true,
      timeoutMs:20000,steps:keys.map(key=>({key}))});
    assertCleanCapture(result);
    assertAccessible(result);
    return result.text;
  }
  assert.match(await show(['p','y','d','enter','n']),/FOUNDRY +3D HOLD +ANSI 16[\s\S]+GATE 0 +OPEN/);
  assert.match(await show(['y','h']),/green gate[\s\S]+Reverse rotors[\s\S]+Q quit/);
  assert.match(await show(['p','y','s','n'],true),/Foundry 2D paused.+GATE 0 +OPEN/);
});
