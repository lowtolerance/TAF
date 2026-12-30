import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhysicsReplica} from '@lowtolerance/taf/physics';
import {encodeCP437,decodeCP437} from '@lowtolerance/taf/term/cp437';
import {createLab} from '../examples/physics-lab/lab.js';
import {createDisplay} from '../examples/physics-lab/app.js';
import {labView,replayView} from '../examples/physics-lab/replay.js';

const tiers=['ansi16','indexed256','truecolor','graphics'];
const wire=data=>JSON.parse(JSON.stringify(data));
const advance=(p,n)=>{for(let i=0;i<n;i++) p.update();};
function state(world) {
  // A rebuilt world owns a new stream identity and a separate capture counter.
  const {worldId,revision,...pose}=world.snapshot();
  return pose;
}
function picture(frame) {
  // Only the chamber is shared with replay. Its title and controls belong to
  // the viewer. Copy the RGB565 buffer before the next render reuses it.
  return frame.pixels?[frame.pixels.slice(24*frame.width,-24*frame.width)]:
    [frame.ch,frame.fg,frame.bg].map(row=>row.slice(frame.cols,-3*frame.cols));
}
async function open(t,options) {
  const room=await createLab(options), host=room.join(), peer=room.join();
  t.after(()=>{host.leave();peer.leave();room.free();});
  return {room,host,peer};
}

for (const d of [2,3]) {
  test(d+'D Undertow fractures the dam, flexes cargo and replays dock deliveries in all four tiers',async t=>{
    const {room,host,peer}=await open(t);
    assert.equal(room.saveUndertow(),null);
    host.input('u');
    if(d===3) host.input('d');
    const {bay}=room, {world}=bay;
    assert.equal(bay.dimensions,d);
    assert.deepEqual(bay.tide.links,[10,10,10,10,10,10]);
    assert.equal(bay.tide.nets[0].length,1<<d);
    const viewer=createPhysicsReplica(), draws=tiers.map(()=>createDisplay()), mirrors=tiers.map(()=>createDisplay());
    const recorded=[];
    function compare() {
      const seq=viewer.sequence;
      const packet=wire(room.packet(seq));
      assert.equal(packet.kind,seq?'delta':'full');
      assert.ok(viewer.receive(packet));
      const remote=labView(viewer.current,host);
      assert.deepEqual(remote.room.bay.tide,bay.tide);
      assert.equal(remote.room.bay.hits,bay.hits);
      assert.equal(viewer.current.meta.players[1].ack,peer.ack);
      for (const [i,tier] of tiers.entries()) {
        const local=draws[i](room,host,tier,80,25);
        const copy=mirrors[i](remote.room,remote.player,tier,80,25);
        if(world.tick===69) recorded[i]=picture(local);
        if(tier==='graphics') {
          assert.ok(new Set(local.pixels).size>25);
          assert.deepEqual(copy.pixels,local.pixels);
          continue;
        }
        for (const field of ['ch','fg','bg']) assert.deepEqual(copy[field],local[field]);
        const text=local.ch.join('');
        assert.match(text,/UNDERTOW/);
        if(host.inspect) assert.match(text,/INSPECT/);
        else assert.ok(text.includes('DOCK '+bay.hits));
        if(i===0) {
          assert.equal(decodeCP437(encodeCP437(text)),text);
          assert.ok(local.fg.every(x=>x<16) && local.bg.every(x=>x<8));
        } else if(i===1) assert.ok(local.fg.some(x=>x>=16) && local.fg.every(x=>x<256));
        else assert.ok(local.fg.some(x=>x>=0x1000000));
      }
    }

    compare();
    const keys={42:' ',82:'up',86:' ',110:'c',176:'w'};
    let strain=0,deliveries=0,impacts=0;
    for(let i=0;i<320;i++) {
      if(keys[i]) {
        const seq=peer.ack+1;
        assert.equal(peer.submit(seq+1,keys[i]),false);
        assert.ok(peer.submit(seq,keys[i]));
        assert.equal(peer.submit(seq,keys[i]),false);
      }
      host.update();
      peer.update();
      assert.equal(world.tick,i+1);
      if(world.tick<=70) for(const link of world.joints) {
        if(link.type!=='spring') continue;
        const end=link.b.position;
        const length=Math.hypot(...link.a.position.map((x,n)=>x-end[n]));
        strain=Math.max(strain,Math.abs(length-link.length));
      }
      if(world.impacts.length) {
        assert.ok(world.impacts.some(hit=>bay.pieces.get(hit.target)==='block'));
        assert.ok(bay.tide.links.includes(0));
        impacts++;
      }
      if(bay.hits>deliveries) {
        assert.equal(bay.hits,++deliveries);
        assert.ok(world.triggers.some(e=>e.type==='enter' && e.sensor.layer===8 && e.other.layer===2));
        assert.ok(bay.tide.flash>0);
      }
      if(world.tick===111) assert.equal(bay.tide.nets.length,2);
      if(world.tick===180) assert.equal(bay.tide.wind,15);
      if(world.tick===60) host.input('i');
      if([60,69,180,320].includes(world.tick)) compare();
      if(world.tick===60) host.input('i');
    }
    assert.ok(strain>.005);
    assert.equal(impacts,2);
    assert.equal(deliveries,2);
    assert.equal(bay.tide.nets.length,1);
    host.input('p');
    host.input('v');
    assert.ok(host.replay);
    const index=host.replay.frames.findIndex(f=>f.snapshot.tick===69);
    assert.ok(index>0);
    host.replay.index=index;
    assert.equal(host.submit(1,' '),false);
    const past=replayView(host);
    assert.ok(past.room.bay.tide.links.some(h=>h>0));
    assert.equal(past.room.bay.hits,0);
    for (const [i,tier] of tiers.entries())
      assert.deepEqual(picture(draws[i](room,host,tier,80,25)),recorded[i]);
    host.input('n');
    assert.ok(replayView(host).room.bay.world.tick>69);
    assert.equal(world.tick,320);
    host.input('v');
    host.leave();
    peer.input('p');
    peer.update();
    assert.equal(world.tick,321);
  });

  test(d+'D Undertow saves a paused fracture, restores JSON and resumes with identical solver state',async t=>{
    const {room,host}=await open(t);
    host.input('u');
    if(d===3) host.input('d');
    host.input(' ');
    advance(host,35);
    host.input('p');
    host.input('i');
    host.input('j');
    host.update();
    assert.equal(room.bay.world.tick,35);
    host.input('n');
    host.input('k');
    const initial=room.bay.world, saved=wire(room.saveUndertow());
    assert.equal(saved.tick,36);
    assert.ok(saved.commands.some(c=>c.input.startsWith('push:')));
    assert.ok(room.bay.tide.links.includes(0));
    const expected=state(initial);
    host.input('g');
    host.input('n');
    assert.equal(room.bay.tide.flow,-4);
    host.input('l');
    assert.ok(room.paused);
    assert.equal(room.bay.tide.checkpoint,36);
    assert.throws(()=>initial.snapshot(),/freed/);
    assert.deepEqual(state(room.bay.world),expected);
    const copy=await open(t,{undertow:saved});
    assert.ok(copy.room.paused);
    assert.deepEqual(copy.room.bay.tide,room.bay.tide);
    assert.deepEqual(state(copy.room.bay.world),expected);
    for(const p of [host,copy.host]){
      p.input('w');
      p.input('p');
      advance(p,12);
    }
    assert.deepEqual(state(copy.room.bay.world),state(room.bay.world));
    assert.deepEqual(copy.room.saveUndertow(),room.saveUndertow());
    host.input('r');
    assert.equal(room.bay.world.tick,0);
    assert.equal(room.bay.hits,0);
    assert.equal(copy.room.bay.world.tick,48);
    assert.throws(()=>room.saveUndertow(4));
    for(const edit of [{dimensions:4},{id:'unknown'},{commands:[{...saved.commands[0],input:'reset'}]}])
      await assert.rejects(createLab({undertow:{...saved,...edit}}));
  });

  test(d+'D Undertow corrects a late prediction while the shared clock continues and rebases viewers',async t=>{
    const {room,host,peer}=await open(t), reference=await open(t);
    for(const p of [host,reference.host]){
      p.input('u');
      if(d===3) p.input('d');
      advance(p,30);
    }
    const {bay}=room, initial=bay.world;
    const replica=createPhysicsReplica();
    assert.ok(replica.receive(wire(room.packet())));
    assert.equal(peer.submit(1,'e'),false);
    assert.equal(peer.submit(1,'k'),false);
    host.input('e');
    reference.host.input('w');
    assert.equal(bay.tide.pending,1);
    host.input('k');
    assert.equal(bay.tide.checkpoint,null);
    assert.deepEqual(room.saveUndertow().commands,[]);
    // The reply is due at tick 48. The alternate simulation then advances
    // six ticks per live step. It first reaches the moving target at tick 57.
    for(let tick=31;tick<=57;tick++) {
      if(tick===50) {
        assert.ok(peer.submit(1,' '));
        assert.ok(reference.peer.submit(1,' '));
      }
      host.update();
      reference.host.update();
      assert.equal(bay.world.tick,tick);
      if(tick===57) break;
      assert.equal(bay.world,initial);
      assert.equal(bay.tide.flow,-4);
      assert.equal(bay.tide.pending,1);
      assert.equal(bay.tide.rollbacks,0);
    }
    assert.notEqual(bay.world,initial);
    assert.throws(()=>initial.snapshot(),/freed/);
    assert.equal(bay.tide.pending,0);
    assert.equal(bay.tide.rollbacks,1);
    assert.equal(bay.tide.flow,4);
    assert.equal(bay.tide.wind,15);
    assert.deepEqual(state(bay.world),state(reference.room.bay.world));
    assert.deepEqual(room.saveUndertow(),reference.room.saveUndertow());
    const recovery=wire(room.packet(replica.sequence));
    assert.equal(recovery.kind,'full');
    assert.ok(replica.receive(recovery));
    assert.deepEqual(replica.current.meta.tide,bay.tide);
    host.input('v');
    assert.equal(replayView(host).room.bay.world.tick,57);
    assert.ok(host.replay.frames.every(f=>f.snapshot.worldId===recovery.snapshot.worldId));
  });
}
