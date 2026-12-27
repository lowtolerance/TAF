// Use a disposable checkout of Soundings 7880585. Copy only the reviewed fixture
// sources into a temporary project. Never change the downstream checkout.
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
} finally {rmSync(dir,{recursive:true,force:true});}
