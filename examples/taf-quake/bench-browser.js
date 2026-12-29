// Measure distinct visible canvas updates, at most one per browser animation
// frame. This excludes overwritten writes and does not measure panel scanout.
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtemp,rm} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {serve} from './web.js';
import {createQuake} from './index.js';

const [engine,dataDir,deps='.',seconds='60',port='29817']=process.argv.slice(2);
const duration=Number(seconds)*1000;
assert.ok(duration>=5000 && duration<=120000);
const {chromium}=createRequire(resolve(deps,'package.json'))('playwright-core');
const browser=await chromium.launch(process.env.TAF_CHROMIUM?
  {executablePath:process.env.TAF_CHROMIUM,args:['--disable-gpu']}:{channel:'chrome',args:['--disable-gpu']});
const saveDir=await mkdtemp(join(tmpdir(),'tafq-fps-'));
let host;
const errors=[];
try {
  const game=await createQuake({engine,dataDir,saveDir,map:'lq_e0m1',maxPlayers:8,port:Number(port)});
  host=await serve(game);
  function instrument(){
    const trace=window.trace={draw:[],visible:[],wire:[],audio:[],hidden:0};
    const proto=CanvasRenderingContext2D.prototype,put=proto.putImageData;
    proto.putImageData=function(...args){
      const result=put.apply(this,args);
      if(this.canvas.id==='image') trace.draw.push(performance.now());
      return result;
    };
    window.WebSocket=class extends WebSocket {
      constructor(...args){
        super(...args);
        this.addEventListener('message',e=>{
          if(typeof e.data==='string')return;
          const b=new Uint8Array(e.data);
          if(b[0]===1||b[0]===2)trace.wire.push([performance.now(),b.length]);
          if(b[0]===0||b[0]===3)trace.audio.push([performance.now(),b.length]);
        });
      }
    };
    let seen=0;
    function sample(){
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
  for(let i=0;i<8;i++) {
    const context=await browser.newContext({viewport:{width:640,height:520}});
    await context.addInitScript(instrument);
    const p=await context.newPage();
    p.on('pageerror',e=>{errors.push(e.message);console.error('Page error',i,e.message);});
    await p.goto(host.url);
    await p.waitForFunction(()=>document.querySelector('#status').textContent==='Connected');
    await p.bringToFront();
    await p.locator('#sound').press('Enter');
    await p.waitForFunction(()=>document.querySelector('#sound').textContent==='Mute' ||
      document.querySelector('#status').textContent.includes('Audio unavailable'),null,{timeout:8000})
      .catch(async error=>{
        console.error('Sound activation',i,await p.evaluate(()=>[document.hidden,
          document.activeElement.id,document.querySelector('#status').textContent,
          document.querySelector('#sound').textContent]));
        throw error;
      });
    assert.equal(await p.locator('#sound').textContent(),'Mute','audio for page '+i);
    await p.keyboard.press('3');
    await p.locator('#image').waitFor();
    pages.push(p);
  }
  assert.equal(game.occupied(),8);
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
    const {visible,wire,audio,draw,hidden}=window.trace;
    const begin=start-performance.timeOrigin;
    const within=t=>t>=begin && t<begin+duration;
    const times=visible.filter(within),v=wire.filter(([t])=>within(t)),a=audio.filter(([t])=>within(t));
    const gaps=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b);
    const ms=q=>Math.round(gaps[Math.floor(q*(gaps.length-1))]*10)/10;
    return {received:v.length,draw:draw.filter(within).length,frames:times.length,
      fps:+(times.length*1000/duration).toFixed(2),p95:ms(.95),p99:ms(.99),max:ms(1),
      over66:gaps.filter(n=>n>66.7).length,hidden,audio:a.length,
      Mbps:+(v.concat(a).reduce((sum,[,n])=>sum+n,0)*8/duration/1000).toFixed(2)};
  },{start,duration})));
  console.log('BrowserFPS',browser.version(),seconds,JSON.stringify(rows));
  assert.ok(rows.every(r=>!r.hidden && r.audio && r.frames));
  assert.equal(game.occupied(),8);
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
  await host?.close();
  await rm(saveDir,{recursive:true,force:true});
}
