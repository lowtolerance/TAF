// Two hosts. Each runs a dedicated simulation and connects four independent
// seats to the other host. Without --remote the same test uses loopback only.
import assert from 'node:assert/strict';
import {createServer} from 'node:https';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import {Worker,isMainThread,parentPort} from 'node:worker_threads';
import WebSocket,{WebSocketServer} from 'ws';
import {createPhysicsReplica} from '@lowtolerance/taf/physics';
import {createLab} from '../examples/physics-lab/lab.js';
import {createLabTransport,createLabPlayout} from '../examples/physics-lab/transport.js';
import {labView} from '../examples/physics-lab/replay.js';
import {createDisplay} from '../examples/physics-lab/app.js';

const tiers=['ansi16','indexed256','truecolor','graphics'],ticks=720;
const remote=process.argv.includes('--remote') || !isMainThread && process.env.LAB_REMOTE==='1';
const read=name=>readFileSync(join(process.env.RUNNER_TEMP,name),'utf8');
const peer=remote?JSON.parse(read('peer/public.json')):null;
const tls=remote?{key:read('lab.key'),cert:read('lab.pem'),ca:peer.cert,rejectUnauthorized:true}:null;
if(remote){
  assert.equal(peer.platform,process.platform==='win32'?'linux':'win32');
  assert.ok(/^[a-z0-9-]+\.run\.pinggy-free\.link$/.test(peer.host),'Unexpected relay domain');
  assert.ok(Number.isInteger(peer.port)&&peer.port>0&&peer.port<=65535);
}
const hash=({snapshot,meta})=>createHash('sha256').update(JSON.stringify([snapshot,meta])).digest('hex');
const percentile=(a,p)=>+a.slice().sort((x,y)=>x-y)[Math.ceil(p*a.length)-1].toFixed(2);

async function serve(){
  const http=remote?createServer({...tls,requestCert:true}):null;
  const listener=new WebSocketServer({...(http?{server:http}:{host:'127.0.0.1',port:0}),
    maxPayload:512,perMessageDeflate:{threshold:512,serverNoContextTakeover:true,clientNoContextTakeover:true}});
  if(http) http.listen(39142,'127.0.0.1');
  await once(listener,'listening');
  const peers=new Map();
  let running=false,dimension=0;
  listener.on('connection',(socket,req)=>{
    const i=tiers.findIndex(t=>req.url==='/'+t);
    if(i<0 || peers.has(i) || (remote && !req.socket.authorized)) return socket.terminate();
    const p={socket};
    peers.set(i,p);
    socket.on('message',wire=>{
      const [d,ack,seq,key]=JSON.parse(wire);
      if(d!==dimension || !p.link) return;
      if(ack) p.link.acknowledge(ack,performance.now());
      if(seq && running && seq>p.player.ack){
        assert.ok(p.player.submit(seq,key));
        socket.send(JSON.stringify({echo:seq,d}));
      }
    });
  });
  parentPort.postMessage(listener.address().port);
  const deadline=Date.now()+90000;
  try {
    while(peers.size<4){assert.ok(Date.now()<deadline,'waiting for four connections');await sleep(10);}
    const seats=tiers.map((_,i)=>peers.get(i));
    assert.equal(new Set(seats.map(p=>p.socket)).size,4);
    for(const d of [2,3]){
      const room=await createLab();
      dimension=d;
      try {
        for(const p of seats){
          p.player=room.join();
          p.link=createLabTransport(room,{limit:12,retryMs:650});
        }
        if(d===3) seats[0].player.input('d');
        seats[0].player.input('x');
        running=true;
        for(const p of seats) p.socket.send(JSON.stringify({d,id:p.player.id}));
        const costs=[],start=performance.now();
        function send(){
          const cache=new Map();
          for(const p of seats){
            assert.equal(p.socket.readyState,WebSocket.OPEN);
            const packet=p.link.next(performance.now(),p.socket.bufferedAmount);
            if(!packet) continue;
            if(!cache.has(packet)) cache.set(packet,JSON.stringify({packet,d}));
            p.socket.send(cache.get(packet));
          }
        }
        for(let n=1;n<=ticks;n++){
          const due=start+n*1000/60;
          while(performance.now()<due) await sleep(Math.max(1,due-performance.now()));
          const t=performance.now();
          for(const p of seats) p.player.update();
          costs.push(performance.now()-t);
          if(n%3===0) send();
        }
        running=false;
        const final=room.packet(),until=Date.now()+15000;
        while(seats.some(p=>p.link.ack!==final.sequence)){
          assert.ok(Date.now()<until,'final ACK timeout '+seats.map(p=>p.link.ack));
          send();
          await sleep(10);
        }
        assert.ok(seats[0].link.retries>0);
        for(const p of seats){
          assert.ok(p.player.ack>0);
          p.socket.send(JSON.stringify({d,done:hash(final),inputs:p.player.ack,retries:p.link.retries}));
        }
        console.log(JSON.stringify({host:process.platform,d,maxTickMs:percentile(costs,1),over:costs.filter(t=>t>1000/60).length}));
      } finally {
        for(const p of seats) p.player.leave();
        room.free();
      }
    }
    for(const p of seats) p.socket.close();
    await Promise.all(seats.map(p=>once(p.socket,'close')));
  } finally {
    for(const p of peers.values()) p.socket.terminate();
    listener.close();
    http?.close();
  }
}

async function seat(base,tier,i){
  let s,timer,display;
  function schedule(){
    if(display || s.clock.due===undefined) return;
    display=setTimeout(()=>{
      display=null;
      const current=s.clock.take(performance.now());
      if(current){
        const view=labView(current,s);
        const frame=s.draw(view.room,view.player,tier,80,25);
        if(i===3) assert.ok(frame.pixels instanceof Uint16Array && new Set(frame.pixels).size>=8);
        else {
          assert.ok(frame.ch.join('').includes('SKYLINE'));
          if(!i) assert.ok(frame.fg.every(n=>n<16) && frame.bg.every(n=>n<8));
        }
        s.times.push(performance.now());
        while(s.shown<view.player.ack) s.visible.push(performance.now()-s.sent.get(++s.shown));
        s.last=current.snapshot.tick;
      }
      schedule();
    },Math.max(1,s.clock.due-performance.now()-1));
  }
  const results=[];
  for(let attempt=0;attempt<12;attempt++){
    const socket=new WebSocket(base+'/'+tier,{...tls,servername:remote?'skyline.test':undefined,
      handshakeTimeout:7000,perMessageDeflate:{threshold:512,clientNoContextTakeover:true}});
    socket.on('upgrade',res=>{if(remote) assert.ok(res.socket.authorized && res.socket.encrypted);});
    socket.on('message',wire=>{
      const {d,id,echo,done,inputs,retries,packet}=JSON.parse(wire);
      if(id){
        s={id,d,clock:createLabPlayout(),arrivals:[],visible:[],shown:0,replica:createPhysicsReplica(),draw:createDisplay(),times:[],latency:[],sent:new Map(),seq:0,first:performance.now()};
        function input(){
          const seq=++s.seq;
          s.sent.set(seq,performance.now());
          socket.send(JSON.stringify([d,0,seq,seq%4===0?' ':i%2?'right':'left']));
        }
        input();
        timer=setInterval(input,125);
        return;
      }
      assert.equal(d,s.d);
      if(echo){
        s.latency.push(performance.now()-s.sent.get(echo));
        return;
      }
      if(done){
        assert.equal(hash(s.replica.current),done);
        assert.equal(s.replica.current.snapshot.tick,ticks);
        assert.equal(inputs,s.latency.length);
        assert.equal(s.last,ticks);
        assert.equal(s.shown,inputs);
        assert.ok(inputs>0 && s.times.length>1);
        const gaps=s.times.slice(1).map((t,j)=>t-s.times[j]);
        const gap95=percentile(gaps,.95),maxGap=percentile(gaps,1),rtt95=percentile(s.latency,.95);
        const elapsed=s.times.at(-1)-s.first;
        const arrival95=percentile(s.arrivals.slice(1).map((t,j)=>t-s.arrivals[j]),.95);
        const visible95=percentile(s.visible,.95);
        const smooth=s.times.length>=216 && gap95<=85 && maxGap<=250 && rtt95<=180 && elapsed<=12500;
        const result={tier,d,remote,from:process.platform,to:peer?.platform,frames:s.times.length,
          inputs,retries,arrival95,gap95,maxGap,rtt95,visible95,elapsed:Math.round(elapsed),smooth};
        console.log(JSON.stringify(result));
        results.push(result);
        return;
      }
      if(packet.sequence>s.replica.sequence && s.replica.receive(packet)){
        const now=performance.now();
        s.arrivals.push(now);
        const due=s.clock.due;
        s.clock.push(s.replica.current,now);
        if(display && s.clock.due<due) {clearTimeout(display);display=null;}
        schedule();
        if(s.replica.current.snapshot.tick===ticks){
          clearInterval(timer);
          if(i===0) return; // Drop the first final ACK for ANSI 16 only.
        }
      }
      socket.send(JSON.stringify([d,s.replica.sequence]));
    });
    try {await once(socket,'open');}
    catch(err){
      socket.terminate();
      if(attempt===11) throw err;
      if(!i) console.warn('Connect retry',err.code);
      await sleep(1000);
      continue;
    }
    try {await once(socket,'close');} finally {clearInterval(timer);}
    assert.equal(results.length,2);
    return results;
  }
}

if(!isMainThread) await serve();
else {
  const worker=new Worker(new URL(import.meta.url),{env:{...process.env,LAB_REMOTE:remote?'1':'0'}});
  const exit=once(worker,'exit');
  const [port]=await once(worker,'message');
  const base=remote?'wss://'+peer.host+':'+peer.port:'ws://127.0.0.1:'+port;
  const results=await Promise.all(tiers.map((tier,i)=>seat(base,tier,i)));
  assert.equal((await exit)[0],0);
  if(remote) assert.ok(results.flat().every(r=>r.smooth),'smoothness threshold missed');
}
