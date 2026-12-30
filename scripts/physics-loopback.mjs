// Paced Skyline host and independent TCP replicas. Bind only to loopback.
import {Worker,isMainThread,workerData,parentPort} from 'node:worker_threads';
import {once} from 'node:events';
import {createServer,connect} from 'node:net';
import {performance} from 'node:perf_hooks';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {createPhysicsReplica} from '@lowtolerance/taf/physics';
import {createLab} from '../examples/physics-lab/lab.js';
import {createLabTransport} from '../examples/physics-lab/transport.js';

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
    const player=room.join(), peer={socket,player,link:createLabTransport(room,{retryMs:750}),times:new Map()};
    peers.push(peer);
    socket.write(JSON.stringify({seat:player.id})+'\n');
    read(socket,([sequence,key])=>{
      const now=performance.now();
      if(!peer.link.acknowledge(sequence,now)) return;
      roundTrips.push(now-peer.times.get(sequence));
      for(const seq of peer.times.keys()) if(seq<=sequence) peer.times.delete(seq);
      if(key && room.bay.world.tick<ticks) {
        assert.ok(player.submit(player.ack+1,key));
        inputs++;
      }
      if(sequence===peer.final) complete++;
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
    function flush(tick) {
      const cache=new Map();
      for(const p of peers) {
        if(p.final && p.link.ack===p.final) continue;
        const now=performance.now();
        const packet=p.link.next(now,p.socket.writableLength);
        if(!packet) {if(tick<ticks) skipped++;continue;}
        if(!cache.has(packet)) cache.set(packet,Buffer.from(JSON.stringify(packet)+'\n'));
        if(p.times.size>=8) p.times.delete(p.times.keys().next().value);
        p.times.set(packet.sequence,now);
        if(tick===ticks) p.final=packet.sequence;
        bytes+=cache.get(packet).length;
        p.socket.write(cache.get(packet));
      }
    }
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
      flush(i);
      sockets.push(performance.now()-send);
    }
    const end=performance.now();
    const final=room.packet();
    while(complete<count) {
      assert.ok(performance.now()<deadline);
      flush(ticks);
      await delay(10);
    }
    assert.ok(peers.every(p=>p.link.ack===final.sequence));
    assert.ok(peers[0].link.retries>0);
    assert.equal(room.bay.world.tick,ticks);
    assert.ok(inputs>0);
    parentPort.postMessage({dimensions:d,complete,retries:peers.reduce((n,p)=>n+p.link.retries,0),inputs,bytes,skipped,elapsedMs:Math.round(end-start),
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
      let seat,dropped=false,delayed=false;
      read(socket,packet=>{
        if(packet.seat) {seat=packet.seat;return;}
        const fresh=replica.receive(packet);
        if(!fresh) assert.ok(packet.sequence<=replica.sequence);
        const tick=replica.current.snapshot.tick;
        if(seat===1 && tick===ticks && !dropped) {dropped=true;return;}
        const key=fresh && seat<=16 && tick<ticks && tick%12===0 ? (tick%48?'right':' ') : null;
        const wire=JSON.stringify([replica.sequence,key])+'\n';
        if(seat===2 && !delayed && tick<ticks) {
          delayed=true;
          setTimeout(()=>{if(!socket.destroyed) socket.write(wire);},200);
        } else socket.write(wire);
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
