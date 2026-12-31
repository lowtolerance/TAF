// Drive an exported page in a real browser. As with check-browser.mjs, browser
// automation comes from a temporary directory and never from this project.
import assert from 'node:assert/strict';
import {cpSync,writeFileSync,existsSync,mkdirSync,mkdtempSync,rmSync,symlinkSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildPage,scaffold} from '../src/dev/index.js';
import {samples} from '../src/dev/samples.js';
import {referenceProject} from '../examples/studio/project.js';
import {root} from '../src/dev/project.js';

const load = createRequire(resolve(process.argv[2] || '.','package.json'));
const {chromium} = load('playwright-core');
const parent = mkdtempSync(join(tmpdir(),'taf-web-export-')), directory = join(parent,'set-list');
let browser;
try {
  scaffold(directory,'tsx');
  rmSync(join(directory,'node_modules'),{recursive:true,force:true});
  // Isolate the version with audio. Node caches missing packages by path.
  const withAudio=join(parent,'with-audio');
  cpSync(directory,withAudio,{recursive:true});
  for (const folder of [directory,withAudio]) {
    mkdirSync(join(folder,'node_modules/@lowtolerance'),{recursive:true});
    for (const [from,to] of [['.','@lowtolerance/taf'],['node_modules/typescript','typescript'],['node_modules/esbuild','esbuild']])
      symlinkSync(join(root,from),join(folder,'node_modules',to),'junction');
  }
  // Keep the adapter beside its peer dependency for module resolution.
  const audio = join(withAudio,'node_modules/@lowtolerance/taf-audio');
  mkdirSync(audio);
  for (const item of ['package.json','src']) cpSync(join(root,'packages/audio',item),join(audio,item),{recursive:true});
  const {web} = await buildPage({directory});
  const address = pathToFileURL(join(directory,web.file)).href;
  browser = await chromium.launch(process.env.TAF_CHROMIUM ? {executablePath:process.env.TAF_CHROMIUM,headless:true} : {channel:'chrome',headless:true});

  // A static attachment viewer must explain how to launch the page and
  // must never offer inert keyboard controls.
  const preview=await browser.newPage({javaScriptEnabled:false,isMobile:true,hasTouch:true,viewport:{width:390,height:760}});
  await preview.goto(address);
  assert.ok(await preview.locator('[data-taf=boot]').isVisible());
  assert.equal(await preview.locator('[data-taf=keys]').isVisible(),false);
  await preview.close();
  for (const touch of [false,true]) {
    const context = await browser.newContext(touch ? {viewport:{width:390,height:760},hasTouch:true,isMobile:true} : {viewport:{width:1000,height:640}});
    const page = await context.newPage(), problems = [], requests = [];
    const target=touch ? pathToFileURL(join(withAudio,web.file)).href : address;
    page.on('pageerror',error=>problems.push(error.message));
    page.on('request',request=>{ if (request.url()!==target && !request.url().startsWith('blob:')) requests.push(request.url()); });
    // Count live listeners on lasting targets, to catch one session leaking into the next.
    await page.addInitScript(()=>{
      globalThis.live = 0;
      const add = EventTarget.prototype.addEventListener;
      EventTarget.prototype.addEventListener = function(type,listener,options) {
        if (this===document || this===window || this instanceof HTMLCanvasElement) { globalThis.live++; options?.signal?.addEventListener('abort',()=>{ globalThis.live--; }); }
        return add.call(this,type,listener,options);
      };
    });
    if (touch) {
      // Include the optional audio adapter, then model an embedded viewer
      // that denies both the scheduler and audio worklet URLs.
      assert.ok((await buildPage({directory:withAudio})).web.audio);
      await page.addInitScript(()=>{
        globalThis.MessageChannel=class { constructor() { throw Error('Channels unavailable'); } };
        URL.createObjectURL=()=>{ throw Error('Object URLs unavailable'); };
      });
    }
    await page.goto(target);
    const shows = text=>page.waitForFunction(value=>document.querySelector('[data-taf=reading]').textContent.includes(value),text,{timeout:5000});
    const press = key=>touch ? page.locator('[data-taf-key='+key+']').tap() : page.keyboard.press({enter:'Enter',tab:'Tab'}[key]);
    await shows('1 / 4');
    await page.locator('[data-taf=boot]').waitFor({state:'hidden'});
    const listeners = await page.evaluate(()=>globalThis.live);
    await press('enter');
    await shows('2 / 4');
    // Click the button's cells, found from the rendered size rather than assumed.
    const lit = await page.evaluate(()=>{
      const canvas = document.querySelector('canvas'), {width,height} = canvas, data = canvas.getContext('2d').getImageData(0,0,width,height).data;
      let x = 0, y = 0, n = 0;
      for (let j=0;j<height;j+=2) for (let i=0;i<width;i+=2) { const at = (j*width+i)*4; if (data[at]===0x6b && data[at+1]===0xf1 && data[at+2]===0xf9 && j>4 && j<height-4 && i>4 && i<width-4) { x += i; y += j; n++; } }
      return {x:x/n*canvas.clientWidth/width,y:y/n*canvas.clientHeight/height,n};
    });
    assert.ok(lit.n>100,'the focused button is painted');
    if (touch) await page.touchscreen.tap(lit.x,lit.y); else await page.mouse.click(lit.x,lit.y);
    await shows('3 / 4');
    await press('tab');
    await press('enter');
    const again = page.getByRole('button',{name:'Start again'});
    await again.waitFor();
    await again.click();
    await shows('1 / 4');
    assert.equal(await page.evaluate(()=>globalThis.live),listeners,'a restart leaves no listeners behind');
    if (!touch) {
      // A page behind another tab must still be there after the session's five-second write deadline.
      await page.evaluate(()=>{
        Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});
        globalThis.requestAnimationFrame = ()=>0;
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await page.keyboard.press('Enter');
      await page.waitForTimeout(5600);
      await page.keyboard.press('Enter');
      await shows('3 / 4');
      await page.setViewportSize({width:420,height:500});
      await shows('3 / 4');
    }
    assert.deepEqual(problems,[]);
    assert.deepEqual(requests,[],'the page is complete by itself');
    await context.close();
    console.log('Verified '+(touch ? 'touch' : 'keyboard and pointer')+' on an exported page.');
  }
  // Exercise the same approved samples as Studio, through a fresh standalone
  // build. Keep the scaffold and all emitted pages in the disposable root.
  for (const [index,[name,folder]] of samples.entries()) {
    const src=join(directory,'src');
    rmSync(src,{recursive:true,force:true});
    rmSync(join(directory,'dist'),{recursive:true,force:true});
    mkdirSync(src);
    const from=join(root,'examples',folder);
    cpSync(join(from,'app.js'),join(src,'app.js'));
    if (folder==='physics-lab' || folder==='game-studio') {
      for (const file of referenceProject(index).files.slice(1))
        cpSync(join(root,'examples',file),join(src,file.slice(folder.length+1)));
    }
    for (const asset of ['coast.js','locales']) if (existsSync(join(from,asset)))
      cpSync(join(from,asset),join(src,asset),{recursive:true});
    writeFileSync(join(directory,'tsconfig.json'),JSON.stringify({compilerOptions:{
      target:'ES2022',module:'NodeNext',allowJs:true,resolveJsonModule:true,
      skipLibCheck:true,types:[],rootDir:'src',outDir:'dist'},include:['src']}));
    await buildPage({directory});
    const page=await browser.newPage({reducedMotion:'reduce'});
    if (folder==='workbench') await page.addInitScript(()=>{
      Object.defineProperty(navigator,'language',{value:'en-US@posix'});
    });
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(address);
    await page.waitForFunction(()=>document.querySelector('[data-taf=reading]').textContent ||
      !document.querySelector('[data-taf=notice]').hidden,null,{timeout:5000});
    assert.equal(await page.locator('[data-taf=notice]').isVisible(),false,name+' '+await page.locator('[data-taf=notice]').textContent()+errors.join(', '));
    if (folder==='workbench') {
      await page.keyboard.press('Enter');
      await page.waitForFunction(()=>document.querySelector('[data-taf=reading]').textContent.includes('Pause'),null,{timeout:5000});
      await page.keyboard.press('Enter');
    }
    if (folder==='game') {
      await page.keyboard.press('Enter');
      for (let i=0;i<8;i++) await page.keyboard.press('d');
      await page.waitForFunction(()=>document.querySelector('[data-taf=reading]').textContent.includes('Docked!'),null,{timeout:5000});
    }
    if (folder==='physics-lab') {
      const shows=text=>page.waitForFunction(value=>document.querySelector('[data-taf=reading]').textContent.includes(value),text,{timeout:5000});
      await page.keyboard.press('p');
      await shows('2D paused');
      await page.keyboard.press('i');
      await page.keyboard.press('a');
      await shows('Rally 2D paused');
      await page.keyboard.press('d');
      await shows('Rally 3D paused');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('n');
      await shows('Inspector. Tick 1.');
      await page.keyboard.press('v');
      await shows('REPLAY');
    }
    assert.deepEqual(errors,[]);
    await page.close();
    console.log('Verified exported '+name);
  }
} finally {
  await browser?.close();
  if (existsSync(parent)) rmSync(parent,{recursive:true,force:true});
}
