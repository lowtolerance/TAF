import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhysicsReplica} from '@lowtolerance/taf/physics';
import {captureApp,assertAccessible,assertCleanCapture} from '@lowtolerance/taf/testing';
import {createLab} from '../examples/physics-lab/lab.js';
import lab,{createDisplay} from '../examples/physics-lab/app.js';
import {labView,replayView} from '../examples/physics-lab/replay.js';

const wire = value => JSON.parse(JSON.stringify(value));
const tiers = ['ansi16','indexed256','truecolor','graphics'];

async function setup(t) {
  const room = await createLab(), host = room.join(), guest = room.join();
  t.after(() => { host.leave(); guest.leave(); room.free(); });
  return {room,host,guest};
}

function checkView(room,player,replica) {
  const remote = labView(replica.current,{id:player.id});
  assert.equal(remote.room.players,room.players);
  assert.equal(remote.room.bay.world.tick,room.bay.world.tick);
  for (const tier of tiers) {
    const original = createDisplay()(room,player,tier,80,25);
    const copy = createDisplay()(remote.room,remote.player,tier,80,25);
    for (const key of tier === 'graphics' ? ['pixels'] : ['ch','fg','bg']) {
      assert.equal(copy[key].length,original[key].length);
      assert.equal(copy[key].findIndex((v,i)=>v!==original[key][i]),-1,`${tier} ${key} replica diverged`);
    }
  }
}

test('Lab orders independent input streams, acknowledges only accepted keys and recovers a damaged delta', async t => {
  const {room,host,guest} = await setup(t), viewer = createPhysicsReplica();
  assert.ok(viewer.receive(wire(room.packet())));
  assert.equal(room.packet(viewer.sequence),null);
  for (const bad of [0,-1,1.5,2,NaN,'1']) assert.equal(guest.submit(bad,'b'),false);
  for (const key of ['r','m','p','v','q','j','d','a']) assert.equal(guest.submit(1,key),false);
  assert.equal(guest.ack,0);
  assert.ok(host.submit(1,'right'));
  assert.ok(guest.submit(1,'left'));
  assert.equal(guest.submit(1,'left'),false);
  assert.equal(guest.submit(3,'b'),false);
  assert.equal(host.x,3);
  assert.equal(guest.x,1);
  const pieces = room.bay.pieces.size;
  assert.ok(guest.submit(2,'c'));
  assert.equal(guest.submit(2,'c'),false);
  assert.equal(room.bay.pieces.size,pieces+1);
  for (let i=0;i<15;i++) {host.update();guest.update();}
  const damaged = wire(room.packet(viewer.sequence)), before = viewer.current;
  assert.equal(damaged.kind,'delta');
  damaged.delta.bodies[0].position = [];
  assert.equal(viewer.receive(damaged),false);
  assert.equal(viewer.current,before);
  host.update();
  assert.ok(viewer.receive(wire(room.packet(viewer.sequence))));
  assert.equal(viewer.current.snapshot.tick,16);
  assert.deepEqual(viewer.current.meta.players.map(p=>[p.id,p.ack]),[[host.id,1],[guest.id,2]]);
  checkView(room,guest,viewer);
  guest.leave();
  assert.equal(guest.submit(3,'b'),false);
  assert.ok(viewer.receive(wire(room.packet(viewer.sequence))));
  assert.deepEqual(viewer.current.meta.players.map(p=>p.id),[host.id]);
});

for (const d of [2,3]) test(`${d}D Breach replicas redraw players, shots, broken terrain and debris at every tier`, async t => {
  const {room,host,guest} = await setup(t), viewer = createPhysicsReplica();
  assert.ok(viewer.receive(wire(room.packet())));
  if (d === 3) host.input('d');
  host.input('m');
  const initial = wire(room.packet(viewer.sequence));
  assert.equal(initial.kind,'full');
  assert.ok(viewer.receive(initial));
  const cells = initial.meta.cells.length;
  for (let tick=0;tick<=165;tick++) {
    if (tick >= 8 && tick <= 104 && tick%8 === 0) assert.ok(guest.submit(guest.ack+1,'right'));
    if (tick === 151) assert.ok(guest.submit(guest.ack+1,'f'));
    host.update();
    if (tick !== 154 && tick !== 165) continue;
    const update = wire(room.packet(viewer.sequence));
    assert.equal(update.kind,'delta');
    assert.ok(viewer.receive(update));
    const {meta} = viewer.current;
    assert.equal(meta.runners.length,2);
    if (tick === 154) assert.equal(meta.shots.length,1);
    else {
      assert.equal(meta.shots.length,0);
      assert.ok(meta.flashes.length && meta.dug > 0);
      assert.equal(meta.cells.length+meta.dug,cells);
      assert.ok(meta.pieces.some(([,kind])=>kind === 'chip'));
    }
    checkView(room,guest,viewer);
  }
});

test('replay controls are local, inspectable and stable across a live reset, switch and seat handover', async t => {
  const {room,host,guest} = await setup(t);
  host.input('m');
  for (let i=0;i<33;i++) host.update();
  guest.input('v');
  const replay = guest.replay;
  assert.ok(replay.frames.length >= 10);
  assert.ok(replay.frames.every(f=>f.meta.course && f.meta.players.some(p=>p.id === guest.id)));
  const live = room.packet(), past = wire(replay.frames);
  guest.input('p');
  assert.equal(replay.playing,false);
  guest.input('n');
  assert.equal(replay.index,1);
  guest.input('right');
  assert.equal(replay.index,6);
  guest.input('left');
  assert.equal(replay.index,1);
  guest.input('p');
  for (let i=0;i<3;i++) guest.update();
  assert.equal(replay.index,2);
  for (let i=0;i<45;i++) guest.update();
  assert.equal(replay.index,replay.frames.length-1);
  assert.equal(replay.playing,false);
  guest.input('p');
  assert.equal(replay.index,0);
  assert.equal(replay.playing,true);
  assert.equal(guest.submit(1,'right'),false);
  for (const key of ['i',']','j','i','m','d','r','f']) guest.input(key);
  assert.equal(room.packet(live.sequence),null);
  assert.equal(room.bay.world.tick,33);
  assert.equal(room.paused,false);
  assert.deepEqual(replay.frames,past);

  host.input('r');
  host.input('d');
  host.input('m');
  assert.equal(room.bay.dimensions,3);
  assert.ok(!room.bay.course);
  const newcomer = room.join();
  try {
    newcomer.input('v');
    assert.equal(newcomer.replay.frames.length,1,'no playback before joining');
    newcomer.input('v');
    host.leave();
    guest.update();
    assert.equal(room.bay.world.tick,1,'the first attached caller still clocks the live bay');
    const saved = replayView(guest);
    assert.equal(saved.room.bay.dimensions,2);
    assert.equal(saved.room.bay.runners.size,2);
    assert.deepEqual(replay.frames,past);
    for (const tier of tiers) {
      const frame = createDisplay()(room,guest,tier,40,14);
      if (tier === 'graphics') assert.ok(new Set(frame.pixels).size > 50);
      else assert.match(frame.ch.join(''),/REPLAY.*2D/);
    }
    guest.input('v');
    assert.equal(guest.replay,null);
    assert.ok(guest.submit(1,'right'));
    assert.match(createDisplay()(room,guest,'ansi16',40,14).ch.join(''),/PHYSICS LAB.*3D/);
  } finally { newcomer.leave(); }
});

test('ANSI replay accepts keyboard controls at 40x14 and exposes its position to readers', async () => {
  const result = await captureApp(lab,{profile:'ansi',cols:40,rows:14,inspect:true,timeoutMs:15000,
    steps:[{key:'p'},{key:'n'},{key:'n'},{key:'v'},{key:'p'},{key:'n'}]});
  assertCleanCapture(result);
  assertAccessible(result);
  assert.match(result.text,/REPLAY.*HOLD.*ANSI 16/);
  assert.ok(result.frame.fg.every(c=>c<16) && result.frame.bg.every(c=>c<8));
  assert.ok(result.semantics.some(s=>/REPLAY 2.*2D paused/.test(s.label)));
});
