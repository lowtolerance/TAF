// Two hosts. Each runs a dedicated simulation and connects four independent
// seats to the other host. Without --remote the same test uses loopback only.
import assert from 'node:assert/strict';
import {createServer} from 'node:https';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import {MessageChannel,Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import WebSocket,{WebSocketServer} from 'ws';
import {createPhysicsReplica} from '@lowtolerance/taf/physics';
import {createLab} from '../examples/physics-lab/lab.js';
import {createLabControls,createLabTransport,createLabPlayout} from '../examples/physics-lab/transport.js';
import {createSkylinePrediction,confirmedFlight,applyConfirmedFlight} from '../examples/physics-lab/prediction.js';
import {labView} from '../examples/physics-lab/replay.js';
import {createDisplay} from '../examples/physics-lab/app.js';

const tiers=['ansi16','indexed256','truecolor','graphics'];
const remote=process.argv.includes('--remote') || !isMainThread && process.env.LAB_REMOTE==='1';
const ticks=remote?10800:720;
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
    const reverse=workerData?.ports?.[i];
    const p={socket,reverse};
    peers.set(i,p);
    function receive([d,ack,seq,key]){
      if(d!==dimension || !p.link) return;
      if(ack) p.link.acknowledge(ack,performance.now());
      if(seq && running && p.controls.receive(seq,key)) p.confirm=true;
    }
    socket.on('message',wire=>{
      const msg=JSON.parse(wire);
      if(Array.isArray(msg)) receive(msg);
      else if(msg.reply) reverse?.postMessage(msg.reply);
    });
    reverse?.on('message',msg=>{
      if(msg.command){
        if(socket.readyState===WebSocket.OPEN)
          socket.send(JSON.stringify(msg),{compress:false});
      } else receive(msg.remoteInput);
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
          p.confirm=false;
          p.player=room.join();
          p.controls=createLabControls(p.player,seq=>{
            const receipt={echo:seq,d};
            p.socket.send(JSON.stringify(receipt),{compress:false});
            p.reverse?.postMessage({reply:receipt});
          });
          p.link=createLabTransport(room,{limit:12,retryMs:650});
        }
        if(d===3) seats[0].player.input('d');
        seats[0].player.input('x');
        const worldId=room.packet().snapshot.worldId;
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
          for(const p of seats) if(p.confirm && p.socket.bufferedAmount<65536){
            p.confirm=false;
            const flight=confirmedFlight(room.bay,p.player,worldId);
            p.socket.send(JSON.stringify({flight,d}),{compress:false});
            p.reverse?.postMessage({reply:{flight,d}});
          }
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
    for(const port of workerData?.ports??[]) port.close();
    for(const p of peers.values()) p.socket.terminate();
    listener.close();
    http?.close();
  }
}

// Compare the visible playfield, excluding all text or bitmap HUD rows.
function changed(a,b){
  if(a.pixels){
    const start=24*a.width;
    for(let j=start;j<a.pixels.length-start;j++) if(a.pixels[j]!==b.pixels[j]) return true;
  } else {
    for(let j=a.cols;j<a.ch.length-3*a.cols;j++)
      if(a.ch[j]!==b.ch[j] || a.fg[j]!==b.fg[j] || a.bg[j]!==b.bg[j]) return true;
  }
  return false;
}

// Keep socket, input and acknowledgement processing live during rasterization.
// Worker threads share a monotonic clock. Time the completed frame, including
// the transfer and any wait behind a previous draw.
function pixelWorker(){
  let draw=createDisplay(),control=createDisplay(),image;
  parentPort.on('message',job=>{
    const {view,baseline,previous,meta}=job;
    if(previous) [draw,control]=[control,draw];
    const started=performance.now();
    const frame=draw(view.room,view.player,'graphics',80,25);
    assert.ok(frame.pixels instanceof Uint16Array);
    const colors=new Set();
    for(const color of frame.pixels) if(colors.add(color).size>=8) break;
    assert.ok(colors.size>=8);
    const rendered=performance.now();
    meta.drawMs=rendered-started;
    const reference=previous?image:baseline && control(baseline.room,baseline.player,'graphics',80,25);
    parentPort.postMessage({meta,rendered,different:!!reference && changed(frame,reference)});
    image=frame;
  });
}

async function seat(base,tier,i){
  let s,timer,display,inFlight=0;
  // A control redraw is independent of packet arrival. Only real replica
  // samples count toward network cadence and confirmed input delay.
  function paint(current,networkFrame,previous){
    // Bound raster work under overload. Keep receiving every delta and
    // reserve a slot for immediate controls. Always present the final pose.
    if(raster && inFlight>=(networkFrame?2:3) && current.snapshot.tick!==ticks){
      s.image=null;
      return;
    }
    const view=labView(current,s);
    const confirmed=applyConfirmedFlight(view,s.flight);
    const now=performance.now();
    const compare=s.seq>view.player.ack && !s.responses.has(s.seq);
    const baseline=compare && !previous?labView(current,s):null;
    if(baseline){
      applyConfirmedFlight(baseline,s.flight);
      s.pred.apply(baseline,now,true,confirmed);
    }
    s.pred.apply(view,now,false,confirmed);
    const meta={networkFrame,tick:current.snapshot.tick,ack:view.player.ack,seq:s.seq,
      buffered:current.meta.players.find(p=>p.id===s.id).ack};
    if(raster){
      inFlight++;
      raster.postMessage({view,baseline,previous:!!previous,meta});
      s.image=true;
      return;
    }
    const frame=s.draw(view.room,view.player,tier,80,25);
    assert.ok(frame.ch.join('').includes('SKYLINE'));
    if(!i) assert.ok(frame.fg.every(n=>n<16) && frame.bg.every(n=>n<8));
    const rendered=performance.now();
    s.image=frame;
    presented({meta,rendered,different:compare && changed(frame,previous??s.control(baseline.room,baseline.player,tier,80,25))});
  }
  function presented({meta,rendered,different}){
    if(raster){inFlight--;s.draws.push(meta.drawMs);}
    if(different && !s.responses.has(meta.seq)) s.responses.set(meta.seq,rendered-s.sent.get(meta.seq));
    while(s.shown<meta.ack) s.visible.push(rendered-s.sent.get(++s.shown));
    if(meta.networkFrame){
      s.times.push(rendered);
      while(s.buffered.length<meta.buffered) s.buffered.push(rendered-s.sent.get(s.buffered.length+1));
      s.last=meta.tick;
      if(s.last===ticks && s.finalAck) s.finalAck();
    }
  }
  const raster=i===3?new Worker(new URL(import.meta.url),{workerData:{raster:true}}):null;
  raster?.on('message',presented);
  function schedule(){
    if(display || s.clock.due===undefined) return;
    display=setTimeout(()=>{
      display=null;
      const current=s.clock.take(performance.now());
      if(current){
        s.current=current;
        paint(current,true);
      }
      schedule();
    },Math.max(1,s.clock.due-performance.now()-1));
  }
  const results=[];
  for(let attempt=0;attempt<12;attempt++){
    const socket=new WebSocket(base+'/'+tier,{...tls,servername:remote?'skyline.test':undefined,
      handshakeTimeout:7000,perMessageDeflate:{threshold:512,clientNoContextTakeover:true}});
    socket.on('upgrade',res=>{if(remote) assert.ok(res.socket.authorized && res.socket.encrypted);});
    const reverse=workerData.reverse;
    function receipt({d,echo},viaReverse){
      if(!s || d!==s.d || !s.sent.has(echo)) return;
      const elapsed=performance.now()-s.sent.get(echo);
      if(!viaReverse) s.primary.push(elapsed);
      if(s.received.has(echo)) return;
      s.received.add(echo);
      if(viaReverse) s.reverseWins++;
      s.latency.push(elapsed);
    }
    function confirm({d,flight}){
      if(!s || d!==s.d || flight.ack<=Math.max(s.shown,s.flight?.ack??0) || flight.ack>s.seq || flight.id!==s.id) return;
      s.flight=flight;
      paint(s.current,false);
    }
    function bridge(msg){
      if(msg.reply){
        if(socket.readyState===WebSocket.OPEN) socket.send(JSON.stringify(msg),{compress:false});
      } else if(msg.flight) confirm(msg);
      else receipt(msg,true);
    }
    reverse?.on('message',bridge);
    socket.on('close',()=>reverse?.off('message',bridge));
    socket.on('message',wire=>{
      const {command,d,id,echo,flight,done,inputs,retries,packet}=JSON.parse(wire);
      if(command){reverse?.postMessage({remoteInput:command});return;}
      if(id){
        s={id,d,draws:[],received:new Set(),primary:[],reverseWins:0,pred:createSkylinePrediction(),responses:new Map(),control:createDisplay(),clock:createLabPlayout(),arrivals:[],visible:[],buffered:[],shown:0,replica:createPhysicsReplica(),draw:createDisplay(),times:[],latency:[],sent:new Map(),seq:0,first:performance.now()};
        function input(){
          if(!s.last || s.last>=ticks-60 || performance.now()-s.first>=ticks*1000/60-1000) return;
          const seq=++s.seq,now=performance.now();
          const keys=d===3?['right',' ','left','up','right',' ','left','down']:['right',' ','left',' '];
          const key=keys[(seq-1)%keys.length];
          s.sent.set(seq,now);
          // A settled view has no time-dependent prediction. Reuse its
          // exact image and swap render targets to avoid overwriting it.
          const previous=s.pred.settled?s.image:null;
          if(previous && !raster) [s.draw,s.control]=[s.control,s.draw];
          assert.ok(s.pred.submit(seq,key,now));
          const command=[d,0,seq,key];
          socket.send(JSON.stringify(command),{compress:false});
          reverse?.postMessage({command});
          paint(s.current,false,previous);
        }
        timer=setInterval(input,250);
        return;
      }
      assert.equal(d,s.d);
      if(echo){
        receipt({d,echo},false);
        return;
      }
      if(flight){
        confirm({d,flight});
        return;
      }
      if(done){
        assert.equal(hash(s.replica.current),done);
        assert.equal(s.replica.current.snapshot.tick,ticks);
        assert.equal(inputs,s.latency.length);
        assert.equal(inputs,s.primary.length);
        assert.equal(s.last,ticks);
        assert.equal(s.shown,inputs);
        assert.ok(inputs>0 && s.times.length>1);
        const gaps=s.times.slice(1).map((t,j)=>t-s.times[j]);
        const gap95=percentile(gaps,.95),maxGap=percentile(gaps,1),rtt95=percentile(s.latency,.95);
        const elapsed=s.times.at(-1)-s.first;
        const arrival95=percentile(s.arrivals.slice(1).map((t,j)=>t-s.arrivals[j]),.95);
        assert.equal(s.buffered.length,inputs);
        const visible95=percentile(s.visible,.95),buffered95=percentile(s.buffered,.95);
        const medianSavedMs=percentile(s.buffered.map((ms,j)=>ms-s.visible[j]),.5);
        assert.ok(s.pred.settled);
        assert.equal(s.seq,inputs);
        const early=s.responses.size;
        // Count any unobserved prediction at full confirmation latency.
        const response95=percentile(s.visible.map((ms,j)=>s.responses.get(j+1)??ms),.95);
        const smooth=s.times.length>=ticks*.3 && gap95<=85 && maxGap<=250 && rtt95<=180 &&
          elapsed<=ticks*1000/60+500 && response95<=85 && early>=inputs*.95;
        const result={tier,d,remote,from:process.platform,to:peer?.platform,frames:s.times.length,
          draw95:raster?percentile(s.draws,.95):undefined,drawMax:raster?percentile(s.draws,1):undefined,
          inputs,early,response95,retries,reverseWins:s.reverseWins,primary95:percentile(s.primary,.95),arrival95,gap95,maxGap,rtt95,visible95,buffered95,medianSavedMs,elapsed:Math.round(elapsed),smooth};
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
      const ack=JSON.stringify([d,s.replica.sequence]);
      // Don't retire a round while a busy renderer still has the last
      // sample queued. Mid-round ACKs remain independent of presentation.
      if(s.replica.current?.snapshot.tick===ticks && s.last!==ticks){
        s.finalAck=()=>socket.send(ack);
      } else socket.send(ack);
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
    await raster?.terminate();
    assert.equal(results.length,2);
    return results;
  }
}

// The bitmap renderer and comparison draw must never stall another seat's
// ACKs or display clock. Start the ANSI 16 worker first.
if(workerData?.raster) pixelWorker();
else if(workerData?.tier) {
  const {base,tier,index}=workerData;
  parentPort.postMessage(await seat(base,tier,index));
  workerData.reverse?.close();
} else if(!isMainThread) await serve();
else {
  // Local channels connect the client and host workers on each machine.
  // Only network-received commands are delivered to the authoritative host.
  const channels=tiers.map(()=>new MessageChannel());
  const ports=channels.map(c=>c.port1);
  const worker=new Worker(new URL(import.meta.url),{workerData:{ports},transferList:ports,env:{...process.env,LAB_REMOTE:remote?'1':'0'}});
  const exit=once(worker,'exit');
  const [port]=await once(worker,'message');
  const base=remote?'wss://'+peer.host+':'+peer.port:'ws://127.0.0.1:'+port;
  const results=await Promise.all(tiers.map(async(tier,index)=>{
    const client=new Worker(new URL(import.meta.url),{
      workerData:{base,tier,index,reverse:channels[index].port2},transferList:[channels[index].port2],env:{...process.env,LAB_REMOTE:remote?'1':'0'}});
    const done=once(client,'exit');
    const [metrics]=await once(client,'message');
    assert.equal((await done)[0],0);
    return metrics;
  }));
  assert.equal((await exit)[0],0);
  if(remote) assert.ok(results.flat().every(r=>r.smooth),'smoothness threshold missed');
}
