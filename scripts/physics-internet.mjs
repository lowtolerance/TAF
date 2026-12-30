// Synthetic Skyline seats. No real accounts, game data, external listeners
// or public tunnel unless explicitly requested with --relay.
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {isIPv4} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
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
const ticks=360;
async function tunnel(port,dir) {
  const win=process.platform==='win32';
  const name=win?'cloudflared-windows-amd64.exe':'cloudflared-linux-amd64';
  const digest=win?'6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264':
    '758796d8fdea3c095a6899865e50a7a80b99d12d63a6e0e881ac14dcb1da51c2';
  const response=await fetch('https://github.com/cloudflare/cloudflared/releases/download/2026.12.2/'+name,
    {signal:AbortSignal.timeout(60000)});
  assert.ok(response.ok,'relay download failed '+response.status);
  const binary=Buffer.from(await response.arrayBuffer());
  assert.equal(createHash('sha256').update(binary).digest('hex'),digest);
  const file=join(dir,name);
  await writeFile(file,binary,{mode:0o700});
  const child=spawn(file,['tunnel','--no-autoupdate','--protocol','http2','--url','http://127.0.0.1:'+port],
    {stdio:['ignore','ignore','pipe'],cwd:dir});
  let diagnostic='';
  child.stderr.on('data',b=>{diagnostic=(diagnostic+b).slice(-16384);});
  for(let i=0;i<180 && child.exitCode===null;i++) {
    const url=diagnostic.match(/https:\/\/[a-z0-9]+(?:-[a-z0-9]+)+\.trycloudflare\.com/);
    if(url && /Registered tunnel connection/i.test(diagnostic)) return {child,url:url[0].replace('https:','wss:')};
    await sleep(250);
  }
  child.kill();
  throw Error('Temporary relay unavailable '+diagnostic.split('\n').filter(l=>l.includes('ERR')).slice(-2).map(l=>l.replace(/[a-z0-9-]+\.trycloudflare\.com/gi,'[relay]').slice(0,180)).join(' '));
}

async function server() {
  const key=randomBytes(32).toString('hex'), dir=await mkdtemp(join(tmpdir(),'skyline-'));
  const listener=new WebSocketServer({host:'127.0.0.1',port:0,maxPayload:512,perMessageDeflate:false,
    verifyClient:({req})=>req.headers.authorization==='Bearer '+key && (!relay||!!req.headers['cf-ray'])});
  await once(listener,'listening');
  let edge;
  try {
    const port=listener.address().port;
    if(relay) edge=await tunnel(port,dir);
    const url=edge?.url??'ws://127.0.0.1:'+port;
    for(const d of [2,3]) {
      const room=await createLab(), peers=new Map();
      function accept(socket,req) {
        const index=Number(req.headers['x-seat']);
        if(req.url!=='/'+d || !tiers[index] || peers.has(index)) return socket.terminate();
        const peer={socket,player:room.join(),sent:0,ack:0,inputs:0};
        peers.set(index,peer);
        socket.on('message',message=>{
          const [ack,key]=JSON.parse(message);
          assert.ok(ack>peer.ack && ack===peer.sent);
          peer.ack=ack;
          if(key && room.bay.world.tick<ticks) {
            assert.ok(peer.player.submit(peer.inputs+1,key));
            peer.inputs++;
          }
        });
        // The edge forwards a Ray ID to the origin. A WebSocket 101
        // response need not mirror it back to the client.
        socket.send(JSON.stringify({id:peer.player.id,edge:!!req.headers['cf-ray']}));
      }
      listener.on('connection',accept);
      try {
        parentPort.postMessage({url,key,d});
        const deadline=Date.now()+90000;
        while(peers.size<4) {assert.ok(Date.now()<deadline,'client startup timeout');await sleep(10);}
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
            p.socket.send(cache.get(packet));
          }
        }
        const final=room.packet();
        for(const p of peers.values()){
          while(p.ack!==final.sequence) {
            assert.ok(Date.now()<deadline,'replica timeout');
            if(p.ack===p.sent) {
              p.sent=final.sequence;
              p.socket.send(JSON.stringify(room.packet(p.ack)));
            }
            await sleep(5);
          }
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

// Quick tunnels get a new record on every run. Check publication before
// opening seats to avoid caching a negative response during registration.
async function resolveEdge(url) {
  const host=new URL(url).hostname;
  assert.match(host,/^[a-z0-9-]+\.trycloudflare\.com$/);
  for(let i=0;i<10;i++) {
    const response=await fetch('https://cloudflare-dns.com/dns-query?type=A&name='+host,
      {headers:{accept:'application/dns-json'},signal:AbortSignal.timeout(8000)});
    assert.ok(response.ok,'DNS response '+response.status);
    const answer=await response.json();
    if(i===0 || i===9) console.log('DNS status',answer.Status,answer.Answer?.map(a=>a.type),host.split('-').length);
    const record=answer.Answer?.find(a=>a.type===1 && isIPv4(a.data));
    if(record) return (name,options,done)=>{
      assert.equal(name,host);
      done(null,options.all?[{address:record.data,family:4}]:record.data,4);
    };
    await sleep(1500);
  }
  throw Error('Relay DNS record missing');
}

async function client({url,key,d},index,lookup) {
  const deadline=Date.now()+60000;
  while(Date.now()<deadline) {
    const socket=new WebSocket(url+'/'+d,{headers:{authorization:'Bearer '+key,'x-seat':String(index)},
      lookup,handshakeTimeout:8000,perMessageDeflate:false});
    const state={socket,replica:createPhysicsReplica(),frames:0,updates:0,edge:false};
    const draw=createDisplay(),tier=tiers[index];
    socket.on('upgrade',res=>{
      if(relay) {
        assert.ok(res.socket.encrypted && res.socket.authorized);
        assert.ok(new URL(url).hostname.endsWith('.trycloudflare.com'));
        state.tls=true;
      }
    });
    socket.on('message',wire=>{
      const packet=JSON.parse(wire);
      if(packet.id) {state.id=packet.id;state.edge=packet.edge;return;}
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
    try {await once(socket,'open');return state;}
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
    const lookup=relay?await resolveEdge(config.url):undefined;
    const seats=await Promise.all(tiers.map((_,i)=>client(config,i,lookup)));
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
