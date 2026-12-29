// End-to-end local browser test with the same native fixtures as check-native.
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtemp,rm} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {serve} from './web.js';
import {createQuake} from './index.js';

const [engine,dataDir,deps='.',port='29617']=process.argv.slice(2);
const {chromium}=createRequire(resolve(deps,'package.json'))('playwright-core');
const browser=await chromium.launch(process.env.TAF_CHROMIUM?
  {executablePath:process.env.TAF_CHROMIUM}:{channel:'chrome'});
const saveDir=await mkdtemp(join(tmpdir(),'tafq-browser-'));
let host;
const status=(p,message)=>p.waitForFunction(m=>document.querySelector('#status').textContent===m,message);
const errors=[];
try {
  const game=await createQuake({engine,dataDir,saveDir,map:'lq_e0m1',port:Number(port)});
  const states=[],pids=[];
  host=await serve({...game,run(session,caller){
    const index=states.push(null)-1;
    return game.run(session,{...caller,ready:info=>{if(info.pid)pids.push(info.pid);caller.ready(info);},observe:value=>{states[index]=value;}});
  }});
  const context=await browser.newContext({hasTouch:true});
  async function open() {
    const p=await context.newPage();
    p.setDefaultTimeout(8000);
    p.on('pageerror',e=>errors.push(e.message));
    await p.goto(host.url);
    await status(p,'Connected');
    return p;
  }
  const player=await open();
  await player.locator('#sound').click();
  await player.getByRole('button',{name:'Mute',exact:true}).waitFor();
  await player.keyboard.press('1');
  await status(player,'Playing');
  await player.locator('#image').waitFor();
  const first=states[0];
  assert.ok(first.ammo>0);
  await player.keyboard.press('F5');
  await status(player,'Checkpoint saved');
  await player.getByRole('button',{name:'Fire',exact:true}).tap();
  for(let i=0;i<60 && first.ammo===states[0].ammo;i++) await player.waitForTimeout(40);
  assert.ok(states[0].ammo<first.ammo);
  await player.keyboard.press('F9');
  await status(player,'Checkpoint loaded');
  assert.equal(states[0].ammo,first.ammo);
  await player.keyboard.press('q');
  await status(player,'Connected');
  await player.locator('#image').waitFor({state:'hidden'});
  await player.keyboard.press('s');
  await player.keyboard.press('3');
  await status(player,'Playing');
  const second=await open();
  await second.keyboard.press('3');
  await status(second,'Playing');
  assert.equal(game.occupied(),2);
  await second.locator('#image').waitFor();
  const spawn=states[1];
  await second.locator('#screen').click();
  await second.waitForFunction(()=>document.pointerLockElement===document.querySelector('#screen'));
  await second.mouse.move(715,400,{steps:4});
  await second.mouse.down();
  await second.mouse.up();
  for(let i=0;i<60 && (spawn.ammo===states[1].ammo || spawn.yaw===states[1].yaw);i++)
    await second.waitForTimeout(40);
  assert.notEqual(states[1].yaw,spawn.yaw,'pointer lock must turn the player');
  assert.ok(states[1].ammo<spawn.ammo,'mouse click must fire');
  await second.evaluate(()=>document.exitPointerLock());
  const viewer=await open();
  await viewer.keyboard.press('w');
  await status(viewer,'Watching');
  await viewer.locator('#image').waitFor();
  await viewer.keyboard.press('p');
  await viewer.waitForFunction(()=>{
    const c=document.querySelector('#image');
    return !c.hidden && c.style.left==='51.25%' && c.width===307 && c.height===192;
  });
  await viewer.keyboard.press('f');
  await viewer.waitForFunction(()=>{
    const c=document.querySelector('#image');
    return !c.hidden && c.style.width==='100%';
  });
  await player.keyboard.press('q');
  await status(viewer,'Connected');
  const same=pids.at(-1);
  await second.reload();
  await status(second,'Playing');
  assert.equal(pids.at(-1),same);
  assert.equal(game.occupied(),1);
  await second.getByRole('button',{name:'Scores',exact:true}).tap();
  await second.keyboard.press('q');
  await status(second,'Connected');
  assert.equal(game.occupied(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS Chromium',browser.version(),'campaign touch fire, restore, two DM players, mouse look/fire, live viewer, PiP, full view, lobby');
} finally {
  await browser.close();
  await host?.close();
  await rm(saveDir,{recursive:true,force:true});
}
