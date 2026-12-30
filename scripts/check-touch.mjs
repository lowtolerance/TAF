// Browser dependencies stay outside the SDK, as in check-web-export.mjs.
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildPage} from '../src/dev/index.js';
import {startServer} from '../src/dev/server.js';
import {root} from '../src/dev/project.js';

const {chromium}=createRequire(resolve(process.argv[2] || '.','package.json'))('playwright-core');
const directory=mkdtempSync(join(tmpdir(),'taf-touch-'));
let browser,server;
try {
  mkdirSync(join(directory,'src'));
  mkdirSync(join(directory,'node_modules/@lowtolerance'),{recursive:true});
  for (const [from,to] of [['.','@lowtolerance/taf'],['node_modules/typescript','typescript'],['node_modules/esbuild','esbuild']])
    symlinkSync(join(root,from),join(directory,'node_modules',to),'junction');
  writeFileSync(join(directory,'package.json'),'{"type":"module"}');
  writeFileSync(join(directory,'tsconfig.json'),JSON.stringify({compilerOptions:{target:'ES2022',module:'NodeNext',
    allowJs:true,skipLibCheck:true,rootDir:'src',outDir:'dist',types:[]},include:['src']}));
  symlinkSync(join(root,'packages/audio'),join(directory,'node_modules/@lowtolerance/taf-audio'),'junction');
  const entry=join(directory,'src/app.js');
  writeFileSync(entry,`
    import {createElement as h,runView} from '@lowtolerance/taf';
    export const multiTouch=true;
    export const gamepad={left:'left',south:'space'};
    export const touchKeys=[{key:'left',label:'Move'},{key:'space',label:'Fire'}];
    export default async function app(ui) {
      let invalidate,last='ready';
      const active=new Set();
      const off=ui.services.touch.subscribe(({id,phase,col,row})=>{
        if (phase==='down') active.add(id);
        if (phase==='up'||phase==='cancel') active.delete(id);
        last=phase+' '+active.size+' '+col+' '+row;
        invalidate();
      });
      try {
        await runView(ui,ctx=>{
          invalidate=ctx.invalidate;
          const held=name=>ctx.actions.held(name)?name:'-';
          return h('text',{},held('left')+' '+held('fire')+' '+last);
        },{actions:{left:['left'],fire:['space']},onAction(){}});
      } finally { off(); }
    }
  `);
  const {web}=await buildPage({directory});
  server=await startServer({project:directory,watch:false,port:0,
    apps:[{name:'Touch',entry,exportName:'default',icon:'code',path:'src/app.js'}]});
  browser=await chromium.launch(process.env.TAF_CHROMIUM ? {executablePath:process.env.TAF_CHROMIUM} : {channel:'chrome'});
  for(const [host,url,screen] of [['export',pathToFileURL(join(directory,web.file)).href,'[data-taf=reading]'],
    ['preview',server.url,'#screen']]) {
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    const see=async text=>{
      try {
        await page.waitForFunction(([selector,text])=>document.querySelector(selector)?.textContent.includes(text),
          [screen,text],{timeout:6000});
      } catch (cause) {
        throw Error(host+' missing '+text+' in '+(await page.locator(screen).textContent())+' '+errors.join(' '),{cause});
      }
    };
    await page.addInitScript(()=>{
      window.controller={connected:true,index:0,mapping:'standard',axes:[0,0,0,0],buttons:[]};
      Object.defineProperty(navigator,'getGamepads',{value:()=>[window.controller]});
    });
    await page.goto(url);
    await see('- - ready');
    const cdp=await page.context().newCDPSession(page);
    const gesture=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type:'touch'+type,touchPoints});
    async function button(name,id) {
      const locator=page.locator('[data-taf-key="'+name+'"]');
      await locator.scrollIntoViewIfNeeded();
      const {x,y,width,height}=await locator.boundingBox();
      assert.ok(width>=44 && height>=44);
      return {x:x+width/2,y:y+height/2,id};
    }
    const move=await button('left',0),fire=await button('space',1);
    await gesture('Start',move,fire);
    await see('left fire ready');
    await gesture('End');
    await see('- - ready');
    await page.keyboard.down('ArrowLeft');
    await gesture('Start',fire);
    await see('left fire ready');
    await gesture('Cancel');
    await see('left - ready');
    await page.keyboard.up('ArrowLeft');
    await see('- - ready');
    // A controller and a finger can own separate actions. Unplugging the
    // controller must not release the finger or leave its own action held.
    await page.evaluate(()=>{window.controller.axes[0]=-0.8;});
    await see('left - ready');
    await gesture('Start',fire);
    await see('left fire ready');
    await page.evaluate(()=>{window.controller.connected=false;});
    await see('- fire ready');
    await gesture('End');
    await see('- - ready');
    const grid=page.locator('canvas[data-taf=screen],canvas#screen');
    await grid.scrollIntoViewIfNeeded();
    const {x,y,width,height}=await grid.boundingBox();
    const a={id:0,x:x+2,y:y+2},b={id:1,x:x+width*.75,y:y+height*.65};
    await gesture('Start',a,b);
    await see('down 2 ');
    await gesture('Move',{...a,x:x+width*.4},b);
    await see('move 2 ');
    await gesture('Cancel');
    await see('cancel 0 ');
    await gesture('Start',a,b);
    await see('down 2 ');
    await gesture('End');
    await see('up 0 ');
    assert.deepEqual(errors,[]);
    await page.close();
    console.log('Passed touch chords, mixed keyboard and controller holds, unplug and two canvas contacts on '+host);
  }
  await server.close();
  server=undefined;

  // Test the actual exported pad against the app's action state. A highlighted
  // DOM button alone would not prove a press or release reached the game.
  writeFileSync(join(directory,'src/web.json'),JSON.stringify({description:'Eight directions',themeColor:'#003344'}));
  writeFileSync(join(directory,'src/web.css'),'[data-taf=keys].touch-pad { --pad-primary: #fec654 }');
  writeFileSync(entry,`
    import {createElement as h,runView} from '@lowtolerance/taf';
    export const playbackSession=true;
    export const touchPad={buttons:[{key:'z',label:'Jump'},{key:'x',label:'Strike'}],
      system:[{key:'escape',label:'Pause'}]};
    export default function app(ui) {
      return runView(ui,({actions})=>h('text',{},['right','up','jump','strike']
        .map(name=>actions.held(name)?name:'-').join(' ')),{
          actions:{right:['right'],up:['up'],jump:['z'],strike:['x']},onAction(){},
          onKey({key},ctx) { if (key.name==='escape') ctx.exit(); }
        });
    }
  `);
  assert.equal((await buildPage({directory})).web.audio,true);
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>Object.defineProperty(navigator,'audioSession',{value:{type:'auto'}}));
  await page.goto(pathToFileURL(join(directory,web.file)).href);
  const see=value=>page.waitForFunction(text=>document.querySelector('[data-taf=reading]').textContent.includes(text),
    value,{timeout:10000});
  await see('- - - -');
  assert.equal(await page.locator('meta[name=description]').getAttribute('content'),'Eight directions');
  const button=key=>page.locator('[data-taf-key="'+key+'"]');
  assert.equal(await button('z').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(254, 198, 84)');
  const cdp=await page.context().newCDPSession(page);
  const gesture=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type:'touch'+type,touchPoints});
  const center=({x,y,width,height},id=2)=>({x:x+width/2,y:y+height/2,id});
  const pad=page.locator('[data-taf=dpad]');
  const audioType=()=>page.evaluate(()=>navigator.audioSession.type);
  assert.equal(await audioType(),'auto');
  await button('z').tap();
  await see('- - - -');
  for(const [width,height] of [[390,844],[844,390]]) {
    await page.setViewportSize({width,height});
    await page.waitForFunction(portrait=>{
      const area=document.querySelector('canvas').getBoundingClientRect();
      const pad=document.querySelector('[data-taf=dpad]').getBoundingClientRect();
      return (pad.y>=area.bottom)===portrait;
    },height>width);
    const box=await pad.boundingBox();
    const right={...center(box,1),x:box.x+.8*box.width};
    const diagonal={...right,y:box.y+.2*box.height};
    await gesture('Start',right);
    await see('right - - -');
    assert.equal(await audioType(),'playback');
    await gesture('Move',diagonal);
    await see('right up - -');
    await gesture('Start',diagonal,center(await button('z').boundingBox()));
    await see('right up jump -');
    await gesture('Move',diagonal,center(await button('x').boundingBox()));
    await see('right up - strike');
    await gesture('Cancel');
    await see('- - - -');
    assert.equal(await page.locator('[data-held]').count(),0);
  }
  await button('escape').tap();
  await page.getByRole('button',{name:'Start again'}).waitFor({timeout:8000});
  assert.equal(await audioType(),'auto');
  await page.getByRole('button',{name:'Start again'}).tap();
  await pad.waitFor();
  assert.equal(await pad.count(),1);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('Passed standalone pad, orientation, slide, chords, playback request and restart.');
} finally {
  await browser?.close();
  await server?.close();
  rmSync(directory,{recursive:true,force:true});
}
