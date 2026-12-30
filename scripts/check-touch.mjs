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
} finally {
  await browser?.close();
  await server?.close();
  rmSync(directory,{recursive:true,force:true});
}
