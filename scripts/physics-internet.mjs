// Synthetic Skyline seats. No real accounts, game data, external listeners
// or public tunnel unless explicitly requested with --relay.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import WebSocket,{WebSocketServer} from 'ws';
import {createPhysicsReplica} from '@lowtolerance/taf/physics';
import {createLab} from '../examples/physics-lab/lab.js';
import {createLabTransport} from '../examples/physics-lab/transport.js';
import {labView} from '../examples/physics-lab/replay.js';
import {createDisplay} from '../examples/physics-lab/app.js';

const tiers=['ansi16','indexed256','truecolor','graphics'];
const relay=isMainThread?process.argv.includes('--relay'):workerData.relay;
const ticks=720;
const publicName=/^(?!admin\.|www\.|docs\.)[a-z0-9-]+\.app\.lhr\.life$/;
async function tunnel(port,dir) {
  // No agent, keys, local SSH configuration or persistent trust store.
  const child=spawn('ssh',['-F','none','-T','-o','BatchMode=yes','-o','IdentityAgent=none',
    '-o','PubkeyAuthentication=no','-o','StrictHostKeyChecking=accept-new',
    '-o','UserKnownHostsFile=known_hosts','-o','ExitOnForwardFailure=yes',
    '-o','ConnectTimeout=15','-R','80:127.0.0.1:'+port,'nokey@localhost.run','--','--output','json'],
    {stdio:['ignore','pipe','pipe'],cwd:dir});
  let diagnostic='';
  for(const stream of [child.stdout,child.stderr])
    stream.on('data',b=>{diagnostic=(diagnostic+b).slice(-16384);});
  for(let i=0;i<88 && child.exitCode===null;i++) {
    const host=diagnostic.match(/"address"\s*:\s*"([a-z0-9.-]+)"/i)?.[1];
    if(host && publicName.test(host)) return {child,url:'wss://'+host};
    await sleep(250);
  }
  child.kill();
  console.warn('Relay domains',diagnostic.match(/"address"\s*:\s*"[a-z0-9.-]+"/gi)?.map(v=>v.split('.').slice(1).join('.')));
  throw Error('Relay setup failed '+child.exitCode);
}

async function server() {
  const key=randomBytes(32).toString('hex'), dir=await mkdtemp(tmpdir()+'/skyline-');
  let edge;
  const fromEdge=req=>!!edge && req.headers.host===new URL(edge.url).host;
  const listener=new WebSocketServer({host:'127.0.0.1',port:0,maxPayload:512,perMessageDeflate:true,
    verifyClient:({req})=>req.headers['x-lab-key']===key && (!relay||fromEdge(req))});
  await once(listener,'listening');
  try {
    const port=listener.address().port;
    if(relay) edge=await tunnel(port,dir);
    const url=edge?.url??'ws://127.0.0.1:'+port;
    for(const d of [2,3]) {
      // The four local seats share one public link and one copy of each
      // snapshot. Their replica validation, rendering and inputs are separate.
      const room=await createLab(), players=tiers.map(()=>room.join());
      const link=createLabTransport(room);
      let socket,ready=false,running=false,edgeSeen=false;
      function accept(ws,req) {
        if(req.url!=='/'+d || running) return ws.terminate();
        socket?.terminate();
        socket=ws;
        edgeSeen=fromEdge(req);
        ws.on('error',()=>{});
        ws.on('message',wire=>{
          if(ws!==socket) return;
          const {acks,inputs,start}=JSON.parse(wire);
          if(start) {ready=true;return;}
          if(inputs && running) {
            for(const [i,p] of players.entries()) {
              const [seq,key]=inputs[i];
              if(seq>p.ack) assert.ok(p.submit(seq,key));
            }
          }
          if(acks && acks.length===players.length)
            link.acknowledge(Math.min(...acks),performance.now());
        });
      }
      listener.on('connection',accept);
      try {
        parentPort.postMessage({url,key,d});
        const deadline=Date.now()+60000;
        while(!ready) {assert.ok(Date.now()<deadline,'startup timeout');await sleep(10);}
        if(d===3) players[0].input('d');
        players[0].input('x');
        running=true;
        socket.send(JSON.stringify({ids:players.map(p=>p.id),edge:edgeSeen}));
        const start=performance.now(),costs=[];
        function flush(){
          assert.equal(socket.readyState,WebSocket.OPEN);
          const packet=link.next(performance.now(),socket.bufferedAmount);
          if(packet) socket.send(JSON.stringify({packet}));
        }
        for(let i=1;i<=ticks;i++){
          const due=start+i*1000/60;
          while(performance.now()<due) await sleep(Math.max(1,due-performance.now()));
          const t=performance.now();
          for(const p of players) p.update();
          costs.push(performance.now()-t);
          if(i%3===0) flush();
        }
        running=false;
        const final=room.packet(),until=Date.now()+60000;
        while(link.ack!==final.sequence){
          assert.ok(Date.now()<until,'replica timeout at '+link.ack+' of '+final.sequence);
          flush();
          await sleep(25);
        }
        assert.ok(players.every(p=>p.ack>0));
        assert.ok(link.retries>0);
        parentPort.postMessage({final,max:Math.max(...costs),over:costs.filter(n=>n>1000/60).length,
          retries:link.retries,inputs:players.map(p=>p.ack)});
        await once(parentPort,'message');
      } finally {
        listener.off('connection',accept);
        socket?.terminate();
        for(const player of players) player.leave();
        room.free();
      }
    }
  } finally {
    listener.close();
    if(edge && edge.child.exitCode===null) {
      const closed=once(edge.child,'close');
      edge.child.kill();
      await closed;
    }
    await rm(dir,{recursive:true,force:true});
  }
}

async function client({url,key,d}) {
  const socket=new WebSocket(url+'/'+d,{headers:{'x-lab-key':key,'User-Agent':'TAF-Physics-Integration/1.7'},
    handshakeTimeout:25000,perMessageDeflate:true});
  const seats=tiers.map(tier=>({tier,replica:createPhysicsReplica(),draw:createDisplay(),frames:0,updates:0}));
  let tls=false,edge=false,seq=0,timer,dropped=false,recovered=false;
  socket.on('upgrade',res=>{
    if(relay) {
      assert.ok(res.socket.encrypted && res.socket.authorized);
      assert.match(new URL(url).hostname,publicName);
      tls=true;
    }
  });
  function input(){
    if(socket.readyState!==WebSocket.OPEN) return;
    seq++;
    socket.send(JSON.stringify({inputs:seats.map((_,i)=>[seq,seq%4===0?' ':i%2?'right':'left'])}));
  }
  socket.on('close',()=>clearInterval(timer));
  socket.on('message',wire=>{
    const msg=JSON.parse(wire);
    if(msg.ids) {
      edge=msg.edge;
      seats.forEach((s,i)=>s.id=msg.ids[i]);
      input();
      timer=setInterval(input,250);
      return;
    }
    const {packet}=msg;
    for(const [i,s] of seats.entries()){
      if(packet.sequence<=s.replica.sequence) continue;
      if(!s.replica.receive(packet)) continue;
      const current=s.replica.current,tick=current.snapshot.tick;
      s.updates++;
      if(s.frames && tick<ticks && tick-s.last<30) continue;
      const view=labView(current,s);
      const frame=s.draw(view.room,view.player,s.tier,80,25);
      if(i===3) assert.ok(frame.pixels instanceof Uint16Array && new Set(frame.pixels).size>=8);
      else {
        assert.ok(frame.ch.join('').includes('SKYLINE'));
        if(!i) assert.ok(frame.fg.every(n=>n<16) && frame.bg.every(n=>n<8));
      }
      s.last=tick;
      s.frames++;
    }
    if(seats.every(s=>s.last===ticks)){
      clearInterval(timer);
      // Force loss of the first final ACK. A duplicate keyframe must
      // elicit another ACK without replaying inputs or drawing twice.
      if(!dropped) {dropped=true;return;}
      recovered=true;
    }
    socket.send(JSON.stringify({acks:seats.map(s=>s.replica.sequence)}));
  });
  await once(socket,'open');
  socket.send(JSON.stringify({start:true}));
  return {socket,seats,verify(){
    assert.equal(tls,relay);
    assert.equal(edge,relay);
    assert.ok(recovered);
  }};
}

if(!isMainThread) await server();
else {
  const worker=new Worker(new URL(import.meta.url),{workerData:{relay}});
  const exit=once(worker,'exit');
  for(const dimension of [2,3]){
    const [config]=await once(worker,'message');
    assert.equal(config.d,dimension);
    assert.equal(config.url.startsWith('wss://'),relay);
    const result=once(worker,'message');
    const group=await client(config);
    const [{final,max,over,retries,inputs}]=await result;
    group.verify();
    for(const [i,s] of group.seats.entries()) {
      assert.deepEqual(s.replica.current.snapshot,final.snapshot);
      assert.deepEqual(s.replica.current.meta,final.meta);
      assert.ok(s.frames>=3 && s.last===ticks);
      console.log(JSON.stringify({dimension,tier:s.tier,relay,frames:s.frames,updates:s.updates,
        inputs:inputs[i],retries,recovered:true,tick:s.last,maxTickMs:+max.toFixed(3),over}));
    }
    group.socket.close();
    worker.postMessage('done');
  }
  assert.equal((await exit)[0],0);
}
