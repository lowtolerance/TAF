// Exercise the exported example without connecting to a device or external service.
import assert from 'node:assert/strict';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildPage} from '../src/dev/index.js';
import {root} from '../src/dev/project.js';

const {chromium}=createRequire(resolve(process.argv[2]||'.','package.json'))('playwright-core');
const directory=mkdtempSync(join(tmpdir(),'taf-stepdeck-'));
let browser;
try {
  mkdirSync(join(directory,'src'));
  mkdirSync(join(directory,'node_modules/@lowtolerance'),{recursive:true});
  for (const [from,to] of [['.','@lowtolerance/taf'],['packages/audio','@lowtolerance/taf-audio'],
    ['node_modules/typescript','typescript'],['node_modules/esbuild','esbuild']])
    symlinkSync(join(root,from),join(directory,'node_modules',to),'junction');
  writeFileSync(join(directory,'package.json'),'{"type":"module"}');
  writeFileSync(join(directory,'taf.json'),JSON.stringify({id:'example.stepdeck',schema:1,label:'Stepdeck',
    version:'0.1.0',entry:'stepdeck',taf:'^1.4.0'}));
  writeFileSync(join(directory,'tsconfig.json'),JSON.stringify({compilerOptions:{target:'ES2022',module:'NodeNext',
    allowJs:true,types:[],rootDir:'src',outDir:'dist',skipLibCheck:true},include:['src']}));
  const app=readFileSync(join(root,'examples/stepdeck/app.js'),'utf8');
  writeFileSync(join(directory,'src/app.js'),app.replace('../components/cell-grid.js','./cell-grid.js'));
  for (const file of ['stepdeck/clock.js','components/cell-grid.js'])
    copyFileSync(join(root,'examples',file),join(directory,'src',file.split('/')[1]));
  const {web}=await buildPage({directory});
  assert.equal(web.audio,true);
  const address=pathToFileURL(join(directory,web.file)).href;
  browser=await chromium.launch(process.env.TAF_CHROMIUM ? {executablePath:process.env.TAF_CHROMIUM} : {channel:'chrome'});
  const page=await browser.newPage({hasTouch:true,isMobile:true,viewport:{width:390,height:780}});
  page.setDefaultTimeout(5000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{
    window.pad={index:0,connected:true,mapping:'standard',buttons:[],axes:[0,0,0,0]};
    Object.defineProperty(navigator,'getGamepads',{value:()=>[window.pad]});
  });
  await page.goto(address);
  const wait=text=>page.waitForFunction(t=>document.querySelector('[data-taf=reading]').textContent.includes(t),text);
  const tick=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  await wait('KICK 01 ON');
  await tick();
  const button=async index=>{
    await page.evaluate(i=>{window.pad.buttons[i]={pressed:true,value:1};},index);
    await tick();
    await page.evaluate(i=>{window.pad.buttons[i]={pressed:false,value:0};},index);
    await tick();
  };
  await button(15);
  await wait('KICK 02 OFF');
  await button(0);
  await wait('KICK 02 ON');
  await page.locator('[data-taf-key=f7]').tap();
  await wait('KICK 02 OFF');
  await page.locator('[data-taf-key=f8]').tap();
  await wait('KICK 02 ON');
  await page.keyboard.press('s');
  const dialog=page.locator('[data-taf=share]');
  await dialog.waitFor({state:'visible'});
  const hash=await page.locator('[data-taf=link]').inputValue();
  assert.match(hash,/^#taf\/example\.stepdeck\/1\//);
  assert.equal(hash.includes(directory),false);
  await dialog.getByText('Close',{exact:true}).click();
  await page.goto(address+hash);
  await page.reload();
  await wait('text 04');
  await page.keyboard.press('ArrowRight');
  await wait('KICK 02 ON');
  await page.locator('[data-taf-key=f9]').tap();
  await wait('PLAYING');
  await page.locator('[data-taf-key=f9]').tap();
  await wait('STOPPED');
  assert.deepEqual(errors,[]);
  if (process.argv[3]) copyFileSync(join(directory,web.file),resolve(process.argv[3]));
  console.log('Stepdeck passed controller input, touch undo/redo, snapshot restore and transport in Chromium.');
} finally {
  await browser?.close();
  rmSync(directory,{recursive:true,force:true});
}
