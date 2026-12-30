import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhysicsReplica} from '@lowtolerance/taf/physics';
import {encodeCP437,decodeCP437} from '@lowtolerance/taf/term/cp437';
import {createLab} from '../examples/physics-lab/lab.js';
import {createDisplay} from '../examples/physics-lab/app.js';
import {labView,replayView} from '../examples/physics-lab/replay.js';

const tiers=['ansi16','indexed256','truecolor','graphics'];
for(const d of [2,3]) test(d+'D Rally crosses the flag after takeoff, landing and braking in all four tiers',async t=>{
  const room=await createLab(), pilot=room.join(), replica=createPhysicsReplica();
  t.after(()=>{pilot.leave();room.free();});
  if(d===3) pilot.input('d');
  pilot.input('a');
  const bay=room.bay, car=bay.cars.get(pilot);
  const views=tiers.map(()=>createDisplay());
  let airborne=false, compression=0, finish;
  for(let tick=0;tick<=690;tick++){
    if(tick>20 && !(tick%8) && !car.done) assert.ok(pilot.submit(pilot.ack+1,'right'));
    pilot.update();
    if(car.body.position[0]>53 && car.body.position[0]<63 && !car.wheels.some(w=>w.grounded)) airborne=true;
    if(airborne) compression=Math.max(compression,car.compression);
    if(car.done) finish??=tick;
    if(![95,250,395,425,560,690].includes(tick)) continue;
    assert.ok(replica.receive(JSON.parse(JSON.stringify(room.packet(replica.sequence)))));
    const remote=labView(replica.current,pilot);
    const copy=remote.room.bay.cars.get(remote.player);
    assert.deepEqual(copy.wheels,car.wheels);
    assert.equal(copy.speed,car.speed);
    for(const [i,tier] of tiers.entries()){
      const frame=views[i](room,pilot,tier,80,25);
      const shown=createDisplay()(remote.room,remote.player,tier,80,25);
      if(tier==='graphics') {
        assert.ok(new Set(frame.pixels).size>40);
        assert.deepEqual(shown.pixels,frame.pixels);
        continue;
      }
      for(const name of ['ch','fg','bg']) assert.deepEqual(shown[name],frame[name]);
      const text=frame.ch.join('');
      assert.match(text,/RALLY/);
      if(tick===395) assert.match(text,/AIR +\d+ KM\/H +0 MM/);
      if(tick>=560) assert.match(text,/FINISH/);
      if(i===0) {
        assert.equal(decodeCP437(encodeCP437(text)),text);
        assert.ok(frame.fg.every(v=>v<16) && frame.bg.every(v=>v<8));
      } else if(i===1) assert.ok(frame.fg.some(v=>v>=16) && frame.fg.every(v=>v<256));
      else assert.ok(frame.fg.some(v=>v>=0x1000000));
    }
  }
  assert.ok(airborne && compression>.3);
  assert.ok(finish<560 && Math.abs(car.speed)<.08);
  assert.ok(car.wheels.every(w=>w.grounded));
  pilot.input('v');
  const frame=pilot.replay.frames.findIndex(f=>f.snapshot.tick===396);
  assert.ok(frame>0);
  pilot.replay.index=frame;
  const prior=replayView(pilot);
  assert.ok(prior.room.bay.cars.get(prior.player).wheels.every(w=>!w.grounded));
  pilot.input('v');
  pilot.input('r');
  assert.equal(bay.cars.get(pilot).done,false);
  assert.throws(()=>car.body.position);
  assert.equal(bay.world.bodies.filter(b=>b.type==='dynamic').length,1);
});

test('Rally peers drive independently across seat changes, bay switches and reset',async t=>{
  const room=await createLab(),a=room.join(),b=room.join();
  t.after(()=>{a.leave();b.leave();room.free();});
  a.input('a'); b.input('d');
  const {bay}=room, leader=bay.cars.get(a), other=bay.cars.get(b);
  for(let i=0;i<100;i++) {
    if(i>20 && i%8===0) a.input('right');
    if(i===70) a.input('down');
    a.update();b.update();
  }
  assert.ok(leader.speed>4 && leader.body.position[2]<-.02);
  assert.ok(Math.abs(other.speed)<.001);
  a.input('s');a.update();
  assert.ok(leader.brake>0 && !other.brake);
  b.input('m');
  a.leave();
  assert.equal(bay.cars.size,1);
  assert.throws(()=>leader.body.position);
  b.input('a');b.update();
  assert.equal(room.bay,bay);
  assert.equal(bay.elapsed,102);
  b.input('a');
  assert.equal(room.bay.dimensions,3);
  assert.ok(!room.bay.ride && !room.bay.course);
});

test('portrait ANSI keeps the rock face below the course on the descent',async t=>{
  const room=await createLab(), p=room.join();
  t.after(()=>{p.leave();room.free();});
  p.input('a');
  for(let i=0;i<200;i++) {
    if(i>20 && i%8===0) p.input('right');
    p.update();
  }
  const frame=createDisplay()(room,p,'ansi16',40,32);
  for(let y=25;y<29;y++) for(let x=0;x<40;x++){
    const i=y*40+x;
    assert.notEqual(frame.bg[i],6,'sky behind road at '+x+','+y);
    if(frame.ch[i]!==' ') assert.notEqual(frame.fg[i],6);
  }
});
