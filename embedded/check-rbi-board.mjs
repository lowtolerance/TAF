// Visit a running RBI service and act like several kinds of caller. Works with
// a board on its own access point, the emulator or the desktop demo.
//   node embedded/check-rbi-board.mjs 192.168.4.1
// Presses Select twice, so the focused pedal ends as it began.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {connect} from 'node:net';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {crc32} from 'node:zlib';
import {setup} from './rbi.mjs';

const root=resolve(process.env.TAF_RBI_ROOT ?? fileURLToPath(new URL('../../RBI',import.meta.url)));
if (!process.argv[2] || !existsSync(join(root,'engine.mjs'))) {
  console.error('Usage: node embedded/check-rbi-board.mjs HOST [PORT]. Needs an RBI checkout, see esp32s3/RBI.md.');
  process.exit(1);
}
const {Engine}=await import(pathToFileURL(join(root,'engine.mjs')));
const host=process.argv[2], port=+(process.argv[3] ?? 4766);
const ID='\x1bP>|TAF Relay Native IDX1 RBI1\x1b\\';
const wait=ms=>new Promise(ok=>setTimeout(ok,ms));

// Read one complete message from the front of a buffer.
function take(buffer) {
  let at=0, data='', prefix;
  for (;;) {
    const end=buffer.indexOf('\x1b\\',at);
    if (end<0) return;
    const f=buffer.subarray(at+2,end).toString('latin1').split(';');
    assert.equal(f[0],'RBI1');
    prefix??=f.slice(0,4).join(';')+';';
    data+=f[6];
    at=end+2;
    if (f[5]==='0') break;
  }
  const all=Buffer.from(data,'base64'), body=all.subarray(0,-4), [,kind,session,sequence]=prefix.split(';');
  assert.equal(all.readUInt32LE(body.length),crc32(body,crc32(prefix)),'checksum');
  return {kind,session:+session,sequence:+sequence,body,size:at};
}

function caller({frame,recover}={}) {
  return new Promise((done,fail)=>{
    const socket=connect(port,host), stats={frames:0,bytes:0,first:0,setups:0,gaps:[]};
    let buffer=Buffer.alloc(0), engine, last, started;
    const finish=()=>{ socket.destroy(); stats.seconds=(performance.now()-started)/1000; done(stats); };
    socket.setNoDelay(true);
    socket.setTimeout(15000,()=>{ socket.destroy(); fail(Error('No reply for 15 seconds')); });
    socket.on('error',fail).on('close',()=>fail(Error('The service hung up'))).on('data',d=>{
      try {
        stats.bytes+=d.length;
        buffer=Buffer.concat([buffer,d]);
        if (buffer.subarray(0,4).toString()==='\x1b[>q') { buffer=buffer.subarray(4); socket.write(ID,'latin1'); }
        for (let m;(m=take(buffer));) {
          buffer=buffer.subarray(m.size);
          if (m.kind==='S') {
            stats.setups++;
            engine=new Engine(setup);
            socket.write(`\x1b_RBI1;A;${m.session};0\x1b\\`);
            continue;
          }
          const now=performance.now();
          if (last) stats.gaps.push(now-last);
          started??=last=now;
          last=now;
          stats.first||=m.size;
          const {picture}=engine.frame(m.body);
          if (++stats.frames===recover) socket.write(`\x1b_RBI1;N;${m.session};${m.sequence}\x1b\\`);
          if (frame(stats.frames,picture,socket)) return finish();
        }
      } catch (e) { socket.destroy(); fail(e); }
    });
  });
}
// The lower half of the focused box holds still until a control changes.
const words=p=>p.slice(setup.size[0]*196,setup.size[0]*208).join();

let before, toggled;
const seen=await caller({frame(n,picture,socket) {
  if (n===120) { before=words(picture); socket.write('\r'); }
  if (n===180) { toggled=words(picture); socket.write('\r'); }
  if (n===240) { assert.equal(words(picture),before); return true; }
}});
assert.notEqual(toggled,before,'Select did not reach the pedal. Is the pedalboard open and active?');
const gaps=seen.gaps.sort((a,b)=>a-b), fps=(seen.frames-1)/seen.seconds;
console.log(`Scene: ${seen.frames} frames at ${fps.toFixed(1)} fps, first ${seen.first} B, ${(seen.bytes*8/seen.seconds/1000).toFixed(0)} kbit/s. Frame gap p50 ${gaps[gaps.length>>1].toFixed(1)} ms, p99 ${gaps[Math.floor(gaps.length*.99)].toFixed(1)} ms.`);

const again=await caller({recover:30,frame:n=>n===90});
assert.equal(again.setups,2);
console.log('Recovery: a lost client got a new setup and all artwork.');

await new Promise((done,fail)=>{
  const socket=connect(port,host);
  let text='';
  socket.setTimeout(8000,()=>fail(Error('No text fallback')));
  socket.on('error',fail).on('data',d=>{
    text+=d;
    if (text.includes('PEDALBOARD') && text.includes('Reverb')) { assert(!text.includes('RBI1')); socket.destroy(); done(); }
  });
});
console.log('Text: a plain terminal got the cell view.');

// Callers that send nonsense or vanish must not block the next one.
let seed=99;
for (let i=0;i<4;i++) {
  const socket=connect(port,host);
  socket.on('error',()=>{});
  await new Promise(ok=>socket.once('connect',ok).once('error',ok));
  socket.write(ID,'latin1');
  for (let j=0;j<20;j++) {
    // No arrows, tabs or returns, so the pedal stays as it was.
    socket.write(Buffer.from(Array.from({length:200},()=>(seed=seed*48271%2147483647)&255).filter(b=>![8,9,10,13,65,66,67,68,90,127].includes(b))));
    await wait(5);
  }
  socket.destroy();
}
const start=performance.now(), after=await caller({frame:n=>n===30});
assert.equal(after.frames,30);
console.log(`Abuse: four callers sending garbage were dropped. The next caller drew after ${((performance.now()-start)/1000).toFixed(1)} s.`);
