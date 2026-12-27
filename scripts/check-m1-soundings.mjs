// Use a disposable checkout of Soundings 7880585. Copy only the reviewed fixture
// sources into a temporary project. Never change the downstream checkout.
import {EventEmitter,once} from 'node:events';
import {projectStudio} from '../examples/studio/app.js';
import {localProject} from '../examples/studio/project.js';
import {inspectionLines} from '../examples/studio/inspect.js';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {captureApp,assertCleanCapture} from '@lowtolerance/taf/testing';
import assert from 'node:assert/strict';
const root=process.cwd(), source=resolve(process.argv[2]);
const dir=mkdtempSync(join(tmpdir(),'taf-soundings-'));
try {
  for (const file of ['src','serve.mjs','tsconfig.json','package.json','taf.json'])
    cpSync(join(source,file),join(dir,file),{recursive:true});
  const modules=join(dir,'node_modules');
  mkdirSync(join(modules,'@lowtolerance'),{recursive:true});
  for (const [name,target] of [['@lowtolerance/taf',root],['@lowtolerance/taf-audio',join(root,'packages/audio')],
    ['typescript',join(root,'node_modules/typescript')]])
    symlinkSync(target,join(modules,name),'junction');
  const run=(...args)=>execFileSync(process.execPath,args,{cwd:dir,stdio:'inherit'});
  const suite=()=>{
    run(join(root,'node_modules/typescript/bin/tsc'),'-p','.');
    run('--test','src/check.mjs');
  };
  // Compare game state, independent of palette, output cadence or draw count.
  async function dive(variant,profile,interval) {
    const {default:soundings}=await import(pathToFileURL(join(dir,'dist/app.js')).href+'?'+variant);
    const wait=ms=>Array.from({length:ms/interval},()=>({advance:interval}));
    let app;
    const result=await captureApp(ui=>soundings(ui,{seed:1911}),{
      seed:7,profile,mouse:false,services:{probe:value=>{app=value;}},
      steps:[{key:'enter'},...wait(600),{key:'space'},...wait(400),
        {key:'down'},{key:'right'},...wait(1200)],
    });
    assertCleanCapture(result);
    const {time,x,y,vx,vy,hull,cell,pings,phase,lastThrust}=app.g;
    assert.equal(pings,1);
    assert.ok(Number.isFinite(lastThrust));
    if (variant==='fixed') {
      assert.equal(app.ctx.simulation.tick,44);
      assert.equal(app.ctx.simulation.dropped,0);
      assert.equal(app.ctx.simulation.rejected,0);
    }
    return {time,x,y,vx,vy,hull,cell,pings,phase,lastThrust};
  }
  console.log('Soundings legacy timing');
  suite();
  const golden=await dive('legacy','web',100);
  const file=join(dir,'src/app.jsx');
  const app=readFileSync(file,'utf8');
  const from=app.indexOf('    const elapsed = app.last==='),to=app.indexOf('    settle()',from);
  assert.ok(from>0 && to>from && app.includes('tickMs:80,'));
  const steer='g.push(...moves[name]); spend(500);';
  assert.ok(app.includes(steer));
  const adapted=(app.slice(0,from)+app.slice(to)).replace(steer,`
    if (app.turns) { g.push(...moves[name]); spend(500) }
    else if (!app.ctx.simulation.enqueue(name)) throw Error('Steering queue unavailable');
  `).replace('tickMs:80,',`
    simulation:{tickRate:20,maxFPS:20,maxSteps:20,update(dt,tick,actions) {
      if (app.turns) return
      if (app.g && !app.paused) for (const action of actions) app.g.push(...moves[action])
      advance(dt)
    }},
  `);
  writeFileSync(file,adapted);
  console.log('Soundings fixed-step timing');
  suite();
  for (const profile of ['ansi','modern','web']) {
    for (const interval of [50,100,200]) {
      assert.deepEqual(await dive('fixed',profile,interval),golden,profile+' at '+interval+' ms');
    }
  }
  console.log('9 seeded Soundings comparisons matched legacy state, including queued steering.');
  await checkStudio(dir);
} finally {rmSync(dir,{recursive:true,force:true});}

// Drive Studio's real preview worker. Wait for acknowledged frames instead of
// sleeping or comparing wall time between Windows and Linux runners.
async function checkStudio(directory) {
  // Use Soundings' own test seed so the target does not move at UTC midnight.
  const entry='src/studio-dive.jsx';
  writeFileSync(join(directory,entry),
    "import soundings from './app.jsx';\nexport default ui=>soundings(ui,{seed:1911});\n");
  const project=localProject({directory,trust:true});
  const {createGame}=await import(pathToFileURL(join(directory,'dist/game.js')).href);
  const {camera}=await import(pathToFileURL(join(directory,'dist/sea.js')).href);
  const events=new EventEmitter();
  let report;
  const live=await project.live({entry,clock:true,reducedMotion:true,debug:true,cols:80,rows:25,
    onFrame(value){report=value;events.emit('draw');}});
  const visible=()=>report.frame.ch.join('');
  const sim=()=>report.debug.frame.simulation;
  async function until(predicate) {
    const signal=AbortSignal.timeout(15000);
    while (!predicate()) await once(events,'draw',{signal});
  }
  try {
    assert.ok(live.speed(0));
    const start=createGame({seed:1911});
    assert.ok(live.key({name:'enter'}));
    await until(()=>visible().includes('Buoy 2') && report.frame.pointerDrag);
    // Clear any overdue deadline from worker startup.
    const entered=sim().tick;
    assert.ok(live.advance(50));
    await until(()=>sim()?.tick>entered);
    const initial=sim().tick;
    // The 80x25 view has one heading, the sea and three status rows.
    const cam=camera(start,80,21);
    const x=start.x-cam.x, y=1+Math.floor((start.y-cam.y)/2);
    assert.ok(live.drag({type:'drag',action:'end',button:0,target:'sea',
      startCol:x,startRow:y,previousCol:x,previousRow:y,col:x+7,row:y},report.frame.pointerRevision));
    await until(()=>visible().includes('Buoy 1'));
    assert.ok(live.key({name:'char',ch:'b'}));
    await until(()=>visible().includes('Buoy 0'));
    const text='sample-paste-742';
    assert.ok(live.key({name:'paste',text}));
    await until(()=>report.debug.events.some(e=>e.input==='paste'));
    assert.equal(JSON.stringify(report.debug).includes(text),false);
    assert.ok(live.key({name:'right'}));
    await until(()=>sim()?.pending===1);
    assert.equal(sim().tick,initial);
    assert.ok(live.advance(100));
    await until(()=>sim()?.tick>=initial+2);
    assert.equal(sim().tick,initial+2);
    assert.equal(sim().pending,0);
    assert.match(inspectionLines(report,'stats',48,true).join(' '),new RegExp('Tick '+(initial+2)+' '));
    assert.match(inspectionLines(report,'trace',48,true).join(' '),new RegExp('tick '+(initial+2)+' '));
    assert.ok(live.speed(1));
    await until(()=>sim()?.tick>initial+2);
    assert.ok(live.key({name:'escape'}));
    await until(()=>visible().includes('Leave the dive?'));
    assert.ok(live.key({name:'escape'}));
    await until(()=>visible().includes('Buoy 0') && !visible().includes('Leave the dive?'));
    assert.equal(report.debug.transport.overflows,0);
  } finally {await live.close();}
  assert.equal((await live.finished).error,undefined);
  assert.equal(live.advance(),false);

  const studio=projectStudio({directory,trust:true});
  const host=await captureApp(studio,{profile:'ansi',mouse:false,timeoutMs:45000,
    steps:['l','ctrl-g','p','5','q'].map(key=>({key}))});
  assertCleanCapture(host);
  assert.match(host.text,/Live session stopped/);
  assert.equal(host.exited,false);
  console.log('Soundings Studio passed pause, drag, keyboard, step, trace, resume, Escape and ANSI host stop.');
}
