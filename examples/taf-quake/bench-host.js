// Disposable internet benchmark only. No game data or account state is
// served. Direct TLS binds only to the isolated benchmark peer interface.
import {createHash} from 'node:crypto';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {serve} from './web.js';
import {createQuake} from './index.js';

const [engine,dataDir,origin,digest]=process.argv.slice(2);
const direct=origin==='https://10.189.91.1:32123';
const tls=direct?{key:await readFile(process.env.TAF_TEST_KEY),cert:await readFile(process.env.TAF_TEST_CERT)}:undefined;
const digests=digest?.split(',')??[];
if((!direct && !/^https:\/\/[a-z0-9-]+\.(?:trycloudflare\.com|app\.lhr\.life|run\.pinggy-free\.link)$/.test(origin))||!digests.length || digests.length>8 || !digests.every(d=>/^[a-f0-9]{64}$/.test(d)))
  throw Error('Expected isolated test origin and one-run cookie digest');
const saveDir=await mkdtemp(join(tmpdir(),'taf-wan-'));
// Reset high-water marks at each accepted input probe, keeping the
// previous frame time so a stall spanning two probes is still recorded.
function measure(){
  let last, gap=0, queue=0, audio=0, video=0;
  return {
    rejectAudio(){audio++;},
    rejectVideo(){video++;},
    frame(bytes){
      const now=performance.now();
      if(last!==undefined)gap=Math.max(gap,now-last);
      queue=Math.max(queue,bytes);
      last=now;
    },
    read(){
      const result={at:performance.now(),gap:Math.round(gap),queue,audio,video};
      gap=queue=audio=video=0;
      return result;
    }
  };
}
let host;
try{
  const game=await createQuake({engine,dataDir,saveDir,map:'lq_e0m1',maxPlayers:8,port:29817});
  const stats=[],active=new Map();
  host=await serve({...game,run(session,caller){
    const info={audioRejected:0,videoRejected:0};
    stats.push(info);
    active.set(caller.id,info);
    return game.run(session,{...caller,
      ready(state){info.engine=state.stats;caller.ready(state);},
      audioSink(b){const ok=caller.audioSink(b);if(!ok)info.audioRejected++;return ok;},
      pixelSink(b){const ok=caller.pixelSink(b);if(!ok)info.videoRejected++;return ok;}
    });
  }},{benchmark:{localPeer:direct && process.env.TAF_LOCAL_PEER==='1',tls,origin,measure,occupied:()=>game.occupied(),disconnected(id){
    const info=active.get(id);
    if(info)info.beforeClose=[info.audioRejected,info.videoRejected];
  },authorize(req){
    const token=/(?:^|;\s*)__Host-taf=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie??'')?.[1];
    return !!token && digests.includes(createHash('sha256').update(token).digest('hex'));
  }}});
  console.log('Ready');
  let peak=0;
  for(let i=0;i<480;i++){
    await new Promise(resolve=>setTimeout(resolve,1000));
    peak=Math.max(peak,game.occupied());
    if(peak===8 && !game.occupied())break;
  }
  console.log('ServerTotals',JSON.stringify(stats));
  if(peak!==8)throw Error('Did not reach eight players');
}finally{
  await host?.close();
  await rm(saveDir,{recursive:true,force:true});
}
