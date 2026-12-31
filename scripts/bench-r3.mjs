// Real local sockets, synthetic artwork and headless display endpoints.
// Measure through decode, not just server enqueue. No network outside loopback.
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import xterm from '@xterm/headless';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {detectClient,clientDiagnostics} from '@lowtolerance/taf/term/client';
import {decodeCP437} from '@lowtolerance/taf/term/cp437';
import {indexedDisplay} from '@lowtolerance/taf/term/indexed';
import {FramePace} from '@lowtolerance/taf/term/frame-pace';
import {TerminalSession} from '@lowtolerance/taf/session';
import {Encoder} from '../packages/taf-indexed/index.mjs';
import {decodeIndexed} from '../test/fixtures/r3-idx1.js';
import {connectCaller} from './fixtures/r3-carriers.mjs';

const now=()=>performance.now();
const rounded=n=>Number(n.toFixed(2));
function percentile(samples,p) {
  const ordered=samples.slice().sort((a,b)=>a-b);
  return rounded(ordered[Math.ceil(p*ordered.length)-1]);
}
const tiers=['ansi16','indexed256','truecolor','idx1'];
const title=['kind','tier','callers','samples','bytes','p50ms','p95ms','maxMs','senderP95ms','peakRssMiB'];
const runs=[],motion=[];
const samples=20, warm=2;
let state=1;
function noise(size) {
  return Buffer.from(Array.from({length:size},()=> (state=(Math.imul(state,1664525)+1013904223)>>>0)>>>24));
}
const texture=noise(64000), cut=noise(64000), palette=noise(768);
function shift(base,x,y) {
  const pixels=Buffer.alloc(64000);
  for(let row=0;row<200;row++) for(let col=0;col<320;col++)
    pixels[row*320+col]=base[((row+y+200)%200)*320+(col+x+320)%320];
  return pixels;
}
// A repeated view, palette-only change, two-pixel pans, diagonal motion and a cut.
// Replay identical inputs across modes. Use a fresh reference per connection.
const trace=Array.from({length:samples+warm},(_,n)=>{
  const i=n===4 || n===5 ? 3 : n;
  const colors=Buffer.from(palette);
  if(n>=5) colors[7]^=255;
  return {width:320,height:200,palette:colors,indices:shift(i<13?texture:cut,2*i,i<7?0:i-7)};
});
function compare(viewers,enabled) {
  const peers=Array.from({length:viewers},()=>({encoder:new Encoder({motion:enabled})}));
  let bytes=0,peak=0;
  const costs=[];
  for(const frame of trace) for(const p of peers) {
    const start=now();
    const proposal=p.encoder.prepare(frame.palette,frame.indices);
    proposal.commit();
    costs.push(now()-start);
    bytes+=proposal.wire.length;
    p.previous=decodeIndexed(proposal.wire,p.previous);
    assert.ok(p.previous.indices.equals(frame.indices) && p.previous.palette.equals(frame.palette));
    peak=Math.max(peak,process.memoryUsage.rss());
  }
  motion.push({viewers,enabled,frames:costs.length,bytes,encodeP95ms:percentile(costs,.95),peakRssMiB:rounded(peak/1048576)});
}

async function viewer(kind,tier,id) {
  const pixels=tier==='idx1', start=Promise.withResolvers();
  const terminal=pixels?undefined:new xterm.Terminal({cols:80,rows:25,allowProposedApi:true});
  let session,caller,previous,packet,expected,received=0;
  let negotiating=pixels,query='';
  async function onConnect(transport) {
    try {
      if(pixels) {
        const caps=await detectClient(transport,{allow:{indexedGraphics:true},timeoutMs:2000});
        assert.equal(caps.indexedGraphics,true);
      } else transport.caps=tier==='ansi16' ? makeCaps('ansi') :
        makeCaps('modern',{color:tier==='indexed256'?256:'truecolor'});
      session=new TerminalSession(transport,{diagnostics:true,mouse:false});
      start.resolve();
    } catch(err) { start.reject(err); }
  }
  // One input is outstanding per viewer. Use the exact enqueued length solely
  // to delineate frames in the test, without adding any marker to the wire.
  function receive(bytes) {
    if (negotiating) {
      query+=bytes.toString('latin1');
      if(query.length<4) return;
      assert.equal(query,'\x1b[>q');
      negotiating=false;
      caller.send('\x1bP>|TAF Relay Native IDX1\x1b\\');
      return;
    }
    if (!packet) return;
    packet.parts.push(bytes);
    received+=bytes.length;
    if(received>=expected) packet.resolve(Buffer.concat(packet.parts));
  }
  function close() {
    packet=undefined;
    session?.close();
    caller?.close();
    terminal?.dispose();
  }
  try {
    caller=await connectCaller(kind,onConnect,receive);
    await start.promise;
  } catch(err) { close(); throw err; }
  // This lockstep receiver expects only frame bytes. It has no DSR parser.
  const gate=FramePace.forSession(session,{statusProbes:false});
  const display=indexedDisplay(session,{request:'auto',motion:true});
  const total=()=>clientDiagnostics(session).counters.frameBytes;
  async function run(n) {
    const frame=trace[n], ch=String.fromCharCode(97+n), hud='Seat '+id+' / '+ch+' / '+(n+1);
    const before=total();
    packet={...Promise.withResolvers(),parts:[]};
    received=0;
    expected=Infinity;
    const start=now();
    caller.send(ch);
    const key=await session.key(5000);
    assert.equal(key?.ch,ch);
    while (!gate.ready()) {
      assert.ok(now()-start<5000,'stuck presentation');
      await delay(1);
    }
    const paint=now();
    const result=display.present(frame,hud,hud);
    const sendMs=now()-paint;
    assert.equal(result,pixels?'indexed':'blocks');
    gate.sent();
    expected=total()-before;
    assert.ok(expected>0);
    const raw=await packet.promise;
    packet=undefined;
    assert.equal(raw.length,expected);
    if (pixels) {
      const data=raw.toString('ascii');
      previous=decodeIndexed(data.slice(data.indexOf('\x1b_Ga=T')),previous);
      assert.equal(previous.seq,n);
      assert.ok(previous.indices.equals(frame.indices) && previous.palette.equals(frame.palette));
    } else {
      const text=tier==='ansi16'?decodeCP437(raw):raw.toString('utf8');
      assert.ok(!text.includes('\x1b_G'));
      if(tier==='ansi16') assert.doesNotMatch(text,/[34]8;[25];/);
      await new Promise(resolve=>terminal.write(text,resolve));
      const screen=terminal.buffer.active;
      assert.ok(screen.getLine(24).translateToString(true).startsWith(hud),'wrong HUD');
      assert.ok(screen.getLine(12).translateToString(true).trim(),'empty raster');
    }
    return {ms:now()-start,sendMs,bytes:raw.length};
  }
  return {run,close};
}

async function measure(kind,tier,count) {
  const peers=[],latency=[],send=[];
  let bytes=0,peak=0;
  const timer=setTimeout(()=>{throw Error('R3 timeout '+[kind,tier,count].join('/'));},45000);
  try {
    // Establish listeners before timing. All clients then send in each round.
    for(let i=0;i<count;i++) peers.push(await viewer(kind,tier,i+1));
    for(let n=0;n<trace.length;n++) {
      const batch=await Promise.all(peers.map(p=>p.run(n)));
      if(n<warm) continue;
      peak=Math.max(peak,process.memoryUsage.rss());
      for(const result of batch) {
        latency.push(result.ms);
        send.push(result.sendMs);
        bytes+=result.bytes;
      }
    }
    runs.push([kind,tier,count,latency.length,bytes,percentile(latency,.5),
      percentile(latency,.95),percentile(latency,1),percentile(send,.95),rounded(peak/1048576)]);
  } finally {
    clearTimeout(timer);
    for(const peer of peers) peer.close();
  }
}
for(const count of [1,8]) for(const kind of ['ssh','telnet','web'])
  for(const tier of tiers) await measure(kind,tier,count);
for(const count of [1,8]) for(const enabled of [false,true]) compare(count,enabled);
console.log(JSON.stringify({os:process.platform,node:process.version,title,runs,motion}));
