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
      const room=await createLab(), peers=new Map();
      function accept(socket,req) {
        const index=Number(req.headers['x-seat']);
        if(req.url!=='/'+d || !tiers[index] || peers.get(index)?.ready) return socket.terminate();
        const old=peers.get(index);
        if(old) {old.socket.terminate();old.player.leave();}
        const peer={socket,player:room.join(),sent:0,ack:0,inputs:0};
        peers.set(index,peer);
        socket.on('message',message=>{
          const [ack,key]=JSON.parse(message);
          if(ack===0) {
            peer.ready=true;socket.send('true');
            return;
          }
          assert.ok(ack>peer.ack && ack===peer.sent);
          peer.ack=ack;
          if(key && room.bay.world.tick<ticks) {
            assert.ok(peer.player.submit(peer.inputs+1,key));
            peer.inputs++;
          }
        });
        peer.send=data=>socket.send('['+peer.player.id+','+fromEdge(req)+','+data+']');
      }
      listener.on('connection',accept);
      try {
        parentPort.postMessage({url,key,d});
        const deadline=Date.now()+90000;
        while(peers.size<4 || [...peers.values()].some(p=>!p.ready)) {
          assert.ok(Date.now()<deadline,'client startup timeout '+peers.size+'/'+[...peers.values()].filter(p=>p.ready).length);
          await sleep(10);
        }
        const leader=peers.get(0).player;
        if(d===3) leader.input('d');
        leader.input('x');
        const start=performance.now(),costs=[];
        for(let i=1;i<=ticks;i++){
          const due=start+i*1000/60;
          while(performance.now()<due) await sleep(Math.max(1,due-performance.now()));
          const t=performance.now();
          for(const p of peers.values()) p.player.update();
          costs.push(performance.now()-t);
          if(i%3) continue;
          const cache=new Map();
          for(const p of peers.values()) {
            if(p.sent!==p.ack) continue;
            const packet=room.packet(p.ack);
            if(!cache.has(packet)) cache.set(packet,JSON.stringify(packet));
            p.sent=packet.sequence;
            p.send(cache.get(packet));
          }
        }
        const final=room.packet();
        for(const p of peers.values()){
          while(p.ack!==final.sequence) {
            assert.ok(Date.now()<deadline,'replica timeout');
            if(p.ack===p.sent) {
              p.sent=final.sequence;
              p.send(JSON.stringify(room.packet(p.ack)));
            }
            await sleep(5);
          }
          console.log('seat',p.player.id,'inputs',p.inputs,'final sequence',p.ack);
          assert.ok(p.inputs>0);
        }
        const max=Math.max(...costs);
        parentPort.postMessage({final,max,over:costs.filter(n=>n>1000/60).length});
        await once(parentPort,'message');
      } finally {
        listener.off('connection',accept);
        for(const p of peers.values()) {p.socket.terminate();p.player.leave();}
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

async function client({url,key,d},index) {
  const deadline=Date.now()+25000;
  while(Date.now()<deadline) {
    const socket=new WebSocket(url+'/'+d,{headers:{'x-lab-key':key,'x-seat':String(index),'User-Agent':'TAF-Physics-Integration/1.7'},
      handshakeTimeout:22000,perMessageDeflate:true});
    const state={socket,replica:createPhysicsReplica(),frames:0,updates:0,edge:false};
    const draw=createDisplay(),tier=tiers[index];
    socket.on('error',err=>{if(state.ready) throw err;});
    socket.on('upgrade',res=>{
      if(relay) {
        assert.ok(res.socket.encrypted && res.socket.authorized);
        assert.match(new URL(url).hostname,publicName);
        state.tls=true;
      }
    });
    socket.on('message',wire=>{
      if(wire.toString()==='true') {state.ready=true;return;}
      const [id,edge,packet]=JSON.parse(wire);
      state.id=id;
      state.edge=edge;
      assert.ok(state.replica.receive(packet));
      const {current}=state.replica;
      const tick=current.snapshot.tick;
      state.updates++;
      const input=tick===ticks?null:state.updates%4===0?' ':index%2?'right':'left';
      socket.send(JSON.stringify([current.sequence,input]));
      if(state.frames && tick<ticks && tick-state.last<30) return;
      const view=labView(current,state);
      const frame=draw(view.room,view.player,tier,80,25);
      if(index===3) assert.ok(frame.pixels instanceof Uint16Array && new Set(frame.pixels).size>=8);
      else {
        assert.ok(frame.ch.join('').includes('SKYLINE'));
        if(!index) assert.ok(frame.fg.every(n=>n<16) && frame.bg.every(n=>n<8));
      }
      state.last=tick;
      state.frames++;
    });
    try {
      await once(socket,'open');
      for(let n=0;n<25 && !state.ready && socket.readyState===WebSocket.OPEN;n++){
        if(n%5===0) socket.send('[0,null]');
        await sleep(200);
      }
      if(state.ready || state.updates) return state;
      throw Error('seat confirmation missing');
    }
    catch (err) {
      if(!index) console.warn('Handshake',err.code??err.message.match(/response: [0-9]+/)?.[0]??err.name);
      socket.terminate();await sleep(1500);
    }
  }
  throw Error('WebSocket handshake timeout');
}

if(!isMainThread) await server();
else {
  const worker=new Worker(new URL(import.meta.url),{workerData:{relay}});
  const exit=once(worker,'exit');
  for(const dimension of [2,3]) {
    const [config]=await once(worker,'message');
    assert.equal(config.d,dimension);
    assert.equal(config.url.startsWith('wss://'),relay);
    const result=once(worker,'message');
    const seats=[];
    for(const i of tiers.keys()) seats.push(await client(config,i));
    const [{final,max,over}]=await result;
    for(const [i,s] of seats.entries()) {
      assert.equal(s.edge,relay);
      assert.equal(!!s.tls,relay);
      assert.deepEqual(s.replica.current.snapshot,final.snapshot);
      assert.deepEqual(s.replica.current.meta,final.meta);
      assert.ok(s.frames>=3 && s.last===ticks);
      console.log(JSON.stringify({dimension,tier:tiers[i],edge:s.edge,tls:!!s.tls,frames:s.frames,updates:s.updates,
        tick:s.last,maxTickMs:+max.toFixed(3),over}));
      s.socket.close();
    }
    worker.postMessage('done');
  }
  assert.equal((await exit)[0],0);
}
