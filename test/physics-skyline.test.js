import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhysicsReplica} from '@lowtolerance/taf/physics';
import {createLab} from '../examples/physics-lab/lab.js';
import {createDisplay} from '../examples/physics-lab/app.js';
import {selectedBody} from '../examples/physics-lab/inspector.js';
import {labView,replayView} from '../examples/physics-lab/replay.js';
import {district} from '../examples/physics-lab/skyline.js';

const tiers=['ansi16','indexed256','truecolor','graphics'];
const wire=data=>JSON.parse(JSON.stringify(data));
function picture(frame) {
  return frame.pixels?[frame.pixels.slice(24*frame.width,-24*frame.width)]:
    [frame.ch,frame.fg,frame.bg].map(row=>row.slice(frame.cols,-3*frame.cols));
}
async function open(t,d,count=2) {
  const room=await createLab(), players=Array.from({length:count},()=>room.join());
  t.after(()=>{for(const p of players) p.leave();room.free();});
  const [host,peer]=players;
  if(d===3) host.input('d');
  host.input('x');
  return {room,host,peer,players,bay:room.bay};
}

for(const d of [2,3]) {
  test(d+'D Skyline only lights scored rings and replays evicted city blocks at all four tiers',async t=>{
    const {room,host,peer,bay}=await open(t,d);
    // On a tall 40-column viewport the scene extends below the road deck.
    // Keep distant blue buildings out of that cutaway and the pilot visible.
    const narrow=createDisplay()(room,host,'ansi16',40,32);
    assert.ok(narrow.fg.includes(9));
    for(const colors of [narrow.fg,narrow.bg])
      assert.ok(!colors.slice(22*40,29*40).includes(4));
    const replica=createPhysicsReplica();
    const read=()=>{
      assert.ok(replica.receive(wire(room.packet(replica.sequence))));
      return labView(replica.current,host);
    };
    read();
    const pilot=bay.pilots.get(host), other=bay.pilots.get(peer);
    assert.deepEqual(bay.regions.stats.active,d===2?3:9);
    assert.equal(selectedBody(bay,peer),other.body);
    // The first pilot glides through the ring. The other deliberately flies over it.
    assert.ok(peer.submit(1,' '));
    for(let i=0;i<63;i++) {
      if(i===36) assert.ok(peer.submit(2,' '));
      host.update();
    }
    assert.equal(pilot.score,1);
    assert.equal(pilot.last,0);
    assert.equal(other.score,0);
    assert.equal(other.last,-1);
    assert.equal(bay.hits,1);
    const current=read(), first=bay.regions.regions;
    const saved=tiers.map(tier=>{
      const local=picture(createDisplay()(room,host,tier,80,25));
      assert.deepEqual(picture(createDisplay()(current.room,current.player,tier,80,25)),local);
      if(tier==='ansi16') {
        const missed=picture(createDisplay()(room,peer,tier,80,25));
        assert.ok(local[1].includes(10));
        assert.ok(!missed[1].includes(10));
      }
      return local;
    });
    assert.equal(peer.submit(3,'g'),false);
    host.input('g');
    assert.ok(bay.pilots.get(host).body.position[0]>district);
    assert.ok(first.every(r=>!bay.regions.regions.includes(r)));
    const moved=read();
    assert.equal(moved.room.bay.start,district);
    assert.ok(moved.room.bay.world.bodies.every(b=>b.position[0]>district-60));
    host.input('v');
    host.replay.index=host.replay.frames.findIndex(f=>f.snapshot.tick===63 && f.meta.start===0);
    assert.ok(host.replay.index>=0);
    const past=replayView(host);
    assert.equal(past.room.bay.pilots.get(past.player).last,0);
    tiers.forEach((tier,i)=>assert.deepEqual(picture(createDisplay()(room,host,tier,80,25)),saved[i]));
    host.input('v');
    host.input('r');
    assert.equal(bay.start,0);
    assert.equal(bay.hits,0);
  });

  test(d+'D Skyline shares the pilot window, separates distant pilots and frees abandoned regions',async t=>{
    const {room,host,peer,bay}=await open(t,d);
    const width=d===2?3:9;
    assert.equal(bay.regions.regions.length,width);
    const fast=bay.pilots.get(host), slow=bay.pilots.get(peer);
    host.input('right');
    peer.input('left');
    if(d===3) peer.input('up');
    for(let i=0;i<480;i++) {
      for(const [p,flight] of bay.pilots)
        if(flight.body.position[1]<7.2 && flight.body.velocity[1]<0) p.input(' ');
      host.update();
      peer.update();
    }
    assert.equal(bay.world.tick,480);
    assert.ok(fast.body.position[0]>slow.body.position[0]+80);
    if(d===3) assert.ok(slow.body.position[2]>13);
    assert.equal(bay.regions.stats.active,2*width);
    assert.equal(bay.world.bodies.length,20);
    const frozen=room.packet().snapshot;
    host.leave();
    peer.update();
    assert.equal(bay.world.tick,481);
    assert.equal(bay.regions.stats.active,width);
    assert.equal(bay.world.bodies.length,10);
    assert.equal(frozen.bodies.length,20);
    assert.ok(bay.regions.stats.evicted>0);
    peer.leave();
    assert.equal(bay.world.bodies.length,0);
    assert.equal(bay.pieces.size,0);
    const empty=labView({snapshot:room.packet().snapshot,meta:room.packet().meta},host);
    const still=createDisplay()(empty.room,empty.player,'ansi16',40,14);
    assert.match(still.ch.join(''),/WATCH/);
  });

  test(d+'D Skyline promotes the oldest spectator, blocks spectator submissions and restores flight after a stall',async t=>{
    const {host,bay,players}=await open(t,d,17);
    const watcher=players[16];
    assert.equal(bay.pilots.size,16);
    assert.equal(watcher.submit(1,' '),false);
    assert.equal(watcher.ack,0);
    watcher.input('g');
    assert.equal(bay.start,0);
    watcher.input('i');
    watcher.input('j');
    assert.equal(watcher.notice,'Spectating');
    watcher.input('i');
    for(let i=0;i<180;i++) host.update();
    const {body}=bay.pilots.get(host);
    assert.ok(body.position[0]<34 && body.position[1]<1);
    host.input(' ');
    for(let i=0;i<70;i++) host.update();
    assert.ok(body.position[0]>35);
    host.leave();
    assert.equal(bay.pilots.size,16);
    assert.ok(watcher.submit(1,'right'));
    assert.ok(bay.pilots.has(watcher));
    assert.equal(watcher.submit(1,'left'),false);
  });
}

for(const d of [2,3]) test(d+'D live prediction reconciles without changing authority, replay or peers',async t=>{
  const {createSkylinePrediction}=await import('../examples/physics-lab/prediction.js');
  const {room,host,peer}=await open(t,d);
  const pred=createSkylinePrediction(),replica=createPhysicsReplica();
  assert.ok(replica.receive(room.packet()));
  const original=JSON.stringify(replica.current);
  const view=()=>labView(replica.current,host);
  const pilot=v=>v.room.bay.pilots.get(v.player);
  const before=view(),after=view();
  assert.ok(pred.submit(1,' ',0));
  assert.ok(!pred.submit(1,' ',1));
  assert.ok(pred.submit(2,'right',5));
  if(d===3) assert.ok(pred.submit(3,'up',10));
  pred.apply(after,80);
  assert.ok(pilot(after).body.position[1]>pilot(before).body.position[1]);
  assert.equal(pilot(after).speed,22);
  if(d===3) assert.equal(pilot(after).lane,13.75);
  const other=v=>[...v.room.bay.pilots].find(([p])=>p.id===peer.id)[1];
  assert.deepEqual(other(after),other(before));
  assert.equal(pilot(after).score,pilot(before).score);
  assert.equal(JSON.stringify(replica.current),original);
  assert.ok(host.submit(1,' '));
  host.update();
  assert.ok(replica.receive(room.packet(replica.sequence)));
  pred.apply(view(),110);
  assert.equal(pred.pending,d-1);
  assert.ok(host.submit(2,'right'));
  if(d===3) assert.ok(host.submit(3,'up'));
  host.update();
  assert.ok(replica.receive(room.packet(replica.sequence)));
  const reconciled=view();
  pred.apply(reconciled,600);
  assert.ok(pred.settled);
  assert.deepEqual(pilot(reconciled),pilot(view()));
  assert.ok(pred.submit(d+1,'left',610));
  const replay=view();
  replay.room.replayLabel='REPLAY';
  pred.apply(replay,620);
  assert.ok(pred.settled);
  assert.deepEqual(pilot(replay),pilot(view()));
});

test('Skyline control changes affect the playfield before the server reply',async t=>{
  const {createSkylinePrediction}=await import('../examples/physics-lab/prediction.js');
  const {room,host}=await open(t,3,1);
  const replica=createPhysicsReplica();
  assert.ok(replica.receive(room.packet()));
  for(const tier of tiers){
    const draw=createDisplay();
    const render=view=>picture(draw(view.room,view.player,tier,80,25));
    const original=render(labView(replica.current,host));
    for(const key of ['left','right',' ','up','down']){
      const pred=createSkylinePrediction(),view=labView(replica.current,host);
      pred.submit(1,key,0);
      pred.apply(view,16);
      assert.notDeepEqual(render(view),original,tier+' '+key);
    }
  }
});

for(const d of [2,3]) test(d+'D post-step confirmation bypasses only the local live pose',async t=>{
  const {confirmedFlight,applyConfirmedFlight}=await import('../examples/physics-lab/prediction.js');
  const {room,host,peer,bay}=await open(t,d);
  const replica=createPhysicsReplica();
  assert.ok(replica.receive(room.packet()));
  const original=replica.current;
  assert.ok(host.submit(1,' '));
  host.update();
  const flight=wire(confirmedFlight(bay,host,original.snapshot.worldId));
  assert.equal(flight.tick,1);
  const view=labView(original,host);
  assert.ok(applyConfirmedFlight(view,flight));
  assert.equal(view.player.ack,1);
  assert.deepEqual(view.room.bay.pilots.get(view.player).body.position,bay.pilots.get(host).body.position);
  assert.equal(view.room.bay.world.tick,0);
  assert.equal(original.meta.players[0].ack,0);
  assert.ok(!applyConfirmedFlight(view,flight));
  assert.ok(!applyConfirmedFlight(labView(original,peer),flight));
  assert.ok(!applyConfirmedFlight(labView(original,host),{...flight,worldId:'other'}));
  const replay=labView(original,host);
  replay.room.replayLabel='REPLAY';
  assert.ok(!applyConfirmedFlight(replay,flight));
  assert.ok(replica.receive(room.packet(replica.sequence)));
  assert.ok(!applyConfirmedFlight(labView(replica.current,host),flight));
});

test('fast confirmation retires predicted movement exactly once and preserves newer controls',async t=>{
  const {createSkylinePrediction,confirmedFlight,applyConfirmedFlight}=await import('../examples/physics-lab/prediction.js');
  const {room,host,bay}=await open(t,3);
  const replica=createPhysicsReplica();
  assert.ok(replica.receive(room.packet()));
  const view=()=>labView(replica.current,host);
  const pred=createSkylinePrediction();
  pred.submit(1,' ',0);
  pred.apply(view(),100);
  host.submit(1,' ');
  host.update();
  const flight=confirmedFlight(bay,host,replica.current.snapshot.worldId);
  const live=view();
  assert.ok(applyConfirmedFlight(live,flight));
  pred.apply(live,101,false,true);
  assert.ok(pred.settled);
  assert.deepEqual(live.room.bay.pilots.get(live.player).body.position,flight.position);
  pred.submit(2,'right',110);
  const next=view();
  assert.ok(applyConfirmedFlight(next,flight));
  pred.apply(next,126,false,true);
  assert.equal(pred.pending,1);
  assert.equal(next.room.bay.pilots.get(next.player).speed,22);
});
