// Disposable loopback listeners. No board credentials, persistent saves or external services.
import net from 'node:net';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
import ssh2 from 'ssh2';
import {sshTransport} from '../../src/transport/ssh.js';
import {telnetTransport} from '../../src/transport/telnet.js';
import {TerminalSession} from '../../src/session/index.js';
import {createQuake} from './index.js';

const [engine,data,protocol,seconds='15',profile='mixed']=process.argv.slice(2);
assert.ok(['ssh','telnet'].includes(protocol));
const ssh=protocol==='ssh',host='127.0.0.1',password=randomUUID();
const hostKeys=[ssh2.utils.generateKeyPairSync('ed25519').private];
const saveDir=await mkdtemp(join(tmpdir(),'q10-'));
const game=await createQuake({engine:resolve(engine),dataDir:resolve(data),saveDir,map:'lq_e0m1',
  fps:30,maxPlayers:8,port:29862,log:s=>{if(/Error:/.test(s)) console.error(s);}});
const sessions=[],clients=[],peers=[],jobs=[],ready=new Set();
function accept(t){
  const session=new TerminalSession(t);
  const id='player'+sessions.push(session);
  jobs.push(game.run(session,{id,name:id,ready:({pid})=>{if(pid)ready.add(id);}})
    .catch(e=>{if(!session.closed)throw e;}));
}
const server=net.createServer(s=>ssh
  ? sshTransport(s,{Server:ssh2.Server,hostKeys,authenticate:async a=>a.password===password},accept)
  : telnetTransport(s,{allowPlaintext:true},accept));
async function connect(i){
  const term=profile==='classic'?'ansi':['ansi','xterm','xterm-256color','xterm-direct'][i%4];
  const port=server.address().port;
  let stream;
  if(ssh){
    const client=new ssh2.Client();
    peers.push(client);
    client.connect({host,port,username:'test'+i,password});
    await once(client,'ready');
    stream=await new Promise((ok,no)=>client.shell({term,cols:80,rows:25},(e,s)=>e?no(e):ok(s)));
  }else{
    stream=net.connect(port,host);
    await once(stream,'connect');
    stream.write(Buffer.from([255,251,24,255,251,31,255,250,31,0,80,0,25,255,240,
      255,250,24,0,...Buffer.from(term),255,240]));
  }
  const c={stream,term,bytes:0,frames:0,hud:false};
  let tail='';
  stream.on('data',buf=>{
    c.bytes+=buf.length;
    const str=tail+buf.toString('latin1');
    c.frames+=str.split('\x1b[?25l').length-1;
    c.hud ||= str.includes('Armor');
    tail=str.slice(-5);
  });
  clients.push(c);
}
async function until(test){
  const end=Date.now()+32000;
  while(!test()){assert.ok(Date.now()<end,'timeout '+sessions.length+' sessions '+ready.size+' ready');await wait(50);}
}
let input;
try{
  server.listen(0,host);await once(server,'listening');
  await Promise.all(Array.from({length:8},(_,i)=>connect(i)));
  await until(()=>clients.every(c=>c.frames));
  clients.forEach(c=>c.stream.write('3'));
  await until(()=>ready.size===8);
  let tick=0;
  input=setInterval(()=>{for(const c of clients)c.stream.write(['w','f','\x1b[C','d'][tick%4]);tick++;},140);
  await wait(1500);
  clients.forEach(c=>{c.bytes=c.frames=0;});
  const start=performance.now();
  await wait(Number(seconds)*1000);
  const duration=(performance.now()-start)/1000;
  const results=clients.map(c=>[c.term,+(c.frames/duration).toFixed(2),Math.round(c.bytes/duration),c.hud]);
  console.log('Q10',process.platform,protocol,profile,JSON.stringify(results));
  assert.equal(game.occupied(),8);
  for(const s of sessions)assert.match(s.screen.ch.slice(-s.cols).join(''), /^HP -?[0-9]+ +Armor [0-9]+ +Ammo [0-9]+ +Frags -?[0-9]+/);
  assert.ok(clients.every(c=>c.hud),"missing HUD");
  assert.ok(clients.every(c=>c.frames>duration*2));
}finally{
  clearInterval(input);
  server.close();
  sessions.forEach(s=>s.close());
  clients.forEach(c=>c.stream.destroy());
  peers.forEach(p=>p.end());
  await game.close();await Promise.allSettled(jobs);
  await rm(saveDir,{recursive:true,force:true});
}
