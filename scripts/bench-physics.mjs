// A bounded local two-way load test. Every caller has an independent input
// sequence, acknowledgement, JSON decoder and replica. No sockets or real time
// pacing. Sample one pilot or spectator display at each half-second boundary.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createPhysicsWorld,createPhysicsReplica} from '@lowtolerance/taf/physics';
import {createLab} from '../examples/physics-lab/lab.js';
import {createDisplay} from '../examples/physics-lab/app.js';
import {labView} from '../examples/physics-lab/replay.js';
import {createSkyline,district,finish,block} from '../examples/physics-lab/skyline.js';

const callers=64, pilots=16, ticks=360, interval=3, sample=30;
const tiers=['ansi16','indexed256','truecolor','graphics'];
const hash=()=>createHash('sha256');
const ms=n=>Number(n.toFixed(3));
function stats(values) {
  const sorted=values.slice().sort((a,b)=>a-b);
  return {p50:ms(sorted[Math.ceil(sorted.length*.5)-1]),p95:ms(sorted[Math.ceil(sorted.length*.95)-1]),
    max:ms(sorted.at(-1))};
}

// Use a separate renderer per tier and per endpoint. Compare before display
// buffers can be reused. Neither the random world ID nor timing enters a hash.
function makeView(tier) {
  const local=createDisplay(), remote=createDisplay(), digest=hash(), times=[];
  return {
    draw(room,player,copy) {
      const start=performance.now();
      const frame=remote(copy.room,copy.player,tier,80,25);
      times.push(performance.now()-start);
      const expected=local(room,player,tier,80,25);
      if(tier==='graphics') {
        assert.deepEqual(frame.pixels,expected.pixels);
        assert.ok(frame.pixels instanceof Uint16Array);
        assert.equal(frame.pixels.length,frame.width*frame.height);
        // Check the city itself, excluding the 24-pixel HUD on either side.
        const scene=frame.pixels.subarray(24*frame.width,-24*frame.width);
        assert.ok(new Set(scene).size>=8);
        digest.update(Buffer.from(frame.pixels.buffer,frame.pixels.byteOffset,frame.pixels.byteLength));
      } else {
        for(const field of ['ch','fg','bg']) assert.deepEqual(frame[field],expected[field]);
        assert.match(frame.ch.join(''),/SKYLINE/);
        if(tier==='ansi16') assert.ok(frame.fg.every(n=>n<16) && frame.bg.every(n=>n<8));
        digest.update(JSON.stringify([frame.ch,[...frame.fg],[...frame.bg]]));
      }
    },
    result:()=>({frames:times.length,renderMs:stats(times),sha256:digest.digest('hex')})
  };
}

async function run(dimensions) {
  const room=await createLab(), peers=[], views=tiers.map(makeView), motion=hash();
  const step=[], fanout=[], receive=[], rings=[];
  const join=()=>peers.push({player:room.join(),replica:createPhysicsReplica(),late:null});
  let handoffs=0,inputs=0,rejected=0,peakBodies=0,peakRegions=0,evicted=0,loaded=0;
  let regions=new Set(),dropped=0,recovered=0,accepted=0,encoded=0,bytes=0,fullBytes=0;
  try {
    for(let i=0;i<callers;i++) join();
    const host=peers[0].player;
    if(dimensions===3) host.input('d');
    host.input('x');
    const {bay}=room;
    assert.ok(bay.skyline && bay.dimensions===dimensions);
    const start=performance.now();
    for(let tick=1;tick<=ticks;tick++) {
      // Jump after a lossy update. Some peers still reference the previous
      // district when the next delta replaces all the ground and gliders.
      if(tick===175) {
        rings.push(bay.hits);
        peers[0].player.input('g');
        assert.equal(bay.start,district);
      }
      if(tick>1 && tick%90===1) {
        const {player}=peers.shift();
        player.leave();
        assert.equal(player.submit(player.ack+1,' '),false);
        assert.ok(!bay.pilots.has(player));
        assert.ok(bay.pilots.has(peers[pilots-1].player),'first spectator takes the vacant glider');
        join();
        handoffs++;
      }
      if(tick%9===0) for(const player of bay.pilots.keys()) {
        const sequence=player.ack+1;
        const phase=(tick/9+player.id)%6;
        const key=phase===0?' ':phase===2 && dimensions===3?(player.id%2?'up':'down'):
          player.id%4===0?'left':'right';
        assert.equal(player.submit(sequence+1,key),false);
        assert.ok(player.submit(sequence,key));
        assert.equal(player.submit(sequence,key),false);
        assert.equal(player.ack,sequence);
        inputs++;
        rejected+=2;
      }
      const before=performance.now();
      for(const {player} of peers) player.update();
      step.push(performance.now()-before);
      assert.equal(room.players,callers);
      assert.equal(bay.pilots.size,pilots);
      assert.equal(bay.world.tick,tick,'one clock must advance the whole room');
      const count=bay.world.bodies.length;
      peakBodies=Math.max(peakBodies,count);
      const active=new Set(bay.regions.regions.map(({x,z})=>x+','+z));
      assert.equal(active.size,bay.regions.stats.active);
      assert.equal(count,pilots+bay.regions.stats.bodies);
      peakRegions=Math.max(peakRegions,active.size);
      for(const key of active) if(!regions.has(key)) loaded++;
      for(const key of regions) if(!active.has(key)) evicted++;
      regions=active;
      if(tick%interval) continue;

      // Request by each recipient's last ACK. Serialize shared immutable
      // packets once, counting the offered bytes separately for each recipient.
      const begin=performance.now(), packets=new Map();
      const send=peers.map(({replica})=>{
        const packet=room.packet(replica.sequence);
        if(!packets.has(packet)) packets.set(packet,JSON.stringify(packet));
        return packets.get(packet);
      });
      fanout.push(performance.now()-begin);
      encoded+=packets.size;
      const full=room.packet();
      fullBytes+=Buffer.byteLength(JSON.stringify(full))*callers;
      const {worldId,...snapshot}=full.snapshot;
      motion.update(JSON.stringify([full.sequence,snapshot,full.meta]));
      const decoding=performance.now();
      for(const [index,peer] of peers.entries()) {
        const {replica,player}=peer, wire=send[index];
        bytes+=Buffer.byteLength(wire);
        // Deliver late packets *after* recovery so they must be rejected.
        if(replica.sequence && tick%sample && (tick/interval+player.id)%11===0) {
          peer.late=wire;
          dropped++;
          continue;
        }
        assert.ok(replica.receive(JSON.parse(wire)));
        assert.equal(replica.sequence,full.sequence);
        assert.equal(replica.current.snapshot.tick,tick);
        if(peer.late) {
          const current=replica.current;
          assert.equal(replica.receive(JSON.parse(peer.late)),false);
          assert.equal(replica.current,current);
          peer.late=null;
          recovered++;
        }
        accepted++;
      }
      receive.push(performance.now()-decoding);
      if(tick%sample===0) {
        const pilot=tick/sample%2===1;
        const {player,replica}=peers.find(p=>bay.pilots.has(p.player)===pilot);
        assert.deepEqual(replica.current.meta.players.map(p=>[p.id,p.ack]),
          peers.map(p=>[p.player.id,p.player.ack]));
        const copy=labView(replica.current,player);
        for(const view of views) view.draw(room,player,copy);
      }
      if(tick===ticks) for(const {replica} of peers) {
        assert.deepEqual(replica.current.snapshot,full.snapshot);
        assert.deepEqual(replica.current.meta,full.meta);
      }
    }
    rings.push(bay.hits);
    assert.ok(rings.every(n=>n>0),'gliders must score in both districts');
    assert.ok(loaded>peakRegions && evicted>0,'streamed chunks must turn over');
    assert.equal(inputs,pilots*ticks/9);
    assert.ok(dropped>0 && dropped===recovered && accepted+dropped===callers*ticks/interval);
    assert.ok(encoded<callers*ticks/interval,'shared ACKs should reuse immutable packets');
    assert.ok(bytes<fullBytes,'delta packets should save bytes over full snapshots');
    return {dimensions,elapsedMs:ms(performance.now()-start),jumpMetres:district,rings,handoffs,inputs,rejected,
      peakBodies,peakRegions,loaded,evicted,accepted,dropped,recovered,encoded,bytes,fullBytes,
      tickMs:stats(step),fanoutMs:stats(fanout),receiveMs:stats(receive),motionSha256:motion.digest('hex'),
      tiers:Object.fromEntries(tiers.map((tier,i)=>[tier,views[i].result()]))};
  } finally {
    for(const {player} of peers) player.leave();
    room.free();
  }
}

// A separate unpaced run traverses every block in order. Exercise the actual
// solver without retaining snapshots or measuring presentation work.
async function traverse(dimensions) {
  const world=await createPhysicsWorld({dimensions}), player={};
  const bay=createSkyline(world,new Set([player]));
  try {
    const pilot=bay.pilots.get(player);
    bay.act('right',player);
    let peakBodies=0;
    const start=performance.now();
    while(!pilot.done && world.tick<76000) {
      if(pilot.body.position[1]<7.2 && pilot.body.velocity[1]<0) bay.act(' ',player);
      bay.step();
      peakBodies=Math.max(peakBodies,world.bodies.length);
    }
    assert.ok(pilot.done && pilot.body.position[0]>=finish && pilot.score>0);
    assert.ok(peakBodies<=10);
    assert.equal(bay.regions.stats.evicted,finish/block*(dimensions===2?1:3));
    const route={dimensions,elapsedMs:ms(performance.now()-start),ticks:world.tick,metres:finish,
      position:pilot.body.position,rings:pilot.score,peakBodies,...bay.regions.stats};
    bay.act('g',player);
    assert.equal(bay.start,0,'skip wraps from the final district after natural flight');
    return route;
  } finally {bay.free();}
}

console.log(JSON.stringify({node:process.version,platform:process.platform,callers,pilots,ticks,
  tickRate:60,packetRate:60/interval,runs:[await run(2),await run(3)],routes:[await traverse(2),await traverse(3)]}));
