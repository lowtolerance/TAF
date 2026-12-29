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
const remote=engine==='--internet';
if(remote && !/^https:\/\/[a-z0-9-]+\.(?:trycloudflare\.com|app\.lhr\.life|run\.pinggy-free\.link)$/.test(dataDir))throw Error('Invalid test origin');
const ticket=remote?(await readFile(process.argv[8],'utf8')).trim():null;
const duration=Number(seconds)*1000;
assert.ok(duration>=5000 && duration<=120000);
const {chromium}=createRequire(resolve(deps,'package.json'))('playwright-core');
const browser=await chromium.launch(process.env.TAF_CHROMIUM?
  {executablePath:process.env.TAF_CHROMIUM,args:['--disable-gpu']}:{channel:'chrome',args:['--disable-gpu']});
const saveDir=await mkdtemp(join(tmpdir(),'tafq-fps-'));
let host;
const errors=[];
try {
  const game=remote?null:await createQuake({engine,dataDir,saveDir,map:'lq_e0m1',maxPlayers:8,port:Number(port)});
  const stats=[];
  host=remote?{url:dataDir,close(){}}:await serve({...game,run(session,caller) {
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
  }});
  function instrument(remote){
    const trace=window.trace={draw:[],visible:[],ticks:[],wire:[],audio:[],hidden:0};
    // Tap the actual mix just before the destination. No test signal or
    // change to the playback path. Sample each channel independently.
    trace.peaks=[];
    trace.latency=[];
    const connect=AudioNode.prototype.connect;
    const tapped=new WeakSet();
    AudioNode.prototype.connect=function(destination,...args){
      if(destination instanceof AudioDestinationNode && !tapped.has(this.context)){
        tapped.add(this.context);
        const split=this.context.createChannelSplitter(2);
        const meters=[0,1].map(channel=>{
          const meter=this.context.createAnalyser();
          meter.fftSize=512;
          split.connect(meter,channel);
          const data=new Float32Array(meter.fftSize);
          return ()=>{
            meter.getFloatTimeDomainData(data);
            let peak=0;
            for(const sample of data)peak=Math.max(peak,Math.abs(sample));
            return peak;
          };
        });
        connect.call(this,split);
        setInterval(()=>trace.peaks.push([performance.now(),meters[0](),meters[1]()]),100);
      }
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
          const sent=new Map();
          this.addEventListener('input-reply',event=>{
            const now=performance.now(),start=sent.get(event.detail);
            if(start!==undefined)trace.latency.push([start,now-start]);
            sent.delete(event.detail);
          });
          this.send=value=>{
            const packet=JSON.parse(value);
            if(packet.t==='x' && packet.d?.phase==='press'){
              packet.d.probe=++sequence;
              sent.set(sequence,performance.now());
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
  const assets=new Map();
  if(remote && dataDir.endsWith('.lhr.life')){
    const local=await serve({async close(){}});
    try{
    for(const path of ['/','/client.js','/worklet.js']){
      const res=await fetch(local.url+path);
      const body=Buffer.from(await res.arrayBuffer());
      console.log('Static asset',path,res.status,body.length);
      assert.equal(res.status,200);
      if(path==='/')assert.ok(body.includes('TAF-Quake'));
      assets.set(host.url+path,{body,contentType:res.headers.get('content-type'),headers:{'content-security-policy':res.headers.get('content-security-policy').replace(local.url.replace('http','ws'),host.url.replace('http','ws'))}});
    }
    }finally{await local.close();}
  }
  for(let i=0;i<8;i++) {
    const context=await browser.newContext({hasTouch:true,viewport:{width:640,height:520}});
    if(remote) await context.addCookies([{name:'__Host-taf',value:ticket,url:host.url+'/',secure:true,httpOnly:true,sameSite:'Lax'}]);
    await context.addInitScript(instrument,remote);
    const p=await context.newPage();
    p.on('pageerror',e=>{errors.push(e.message);console.error('Page error',i,e.message);});
    if(remote) {
      for(const [url,asset] of assets)await p.route(url,route=>route.fulfill(asset));
      p.on('websocket',ws=>ws.on('socketerror',err=>console.log('Socket error',i,err)));
      p.on('response',r=>console.log('HTTP',i,r.status(),new URL(r.url()).pathname));
      p.on('requestfailed',r=>console.log('Request failed',i,r.failure()?.errorText));
    }
    const response=await p.goto(host.url,{timeout:90000});
    assert.equal(response.status(),200);
    await p.waitForFunction(()=>document.querySelector('#status')?.textContent==='Connected');
    await p.bringToFront();
    if(sound) {
      await p.locator('#sound').tap();
      await p.getByRole('button',{name:'Mute',exact:true}).waitFor({timeout:remote?30000:8000});
    }
    pages.push(p);
    if(remote)console.log('Ready',i,await p.title());
    else await joinGame(p);
  }
  async function joinGame(p){
    await p.keyboard.press('3');
    await p.locator('#image').waitFor();
  }
  // Finish downloading all clients before any of them starts streaming.
  if(remote)await Promise.all(pages.map(joinGame));
  if(!remote)assert.equal(game.occupied(),8);
  await Promise.all(pages.map((p,i)=>p.evaluate(i=>{
    let tick=i;
    setInterval(()=>{
      const key=['ArrowLeft','w','ArrowRight','f'][tick++%4];
      const init={key,code:key.length===1?'Key'+key.toUpperCase():key,bubbles:true};
      window.dispatchEvent(new KeyboardEvent('keydown',init));
      setTimeout(()=>window.dispatchEvent(new KeyboardEvent('keyup',init)),110);
    },160);
  },i)));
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
    const trips=window.trace.latency.filter(([t])=>within(t)).map(([,ms])=>ms).sort((a,b)=>a-b);
    const trip=q=>Math.round(trips[Math.floor((trips.length-1)*q)]*10)/10;
    return {trips:trips.length,rtt50:trip(.5),rtt95:trip(.95),rttMax:trip(1),streaming:!!window.trace.streaming,received:v.length,draw:draw.filter(within).length,frames:times.length,
      fps:+(times.length*1000/duration).toFixed(2),p95:ms(.95),p99:ms(.99),max:ms(1),
      rafMax:maxGap(ticks),wireMax:maxGap(v.map(([t])=>t)),over66:gaps.filter(n=>n>66.7).length,hidden,audio:a.length,peaks,
      Mbps:+(v.concat(a).reduce((sum,[,n])=>sum+n,0)*8/duration/1000).toFixed(2)};
  },{start,duration})));
  console.log('ServerTotals',JSON.stringify(stats));
  console.log('BrowserFPS',browser.version(),seconds,JSON.stringify(rows));
  assert.ok(rows.every(r=>!r.hidden && (sound?r.audio && r.peaks.every(peak=>peak>0):!r.audio) && r.frames));
  if(!remote)assert.equal(game.occupied(),8);
  if(remote)assert.ok(rows.every(r=>r.trips>10),'Missing input timing');
  assert.deepEqual(errors,[]);
  if(process.argv.includes('--verify')){
    if(process.platform==='win32' || process.env.TAF_TEST_STREAM==='1')
      assert.ok(rows.every(r=>r.streaming),'Unexpected stream fallback');
    assert.ok(stats.every(s=>!s.videoRejected && (!sound || !s.audioRejected)),
      'Backpressure rejected a media write');
    assert.ok(rows.every(r=>r.fps>=29.95 && r.fps<=30.05 && r.p95<=50 && r.max<=100),
      'Expected 30 FPS, p95 gap <=50 ms and no gap above 100 ms on every page');
  }
} finally {
  await browser.close();
  await host?.close();
  await rm(saveDir,{recursive:true,force:true});
}
