// Measure distinct visible canvas updates, at most one per browser animation
// frame. This excludes overwritten writes and does not measure panel scanout.
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {serve} from './web.js';
import {createQuake} from './index.js';

const [engine,dataDir,deps='.',seconds='60',port='29817']=process.argv.slice(2);
const sound=process.argv[7]!=='video-only';
const external=engine==="--board";
const remote=engine==='--internet';
const direct=remote && dataDir==='https://10.189.91.1:32123';
const args=['--disable-gpu'];
if(direct){
  const pin=process.env.TAF_TEST_PIN;
  assert.match(pin,/^[a-zA-Z0-9+/]{43}=$/);
  args.push('--ignore-certificate-errors-spki-list='+pin);
}
if(remote && !direct && !/^https:\/\/[a-z0-9-]+\.(?:trycloudflare\.com|app\.lhr\.life|run\.pinggy-free\.link)$/.test(dataDir))throw Error('Invalid test origin');
const ticket=remote?(await readFile(process.argv[8],'utf8')).trim():null;
const duration=Number(seconds)*1000;
assert.ok(duration>=5000 && duration<=120000);
const mixed=direct && process.argv.includes('--profiles');
const shard=mixed?Number(process.env.TAF_Q7_SHARD??0):0;
assert.ok(Number.isInteger(shard) && shard>=0 && shard<=4);
const slots=shard?[shard-1,shard+3]:[0,1,2,3,4,5,6,7];
const {chromium,webkit,devices}=createRequire(resolve(deps,'package.json'))('playwright-core');
const launch=()=>chromium.launch(process.env.TAF_CHROMIUM?
  {executablePath:process.env.TAF_CHROMIUM,args}:{channel:'chrome',args});
const browser=await launch();
const browsers=[browser];
const processes=external?(process.env.TAF_SPLIT_BROWSER==='8'?8:process.env.TAF_SPLIT_BROWSER?2:1):1;
const mobile=mixed && !process.argv.includes('--chrome-only') ? await webkit.launch() : null;
const saveDir=await mkdtemp(join(tmpdir(),'tafq-fps-'));
let host,adapter;
const errors=[];
try {
  const game=external||remote?null:await createQuake({engine,dataDir,saveDir,map:'lq_e0m1',maxPlayers:8,port:Number(port)});
  const stats=[];
  adapter=process.env.TAF_BOARD_FIXTURE ? await import(process.env.TAF_BOARD_FIXTURE) : null;
  if(external)assert.ok(adapter?.enter && adapter.origin===dataDir,'Expected a local board fixture matching the board origin');
  const boardOrigin=adapter?.origin??(process.argv.includes('--admission')?'http://127.0.0.1:8080':undefined);
  host=external||remote?{url:dataDir,close(){}}:await serve({...game,run(session,caller) {
    const counts={audioRejected:0,videoRejected:0};
    stats.push(counts);
    return game.run(session,{...caller,
      ready(info){counts.engine=info.stats;caller.ready(info);},
      pixelSink(data){
        const accepted=caller.pixelSink(data);
        if(!accepted)counts.videoRejected++;
        return accepted;
      },
      audioSink(data){
        const accepted=caller.audioSink(data);
        if(!accepted)counts.audioRejected++;
        return accepted;
      },
    });
  }},{boardOrigin});
  function instrument({remote,external}){
    if(external && window===window.top)return;
    const trace=window.trace={draw:[],visible:[],ticks:[],wire:[],audio:[],hidden:0};
    // Tap the actual mix just before the destination. No test signal or
    // change to the playback path. Sample each channel independently.
    trace.peaks=[];
    trace.latency=[];
    trace.sent=[];
    const connect=AudioNode.prototype.connect;
    const tapped=new WeakMap();
    AudioNode.prototype.connect=function(destination,...args){
      if(destination instanceof AudioDestinationNode && !tapped.has(this.context)){
        trace.node=this.constructor.name;
        const split=this.context.createChannelSplitter(2);
        const samples=[];
        const meters=[0,1].map(channel=>{
          const meter=this.context.createAnalyser();
          meter.fftSize=512;
          split.connect(meter,channel);
          const data=new Float32Array(meter.fftSize);
          samples.push(data);
          return ()=>{
            meter.getFloatTimeDomainData(data);
            let peak=0;
            for(const sample of data)peak=Math.max(peak,Math.abs(sample));
            return peak;
          };
        });
        tapped.set(this.context,split);
        setInterval(()=>{
          const left=meters[0](),right=meters[1]();
          let delta=0;
          for(let i=0;i<samples[0].length;i++)
            delta=Math.max(delta,Math.abs(samples[0][i]-samples[1][i]));
          trace.peaks.push([performance.now(),left,right,delta]);
        },100);
      }
      // The fallback mixer creates a new short-lived source for each
      // buffer. Meter every source feeding this context's destination.
      if(destination instanceof AudioDestinationNode)
        connect.call(this,tapped.get(this.context));
      return connect.call(this,destination,...args);
    };
    const proto=CanvasRenderingContext2D.prototype,put=proto.putImageData;
    proto.putImageData=function(...args){
      const result=put.apply(this,args);
      if(this.canvas.id==='image') trace.draw.push(performance.now());
      return result;
    };
    window.WebSocket=class extends WebSocket {
      constructor(...args){
        super(...args);
        if(remote){
          let sequence=0;
          const sent=new Map(),reports=new Map();
          this.addEventListener('message',({data})=>{
            if(typeof data!=='string')return;
            const {probe,host}=JSON.parse(data);
            if(host && sent.has(probe))reports.set(probe,host);
          });
          this.addEventListener('input-reply',event=>{
            const now=performance.now(),start=sent.get(event.detail);
            if(start!==undefined)trace.latency.push([start,now-start,reports.get(event.detail)]);
            reports.delete(event.detail);
            sent.delete(event.detail);
          });
          this.send=value=>{
            const packet=JSON.parse(value);
            if(packet.t==='x' && packet.d?.phase==='press'){
              packet.d.probe=++sequence;
              sent.set(sequence,performance.now());
              trace.sent.push(performance.now());
              value=JSON.stringify(packet);
            }
            super.send(value);
          };
        }
        const count=data=>{
          if(typeof data==='string')return;
          const b=new Uint8Array(data);
          if(b[0]===1||b[0]===2)trace.wire.push([performance.now(),b.length]);
          if(b[0]===0||b[0]===3)trace.audio.push([performance.now(),b.length]);
        };
        this.addEventListener('message',e=>count(e.data));
        this.addEventListener('stream-packet',e=>{trace.streaming=true;count(e.detail);});
      }
    };
    let seen=0;
    function sample(){
      trace.ticks.push(performance.now());
      const canvas=document.getElementById('image');
      if(trace.draw.length!==seen && canvas && !canvas.hidden){
        if(document.hidden) trace.hidden++;
        else trace.visible.push(performance.now());
        seen=trace.draw.length;
      }
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  }
  const pages=[];
  let activation=Promise.resolve();
  async function openCaller(i) {
    const profile=mixed?(i<4?'Desktop Chrome':i<6?'iPhone 13':'iPad (gen 7)'):null;
    const touch=mixed && i>=4;
    const engine=touch && mobile?mobile:browsers[Math.floor(i*processes/8)];
    const config=adapter?{viewport:{width:1000,height:720}}:profile?{...devices[profile]}:{hasTouch:true,viewport:{width:640,height:520}};
    if(profile)assert.ok(config.viewport,profile);
    // For WebKit the isolated peer is authenticated by WireGuard. The
    // runner verifies the certificate pin before opening any contexts.
    if(engine===mobile)config.ignoreHTTPSErrors=true;
    const context=await engine.newContext(config);
    if(remote) await context.addCookies([{name:'__Host-taf',value:ticket,url:host.url+'/',secure:true,httpOnly:true,sameSite:'Lax'}]);
    await context.addInitScript(instrument,{remote,external});
    let p=await context.newPage();
    p.on('worker',w=>console.log('Worker',i,new URL(w.url()).pathname));
    if(profile)console.log('Profile',i,profile,engine.version(),config.viewport);
    p.on('pageerror',e=>{errors.push(e.message);console.error('Page error',i,e.message);});
    if(remote) {
      if(dataDir.endsWith('.run.pinggy-free.link'))
        await context.setExtraHTTPHeaders({'X-Pinggy-No-Screen':'1'});
      p.on('websocket',ws=>ws.on('socketerror',err=>console.log('Socket error',i,err)));
      p.on('response',r=>!r.url().endsWith('/benchmark-ping') && console.log('HTTP',i,r.status(),new URL(r.url()).pathname));
      p.on('requestfailed',r=>console.log('Request failed',i,r.failure()?.errorText));
    }
    const visit=adapter?await adapter.enter(host,i,saveDir,context):boardOrigin?host.admit({id:'test-'+i,name:'Caller'+i}):null;
    const response=await p.goto(visit?.url??host.url,{timeout:90000});
    assert.equal(response.status(),200);
    await visit?.login?.(p);
    if(visit?.frame){
      const page=p;
      p=await (await page.waitForSelector(visit.frame)).contentFrame();
      p.keyboard=page.keyboard;
      p.bringToFront=()=>page.bringToFront();
    }
    await p.waitForFunction(()=>document.querySelector('#status')?.textContent==='Connected');
    await (activation=activation.then(async()=>{
    await p.bringToFront();
    if(sound) {
      if(external){
        for(let tries=0;tries<3;tries++){
          await p.locator('#sound').click();
          if(await p.waitForFunction(()=>document.querySelector('#sound').textContent==='Mute',null,{timeout:1800}).catch(()=>false))break;
        }
      }
      else if(adapter || (mixed && !touch))await p.locator('#sound').click();
      else await p.locator('#sound').tap();
      await p.getByRole('button',{name:'Mute',exact:true}).waitFor({timeout:remote?30000:8000}).catch(async e=>{console.log('audio',i,await p.evaluate(()=>[document.hidden,document.querySelector('#status').textContent,document.querySelector('#sound').textContent]));throw e});
    }
    }));
    pages[slots.indexOf(i)]=p;
    if(remote)console.log('Ready',i,await p.title());
    else if(!external)await joinGame(p);
  }
  if(external){
    for(let i=1;i<processes;i++)browsers.push(await launch());
    for(let i=0;i<8;i+=2)await Promise.all(slots.slice(i,i+2).map(openCaller));
  }
  else for(const i of slots)await openCaller(i);
  async function joinGame(p){
    if(mixed && slots[pages.indexOf(p)]>=4)await p.getByRole('button',{name:'3',exact:true}).tap();
    else await p.keyboard.press('3');
    await p.locator('#image').waitFor();
  }
  // Finish downloading all clients before any of them starts streaming.
  if(remote)await Promise.all(pages.map(joinGame));
  if(external)for(const page of pages){await page.bringToFront(); await joinGame(page);}
  if(game)assert.equal(game.occupied(),8);
  await Promise.all(pages.map((p,i)=>p.evaluate(i=>{
    let tick=i;
    setInterval(()=>{
      const key=['ArrowLeft','w','ArrowRight','f'][tick++%4];
      const init={key,code:key.length===1?'Key'+key.toUpperCase():key,bubbles:true};
      window.dispatchEvent(new KeyboardEvent('keydown',init));
      setTimeout(()=>window.dispatchEvent(new KeyboardEvent('keyup',init)),110);
    },160);
  },slots[i])));
  const occupancy=()=>pages[0].evaluate(async()=>await (await fetch('/benchmark-running')).json());
  if(shard){
    const deadline=Date.now()+100000;
    while(await occupancy()!==8){
      assert.ok(Date.now()<deadline,'Expected all eight callers to join');
      await new Promise(resolve=>setTimeout(resolve,300));
    }
    console.log('All eight joined',Date.now());
  }
  if(remote && shard<=1)await pages[0].evaluate(()=>{
    const log=window.trace.control=[];
    async function ping(){
      const t=performance.now();
      try{
        const response=await fetch('/benchmark-ping',{cache:'no-store',signal:AbortSignal.timeout(10000)});
        log.push([t,performance.now()-t,response.status===204]);
      }catch{log.push([t,performance.now()-t,false]);}
      setTimeout(ping,500);
    }
    ping();
  });
  const start=Date.now()+3500;
  await new Promise(done=>setTimeout(done,duration+4000));
  const rows=await Promise.all(pages.map(p=>p.evaluate(({start,duration})=>{
    const {visible,ticks,wire,audio,draw,hidden}=window.trace;
    const begin=start-performance.timeOrigin;
    const within=t=>t>=begin && t<begin+duration;
    const times=visible.filter(within),v=wire.filter(([t])=>within(t)),a=audio.filter(([t])=>within(t));
    const maxGap=all=>{
      const points=all.filter(within);
      return Math.round(Math.max(0,...points.slice(1).map((t,i)=>t-points[i])));
    };
    const levels=window.trace.peaks.filter(([t])=>within(t));
    const peaks=[1,2].map(channel=>+Math.max(0,...levels.map(p=>p[channel])).toFixed(4));
    const gaps=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b);
    const ms=q=>Math.round(gaps[Math.floor(q*(gaps.length-1))]*10)/10;
    const matched=window.trace.latency.filter(([t])=>within(t));
    // Subtract the minimum on each leg to cancel the arbitrary clock
    // offset. These are excess delays, never absolute one-way times.
    const samples=matched.filter(x=>x[2]);
    const spread=values=>values.length?Math.round(Math.max(...values)-Math.min(...values)):null;
    const control=window.trace.control?.filter(([t])=>within(t));
    const path={
      audioRejected:samples.reduce((n,x)=>n+x[2].audio,0),
      videoRejected:samples.reduce((n,x)=>n+x[2].video,0),
      control:control?.map(([t,ms,ok])=>[Math.round(t-begin),Math.round(ms),ok]),
      slow:matched.sort((a,b)=>b[1]-a[1]).slice(0,5).map(([t,ms])=>[Math.round(t-begin),Math.round(ms)]),
      sent:window.trace.sent.filter(within).length,matched:samples.length,
      upSpread:spread(samples.map(([t,,h])=>h.at-t)),
      downSpread:spread(samples.map(([t,rtt,h])=>t+rtt-h.at)),
      hostGap:Math.max(0,...samples.map(x=>x[2].gap)),
      queued:Math.max(0,...samples.map(x=>x[2].queue))
    };
    const trips=matched.map(([,ms])=>ms).sort((a,b)=>a-b);
    const next=matched.map(([t,ms])=>{
      const frame=visible.find(f=>f>=t+ms);
      return frame===undefined?null:frame-t;
    }).filter(n=>n!==null).sort((a,b)=>a-b);
    const afterAck=q=>Math.round(next[Math.floor((next.length-1)*q)]*10)/10;
    const trip=q=>Math.round(trips[Math.floor((trips.length-1)*q)]*10)/10;
    return {afterAck50:afterAck(.5),afterAck95:afterAck(.95),path,distinct:levels.filter(p=>p[3]>.001).length,node:window.trace.node,trips:trips.length,rtt50:trip(.5),rtt95:trip(.95),rttMax:trip(1),streaming:!!window.trace.streaming,received:v.length,draw:draw.filter(within).length,frames:times.length,
      fps:+(times.length*1000/duration).toFixed(2),p95:ms(.95),p99:ms(.99),max:ms(1),
      rafMax:maxGap(ticks),wireMax:maxGap(v.map(([t])=>t)),over66:gaps.filter(n=>n>66.7).length,hidden,audio:a.length,peaks,
      Mbps:+(v.concat(a).reduce((sum,[,n])=>sum+n,0)*8/duration/1000).toFixed(2)};
  },{start,duration})));

  console.log('ServerTotals',JSON.stringify(stats));
  console.log('BrowserFPS',browser.version(),seconds,JSON.stringify(rows));
  if(shard){
    assert.equal(await occupancy(),8);
    await new Promise(resolve=>setTimeout(resolve,4000));
  }
  assert.ok(rows.every(r=>!r.hidden && (sound?r.audio && (!(remote || boardOrigin) || r.distinct>0) && r.peaks.every(peak=>peak>0):!r.audio) && r.frames));
  if(game)assert.equal(game.occupied(),8);
  if(remote)assert.ok(rows.every(r=>r.trips>10),'Missing input timing');
  assert.deepEqual(errors,[]);
  if(process.argv.includes('--verify')){
    if(process.platform==='win32' || process.env.TAF_TEST_STREAM==='1')
      assert.ok(rows.every(r=>r.streaming),'Unexpected stream fallback');
    if(direct)assert.ok(rows.every(r=>r.path.matched===r.path.sent && !r.path.audioRejected && !r.path.videoRejected),
      'Incomplete input probes or media rejected during gameplay');
    assert.ok(stats.every(s=>!s.videoRejected && (!sound || !s.audioRejected)),
      'Backpressure rejected a media write');
    assert.ok(rows.every(r=>r.fps>=29.95 && r.fps<=30.05 && r.p95<=50 && r.max<=100),
      'Expected 30 FPS, p95 gap <=50 ms and no gap above 100 ms on every page');
  }
} finally {
  await mobile?.close();
  await Promise.all(browsers.map(b=>b.close()));
  adapter?.close?.();
  await host?.close();
  await rm(saveDir,{recursive:true,force:true});
}
