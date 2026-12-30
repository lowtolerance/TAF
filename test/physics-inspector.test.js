import test from 'node:test';
import assert from 'node:assert/strict';
import {captureApp,assertAccessible,assertCleanCapture} from '@lowtolerance/taf/testing';
import {encodeCP437,decodeCP437} from '@lowtolerance/taf/term/cp437';
import {createLab} from '../examples/physics-lab/lab.js';
import lab,{createDisplay} from '../examples/physics-lab/app.js';
import {describeInspector,impulseBody,inspectInput,selectedBody}
  from '../examples/physics-lab/inspector.js';

async function open(t,dimensions) {
  const room=await createLab(), player=room.join();
  t.after(()=>{ player.leave(); room.free(); });
  if(dimensions===3) player.input('d');
  return {room,player,key:k=>inspectInput(k,room.bay,player)};
}

for(const d of [2,3]) {
  test(d+'D selection is per caller, only J pushes and a retired handle is never reused',async t=>{
    const {room,player,key}=await open(t,d), other=room.join();
    try {
      const {bay}=room;
      assert.equal(key('j'),false);
      assert.equal(describeInspector(bay,player),'');
      assert.ok(key('i'));
      assert.equal(key('k'),false);
      const weight=selectedBody(bay,player);
      assert.equal(bay.pieces.get(weight),'weight');
      assert.ok(key(']'));
      assert.notEqual(player.inspectId,weight.id);
      assert.ok(!other.inspect);
      assert.equal(key('['),true);
      assert.equal(selectedBody(bay,player),weight);
      assert.ok(weight.velocity.every(n=>n===0));
      assert.ok(key('j'));
      assert.ok(weight.velocity[1]>0);
      for(let i=0;i<24;i++) key('j');
      assert.ok(weight.velocity.every(n=>Math.abs(n)<12.001));
      const velocity=weight.velocity;
      player.replay=true;
      key('j');
      assert.deepEqual(weight.velocity,velocity);
      player.replay=false;
      key('[');
      assert.equal(selectedBody(bay,player).type,'fixed');
      assert.ok(key('j'));
      assert.match(player.notice,/dynamic body/);
      key(']');
      player.input('r');
      assert.equal(impulseBody(bay,weight.id),false);
      assert.notEqual(selectedBody(bay,player).id,weight.id);
      assert.match(describeInspector(bay,player),/Inspector\. Tick 0\. Body \d+, dynamic ball/);
      assert.ok(key('i'));
      assert.equal(key('['),false);
    } finally {other.leave();}
  });

  test(d+'D debug probes render in all four tiers without changing the trajectory',async t=>{
    const {room,player,key}=await open(t,d);
    const draw=createDisplay();
    for(const course of [false,true]){
      if(course) player.input('m');
      player.update();
      const {bay}=room;
      const poses=()=>bay.world.bodies.map(body=>[body.id,body.position,body.velocity]);
      const before=poses(), tick=bay.world.tick;
      for(const tier of ['ansi16','indexed256','truecolor','graphics']) {
        const cols=course?40:80,rows=course?14:25;
        const plain=draw(room,player,tier,cols,rows);
        const previous=plain.pixels?.slice()??plain.ch.join('');
        key('i');
        const frame=draw(room,player,tier,cols,rows);
        if(frame.pixels) {
          assert.equal(frame.pixels.length,480*288);
          // Ignore HUD bands. Inspector marks must reach the actual playfield.
          const inside=frame.pixels.subarray(45*480,-24*480);
          assert.ok(inside.some((p,i)=>previous[45*480+i]!==p));
        } else {
          const text=frame.ch.join('');
          assert.match(text,/INSPECT +#\d+/);
          assert.match(text,/J push/);
          assert.match(text.slice(cols,-3*cols),/[┌┐└┘]/);
          if(!course){
            assert.match(text,/TICK 1 +CONTACTS \+\d+ -\d+ +JOINTS 3/);
            assert.match(text.slice(cols,-3*cols),/o/);
            if(bay.world.contacts.some(c=>c.type==='start'))
              assert.match(text.slice(cols,-3*cols),/\+/);
          }
          if(tier==='ansi16') {
            assert.equal(decodeCP437(encodeCP437(text)),text);
            assert.ok(frame.fg.every(n=>n<16) && frame.bg.every(n=>n<8));
          } else if(tier==='indexed256') assert.ok(frame.fg.some(n=>n>15));
          else assert.ok(frame.fg.some(n=>n>=0x1000000));
        }
        assert.match(describeInspector(bay,player),/Position .+Velocity .+Contacts .+Joints /);
        key('i');
        const restored=draw(room,player,tier,cols,rows);
        assert.deepEqual(restored.pixels??restored.ch.join(''),previous);
      }
      assert.equal(bay.world.tick,tick);
      assert.deepEqual(poses(),before);
    }
  });

  test(d+'D Rally inspector follows each seat and retains wheel readings in replay',async t=>{
    const {room,player}=await open(t,d), second=room.join();
    const draw=createDisplay(), wheels=d===2?2:4;
    try {
      player.input('a');
      second.input('i');
      const {bay}=room, car=bay.cars.get(second);
      assert.equal(selectedBody(bay,second),car.body);
      assert.ok(describeInspector(bay,second).includes('Wheels grounded 0/'+wheels));
      for(let i=0;i<45;i++) player.update();
      const mm=Math.round(car.compression*1000);
      assert.ok(mm>0);
      for(const tier of ['ansi16','indexed256','truecolor','graphics']) {
        const frame=draw(room,second,tier,80,25);
        if(frame.pixels) {
          // The green wheel probes are drawn after all 3D geometry.
          assert.ok(frame.pixels.includes(0x57f2));
        } else {
          const text=frame.ch.join('');
          assert.ok(text.includes('#'+car.body.id+' CHASSIS'));
          assert.ok(text.includes(wheels+'/'+wheels+' WHEELS '+mm+' MM'));
          assert.ok(text.slice(80,-3*80).includes('='));
        }
      }
      second.input('v');
      second.input('left');
      const past=draw(room,second,'ansi16',40,14).ch.join('');
      assert.match(past,/REPLAY 1\//);
      assert.ok(past.includes('0/'+wheels+' WHEELS 0 MM'));
      assert.match(past,/V live/);
    } finally {second.leave();}
  });

  test(d+'D Foundry inspector tracks motor targets, layers, materials and shaped bounds',async t=>{
    const {room,player}=await open(t,d);
    const draw=createDisplay();
    player.input('y');
    player.input('i');
    const {bay}=room;
    const text=()=>draw(room,player,'ansi16',40,14).ch.join('');
    function select(name) {
      const count=bay.world.bodies.length;
      for(let i=0;i<count;i++) {
        if(bay.pieces.get(selectedBody(bay,player))===name) return;
        player.input(']');
      }
      assert.fail('Missing Foundry body '+name);
    }
    assert.equal(selectedBody(bay,player).shape,'compound');
    assert.match(describeInspector(bay,player),/dynamic compound .+Layer 1.+Material steel.+Hinge motor -1.65 rad\/s/);
    for(const tier of ['ansi16','indexed256','truecolor','graphics']) {
      const frame=draw(room,player,tier,40,14);
      if(frame.pixels) {
        // Cyan probe corners in RGB565 on the 3D playfield.
        assert.ok(frame.pixels.subarray(44*480,-24*480).includes(0x5ffe));
        continue;
      }
      const display=frame.ch.join('');
      assert.match(display,/COMPOUND L1 STEEL SOLID/);
      assert.match(display,/MOTOR -1.65 RAD\/S/);
      assert.ok(display.indexOf('┐')-display.indexOf('┌')>5);
    }
    player.input('g');
    assert.match(text(),/MOTOR 1.65 RAD\/S/);
    player.input('v');
    assert.match(text(),/V live.+MOTOR -1.65 RAD\/S/);
    player.input('n');
    assert.match(text(),/MOTOR 1.65 RAD\/S/);
    player.input('v');
    select('ramp');
    const ramp=text();
    assert.match(ramp,/CONVEX L1 ICE SOLID/);
    assert.ok(ramp.indexOf('┐')-ramp.indexOf('┌')>10);
    select('gate');
    assert.match(text(),/BOX L4 STEEL SENSOR/);
    assert.match(describeInspector(bay,player),/Layer 4.+Material steel.+Sensor/);
    select('crane');
    player.input('right');
    assert.match(describeInspector(bay,player),/Slider motor 1.5 m/);
    select('leftUpperArm');
    const arm=draw(room,player,'ansi16',80,25).ch.join('');
    assert.match(arm,/CAPSULE/);
    assert.match(arm,/MOTOR OFF/);
    assert.match(arm,/[┌┐└┘]/);
    assert.equal(bay.world.tick,0);
  });
}

test('Inspector uses the application keyboard path, resize, replay, reader and plain output',async()=>{
  async function inspect(steps,options={}) {
    const capture=await captureApp(lab,{profile:'ansi',inspect:true,timeoutMs:15000,cols:80,rows:25,
      steps:steps.map(key=>typeof key==='string'?{key}:key),...options});
    assertCleanCapture(capture);
    assertAccessible(capture);
    return capture;
  }
  const result=await inspect(['p','i',']','[','j','n',{resize:[40,14]}]);
  assert.match(result.text,/INSPECT +#\d+ WEIGHT +T1 /);
  assert.ok(result.semantics.some(s=>/Inspector\. Tick 1\. Body \d+.+Velocity .+Contacts .+Joints 3/.test(s.label)));
  const past=await inspect(['p','i','j','n','v','left','j']);
  assert.match(past.text,/REPLAY 1\//);
  assert.match(past.text,/INSPECT/);
  assert.match(past.text,/V live/);
  assert.doesNotMatch(past.text,/J push/);
  const plain=await inspect(['p','i','n'],{plain:true});
  assert.match(plain.text,/Inspector\. Tick 1/);
  assert.doesNotMatch(plain.text,/[┌┐└┘\x1b]/);
  const foundry=await inspect(['p','y','i'],{plain:true});
  assert.match(foundry.text,/dynamic compound .+Layer 1.+Material steel.+Hinge motor -1.65 rad\/s/);
  assert.doesNotMatch(foundry.text,/[┌┐└┘\x1b]/);
});
