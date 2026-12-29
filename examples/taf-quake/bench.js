import {encodePCM} from './pcm-codec.js';
// Real native clients, TerminalSession output measured at the byte writer.
// This deliberately excludes the physical link, display and speaker.
import {monitorEventLoopDelay} from 'node:perf_hooks';
import {setTimeout as sleep} from 'node:timers/promises';
import {tmpdir} from 'node:os';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {meter} from './baseline.js';
import {createService} from './service.js';

const [engine,dataDir,map='start',rule='dm',mode='web',seconds='4',port='29500']=process.argv.slice(2);
if(!engine||!dataDir||!(+seconds>=1&&+seconds<=60)) throw Error(
  'node bench.js ENGINE DATA [MAP] [solo|dm|team|coop] [indexed|legacy|web|sixel|ansi] [SECONDS] [PORT] [eight]');
const saveDir=await mkdtemp(join(tmpdir(),'tafq-bench-'));
const game=await createService({engine,dataDir,map,saveDir,port:Number(port),maxPlayers:8});
const rounded=n=>Math.round(n*10)/10;
async function run(count) {
  const direct=mode==='indexed'||mode==='legacy';
  const clients=Array.from({length:count},()=>({...meter(direct?'web':mode),audioBytes:0}));
  const running=clients.map((c,i)=>{
    const {promise,resolve,reject}=Promise.withResolvers();
    c.ready=promise;
    const task=game.play(c.session,{
      id:'bench'+i,name:'Bench'+i,
      pixelSink:direct?bytes=>c.transport.write(bytes):undefined,deltaPixels:mode==='indexed',
      audioSink:pcm=>{
        c.audioBytes+=mode==='indexed'?encodePCM(pcm).byteLength:pcm.length+1;
        return true;
      },
      ready:info=>{Object.assign(c,info);resolve();}
    },{rule,team:i%2+1});
    task.catch(reject);
    return task;
  });
  let motion;
  const loop=monitorEventLoopDelay({resolution:5});
  try {
    await Promise.all(clients.map(c=>c.ready));
    let turn=0;
    motion=setInterval(()=>{
      turn++;
      for(const {session} of clients) {
        session.post({name:'mouse',dx:turn%20<10?55:-55,dy:0,buttons:turn%12===1?1:0});
        if(turn%8===0) session.post({name:'char',ch:'w'});
      }
    },50);
    await sleep(500);
    const before=clients.map(c=>({...c.stats,bytes:c.transport.bytes,audio:c.audioBytes}));
    const start=performance.now(),cpu=process.cpuUsage();
    loop.enable();
    await sleep(+seconds*1000);
    loop.disable();
    const used=process.cpuUsage(cpu), duration=(performance.now()-start)/1000;
    const delta=key=>clients.map((c,i)=>(c.stats[key]-before[i][key])/duration);
    const fps=delta('shown'),raw=delta('received');
    const avg=values=>rounded(values.reduce((a,b)=>a+b,0)/count);
    const bytes=clients.map((c,i)=>(c.transport.bytes-before[i].bytes)/duration);
    const audio=clients.map((c,i)=>(c.audioBytes-before[i].audio)/duration);
    let clientRSSMiB;
    if(process.platform==='linux') {
      const rss=await Promise.all(clients.map(async c=>Number((await readFile('/proc/'+c.pid+'/status','utf8')).match(/VmRSS:\s+(\d+)/)[1])/1024));
      clientRSSMiB=avg(rss);
    }
    console.log(JSON.stringify({count,rule,mode,sourceFPS:avg(raw),avgFPS:avg(fps),minFPS:rounded(Math.min(...fps)),
      KBpsPerCaller:avg(bytes.map(n=>n/1000)),pcmKBps:avg(delta('pcmBytes').map(n=>n/1000)),
      audioKBps:avg(audio.map(n=>n/1000)),
      totalMbps:rounded(bytes.reduce((v,n,i)=>v+n+audio[i],0)*8/1e6),
      nodeCPUPercent:rounded((used.user+used.system)/duration/10000),nodeRSSMiB:rounded(process.memoryUsage().rss/1048576),
      clientRSSMiB,frames:clients.map((c,i)=>c.stats.shown-before[i].shown),
      loopMaxMs:rounded(loop.max/1e6),shed:clients.map((c,i)=>c.stats.shed-before[i].shed),
      loopP95ms:rounded(loop.percentile(95)/1e6)}));
  } finally {
    loop.disable();
    clearInterval(motion);
    for(const {session} of clients) session.post({name:'escape'});
    const done=await Promise.allSettled(running);
    for(const {session} of clients) session.close();
    for(const r of done) if(r.status==='rejected') throw r.reason;
  }
}
try {for(const n of (process.argv[9]==="eight"?[8]:[1,2,4,8])) await run(n);}
finally {await game.close();await rm(saveDir,{force:true,recursive:true});}
