// An isolated headless match. Only the test clock crosses the worker boundary.
// Each player reads and writes using its own loopback TCP connection.
import {createServer,createConnection} from 'node:net';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {createHash,randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {createGameServer,createMatchmaker,createGameReplica,createPredictor,replayGame}
  from '@lowtolerance/taf/game/multiplayer';
import {createRenderer2D} from '@lowtolerance/taf/2d';
import {vault} from '../examples/echo-vault/vault.js';
import {cells,bitmap,pixels} from '../examples/echo-vault/art.js';

const seed=17,host='127.0.0.1';
const tiers=['ansi16','indexed256','truecolor','graphics'];
const send=(socket,value)=>socket.write(JSON.stringify(value)+'\n');
const lines=socket=>createInterface({input:socket,crlfDelay:Infinity});

async function serve(tickets) {
  const lobby=createMatchmaker({size:4});
  for (const ticket of tickets.slice(0,4)) {
    assert.ok(lobby.join(ticket));
    assert.ok(lobby.ready(ticket));
  }
  const game=createGameServer({...vault(seed).rules,spectatorDelay:2,historyTicks:10});
  const seats=new Map(lobby.take().map(key=>[key,game.join(key)]));
  seats.set(tickets[4],game.join(tickets[4],{spectator:true}));
  const server=createServer(socket=>{
    socket.setNoDelay(true);
    socket.setTimeout(10000,()=>socket.destroy());
    let link;
    socket.on('error',()=>socket.destroy());
    socket.on('close',()=>link?.disconnect());
    const reader=lines(socket);
    reader.on('error',()=>socket.destroy());
    reader.on('line',line=>{
      if (line.length>512) return socket.destroy();
      let data;
      try { data=JSON.parse(line); } catch { return socket.destroy(); }
      if (!link) {
        if (typeof data!=='string') return socket.destroy();
        link=seats.get(data)??game.resume(data);
        if (!link) return socket.destroy();
        seats.delete(data);
      } else if (data?.op==='disconnect') {
        send(socket,link.disconnect());
        return socket.end();
      } else if (data?.op==='input') {
        return send(socket,link.input(data.seq,data.action,data.seen));
      } else if (data?.op==='read') {
        if (data.ack && !link.ack(data.ack)) return socket.destroy();
        if (data.resync) link.resync();
      } else return socket.destroy();
      send(socket,{id:link.id,next:link.next,processed:link.processed,packet:link.read()});
    });
  });
  server.listen(0,host);
  await once(server,'listening');
  parentPort.postMessage({port:server.address().port,state:game.state});
  parentPort.on('message',op=>{
    if (op==='step') parentPort.postMessage(game.step());
    else {
      parentPort.postMessage(game.recordingData());
      game.close();
      server.close();
      parentPort.close();
    }
  });
}

async function run() {
  const tickets=Array.from({length:5},()=>randomUUID());
  const worker=new Worker(new URL(import.meta.url),{workerData:tickets});
  const sockets=new Set();
  const trace=createHash('sha256'),audio=createHash('sha256');
  const frames=tiers.map(()=>createHash('sha256'));
  const samples=tiers.map(()=>0);
  const timeout=AbortSignal.timeout(30000);
  async function clock(op) {
    const waiting=once(worker,'message',{signal:timeout});
    if (op) worker.postMessage(op);
    return (await waiting)[0];
  }
  async function connect(port,i) {
    const socket=createConnection({host,port});
    sockets.add(socket);
    socket.setNoDelay(true);
    socket.setTimeout(10000,()=>socket.destroy());
    await once(socket,'connect');
    const reader=lines(socket)[Symbol.asyncIterator]();
    async function ask(value) {
      send(socket,value);
      const next=await reader.next();
      assert.ok(!next.done,'unexpected disconnect');
      return JSON.parse(next.value);
    }
    const hello=await ask(tickets[i]);
    assert.equal(hello.id,(i+1)%5);
    const view=createGameReplica();
    if (hello.packet) {
      assert.equal(hello.packet.base,0);
      assert.ok(view.apply(hello.packet));
    }
    const level=vault(seed);
    const predictor=i===4?null:createPredictor({initial:view.state.entities[i],
      sequence:hello.processed,step:level.move});
    return {socket,ask,view,level,predictor,seq:hello.next,processed:hello.processed,
      renderer:createRenderer2D({...pixels,tier:'graphics'})};
  }
  try {
    const {port,state}=await clock();
    const history=[state];
    const clients=await Promise.all(tickets.map((_,i)=>connect(port,i)));
    assert.equal(clients[4].view.state,null);
    assert.equal(await clients[4].ask({op:'input',seq:1,action:'up',seen:0}),false);
    let dropped=0,corrected=0,deltas=0;
    for (let t=1;t<=60;t++) {
      if (t===5) {
        const old=clients[2];
        assert.equal(await old.ask({op:'disconnect'}),true);
        old.socket.end();
        clients[2]=await connect(port,2);
        assert.equal(clients[2].seq,old.seq);
        assert.deepEqual(clients[2].view.state,old.view.state);
      }
      await Promise.all(clients.slice(0,4).map(async(c,i)=>{
        const {view,level,predictor}=c;
        const action=level.guide(view.state.entities[i]);
        const seq=c.seq++;
        // Force one wrong guess. The authoritative frame must correct it.
        assert.ok(predictor.predict(seq,t===1 && i===0?'wait':action));
        assert.equal(await c.ask({op:'input',seq,action,seen:view.state.tick}),true);
      }));
      const next=await clock('step');
      history.push(next);
      trace.update(JSON.stringify(next));
      const received=await Promise.all(clients.map(async(c,i)=>{
        // Discard one packet above TCP and withhold its ACK. Later explicitly
        // request a fresh keyframe on a different connection.
        if (t===8 && i===1) {
          assert.ok((await c.ask({op:'read'})).packet.base);
          dropped++;
        }
        return c.ask({op:'read',ack:c.view.revision,resync:t===12 && i===3});
      }));
      for (const [i,{packet,processed}] of received.entries()) {
        const {view,level,renderer,predictor}=clients[i];
        if (i===4 && t<2) { assert.equal(packet,null); continue; }
        if (t===12 && i===3) assert.equal(packet.base,0);
        if (packet.base) deltas++;
        assert.ok(view.apply(packet));
        assert.deepEqual(view.state,history[i===4?t-2:t]);
        if (i===4) continue;
        const me=view.state.entities[i];
        if (predictor.state.x!==me.x || predictor.state.y!==me.y) corrected++;
        assert.equal(processed,t);
        assert.ok(predictor.reconcile(processed,me));
        assert.deepEqual(predictor.state,me);
        const slot=(i+Math.floor((t-1)/6))%4;
        samples[slot]++;
        const frame=frames[slot];
        if (slot===3) frame.update(bitmap(level,view.state,i+1,true,renderer).pixels);
        else {
          const board=cells(level,view.state,i+1,true,tiers[slot]);
          frame.update(board.ch.join('')).update(board.fg).update(board.bg);
        }
        const cue=level.cue(me);
        assert.ok(cue.caption);
        audio.update(cue.caption).update(level.sonar(me));
      }
      if (next.meta.safe===4) break;
    }
    assert.equal(history.at(-1).meta.safe,4);
    assert.equal(corrected,1);
    assert.ok(deltas>80 && dropped===1);
    const recorded=JSON.parse(JSON.stringify(await clock('finish')));
    let played=0;
    const replay=replayGame(recorded,{...vault(seed).rules,onFrame:frame=>{
      assert.deepEqual(frame,history[++played]);
    }});
    assert.deepEqual(replay,history.at(-1));
    assert.equal(played,history.length-1);
    console.log(JSON.stringify({os:process.platform,node:process.version,players:4,spectators:1,
      reconnects:1,dropped,corrected,deltas,played,samples,trace:trace.digest('hex'),
      audio:audio.digest('hex'),frames:frames.map(h=>h.digest('hex'))}));
  } finally {
    for (const socket of sockets) socket.destroy();
    await worker.terminate();
  }
}

if (isMainThread) await run();
else await serve(workerData);
