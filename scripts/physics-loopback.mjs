// Paced Skyline host and independent TCP replicas. Bind only to loopback.
import {Worker,isMainThread,workerData,parentPort} from 'node:worker_threads';
import {once} from 'node:events';
import {createServer,connect} from 'node:net';
import {performance} from 'node:perf_hooks';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {createPhysicsReplica} from '@lowtolerance/taf/physics';
import {createLab} from '../examples/physics-lab/lab.js';

const address='127.0.0.1', count=64, ticks=360, interval=1000/60;
function read(socket,consume) {
  let buf='';
  socket.setNoDelay(true).setEncoding('utf8').on('data',part=>{
    buf+=part;
    let i;
    while((i=buf.indexOf('\n'))>=0) {
      consume(JSON.parse(buf.slice(0,i)));
      buf=buf.slice(i+1);
    }
    assert.ok(buf.length<1e6);
  });
  socket.setTimeout(30000,()=>socket.destroy(Error('Physics loopback timeout')));
}
function stats(values) {
  const a=values.sort((x,y)=>x-y);
  return {p95:+a[Math.ceil(a.length*.95)-1].toFixed(3),max:+a.at(-1).toFixed(3),
    overBudget:a.filter(x=>x>interval).length};
}
async function host(d) {
  const boot=performance.now();
  const room=await createLab(), peers=[], times=[], cpu=[], late=[], sockets=[], roundTrips=[];
  const loadMs=Math.round(performance.now()-boot);
  let inputs=0, bytes=0, skipped=0, complete=0;
  const server=createServer(socket=>{
    if(peers.length>=count) return socket.destroy();
    const player=room.join(), peer={socket,player,ack:0,sent:0};
    peers.push(peer);
    socket.write(JSON.stringify({seat:player.id})+'\n');
    read(socket,([sequence,key])=>{
      assert.ok(sequence===peer.sent && sequence>peer.ack);
      roundTrips.push(performance.now()-peer.when);
      peer.ack=sequence;
      if(key && room.bay.world.tick<ticks) {
        assert.ok(player.submit(player.ack+1,key));
        inputs++;
      }
      if(peer.tick===ticks) complete++;
    });
  });
  try {
    server.listen(0,address);
    await once(server,'listening');
    parentPort.postMessage(server.address().port);
    const deadline=performance.now()+30000;
    while(peers.length<count) {
      assert.ok(performance.now()<deadline);
      await delay(2);
    }
    const first=peers[0].player;
    if(d===3) first.input('d');
    first.input('x');
    const start=performance.now();
    for(let i=1;i<=ticks;i++) {
      const due=start+i*interval;
      while(performance.now()<due) await delay(Math.max(1,due-performance.now()));
      const usage=process.threadCpuUsage();
      const before=performance.now();
      late.push(before-due);
      for(const p of peers) p.player.update();
      times.push(performance.now()-before);
      const spent=process.threadCpuUsage(usage);
      cpu.push((spent.user+spent.system)/1000);
      if(i%3) continue;
      const send=performance.now();
      const cache=new Map();
      for(const p of peers) {
        // One outstanding packet per viewer. Coalesce intermediate samples.
        if(p.sent!==p.ack) {skipped++;continue;}
        const packet=room.packet(p.ack);
        if(!cache.has(packet)) cache.set(packet,Buffer.from(JSON.stringify(packet)+'\n'));
        p.sent=packet.sequence;
        p.tick=i;
        p.when=performance.now();
        bytes+=cache.get(packet).length;
        p.socket.write(cache.get(packet));
      }
      sockets.push(performance.now()-send);
    }
    const end=performance.now();
    const final=room.packet();
    for(const p of peers) {
      while(p.sent!==p.ack && p.tick!==ticks) {
        assert.ok(performance.now()<deadline);
        await delay(2);
      }
      if(p.tick===ticks) continue;
      const wire=JSON.stringify(room.packet(p.ack))+'\n';
      p.tick=ticks;
      p.sent=final.sequence;
      p.when=performance.now();
      bytes+=Buffer.byteLength(wire);
      p.socket.write(wire);
    }
    while(complete<count) {
      assert.ok(performance.now()<deadline);
      await delay(2);
    }
    assert.equal(room.bay.world.tick,ticks);
    assert.ok(inputs>0);
    parentPort.postMessage({dimensions:d,complete,inputs,bytes,skipped,elapsedMs:Math.round(end-start),
      loadMs,firstTickMs:+times[0].toFixed(3),worstTick:times.indexOf(Math.max(...times))+1,
      worstTickCpuMs:cpu[times.indexOf(Math.max(...times))],cpuMs:stats(cpu),tickMs:stats(times),latenessMs:stats(late),sendMs:stats(sockets),ackMs:stats(roundTrips),final});
  } finally {
    server.close();
    for(const p of peers) {p.socket.end();p.player.leave();}
    room.free();
  }
}
async function test(d) {
  const worker=new Worker(new URL(import.meta.url),{workerData:d});
  const clients=[];
  try {
    const [port]=await once(worker,'message');
    const result=once(worker,'message');
    for(let i=0;i<count;i++) {
      const socket=connect(port,address), replica=createPhysicsReplica();
      clients.push({socket,replica});
      let seat;
      read(socket,packet=>{
        if(packet.seat) {seat=packet.seat;return;}
        assert.ok(replica.receive(packet));
        const tick=replica.current.snapshot.tick;
        const key=seat<=16 && tick<ticks && tick%12===0 ? (tick%48?'right':' ') : null;
        socket.write(JSON.stringify([replica.sequence,key])+'\n');
      });
    }
    const [{final,...summary}]=await result;
    for(const c of clients) assert.deepEqual(c.replica.current.snapshot,final.snapshot);
    console.log(JSON.stringify(summary));
  } finally {
    for(const c of clients) c.socket.destroy();
    await worker.terminate();
  }
}
if(isMainThread) {for(const d of [2,3]) await test(d);}
else await host(workerData);
