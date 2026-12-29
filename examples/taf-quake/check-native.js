// Optional integration check. Requires a trusted build and the free LibreQuake
// Lite 0.09-beta data root. All writes and caller identities are disposable.
import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {createQuake} from './index.js';
import {meter} from './baseline.js';

const [engine,dataDir,base='29611']=process.argv.slice(2);
if(!engine||!dataDir) throw Error('node check-native.js ENGINE DATA [PORT]');
const saveDir=await mkdtemp(join(tmpdir(),'tafq-check-'));
let log='';
const game=await createQuake({engine,dataDir,saveDir,map:'lq_e0m1',maps:{coop:'start'},
  maxPlayers:4,port:Number(base),log:s=>{log=(log+s).slice(-2048);},
  canWatch:id=>id==='viewer'});
const all=[];
function player(id,mode='web') {
  const c=meter(mode);
  c.send=ch=>c.session.post(ch.length===1?{name:'char',ch}:{name:ch});
  c.caller={id,name:'Test'+id,ready:info=>{c.info=info;},
    observe:state=>{c.state=state;},notice:msg=>{c.notice=msg;},
    audioSink:data=>{if(data.some(Boolean)) c.sound=true;return true;}};
  c.run=job=>{
    c.task=job;
    job.catch(error=>{c.error=error;});
  };
  all.push(c);
  return c;
}
async function until(condition,label) {
  for(let i=0;i<300;i++) {
    for(const c of all) if(c.error) throw c.error;
    if(condition()) return;
    await sleep(25);
  }
  throw Error('Timed out waiting for '+label);
}
function shoot(c) {
  c.session.post({name:'mouse',dx:131,dy:-32,buttons:1});
  c.session.post({name:'mouse',dx:0,dy:0,buttons:0});
}

try {
  const c=player('solo');
  c.run(game.run(c.session,c.caller));
  c.send('1');
  await until(()=>c.state?.ammo>0 && c.info?.stats.shown>2,'solo start');
  assert.equal(game.list({id:'viewer'}).length,0);
  const first=c.state;
  c.send('f5');
  await until(()=>c.notice==='Checkpoint saved','first save');
  shoot(c);
  c.session.post({name:'char',ch:'w',phase:'press'});
  await until(()=>c.state.ammo<first.ammo && c.state.yaw!==first.yaw &&
    (c.state.x!==first.x || c.state.y!==first.y) && c.sound,'motion, aim, fire and audio');
  c.session.post({name:'char',ch:'w',phase:'release'});
  c.send('f9');
  await until(()=>c.notice==='Checkpoint loaded' && c.state.ammo===first.ammo,'live restore');
  c.send('f5');
  await until(()=>c.notice==='Checkpoint saved','second save');
  c.send('q');
  await until(()=>game.occupied()===0,'lobby return');
  const current=(await readdir(saveDir,{recursive:true})).find(p=>p.endsWith('current'));
  assert.ok(current);
  await writeFile(join(saveDir,current),'interrupted');
  const other=player('different');
  assert.equal((await game.play(other.session,other.caller,{resume:true})).message,'No valid checkpoint');
  c.info=undefined;
  c.send('2');
  await until(()=>c.info?.stats.shown>2 && c.state.ammo===first.ammo,'recover previous save');
  c.send('q');
  await until(()=>!game.occupied(),'campaign return');
  c.send('q');
  await c.task;
  assert.equal(c.session.closed,false);
  console.log('PASS campaign, movement, ammo, stereo stream, save/load, caller isolation, recovery and lobby');
  for(const rule of ['dm','team','coop']) {
    const party=['web','sixel','ansi','web'].map((mode,i)=>{
      const c=player(rule+i,mode);
      c.run(game.play(c.session,c.caller,{rule,team:i%2+1,share:i===0}));
      return c;
    });
    await until(()=>party.every(c=>c.info?.stats.shown>1 && c.state?.ammo>0),'four players '+rule);
    const initial=party.map(c=>c.state);
    assert.equal(game.list({id:'denied'}).length,0);
    const views=game.list({id:'viewer'});
    assert.equal(views.length,1);
    const watcher=player('viewer');
    watcher.run(game.watch(watcher.session,watcher.caller,views[0].slot));
    await assert.rejects(game.play(other.session,other.caller,{rule}),/occupied/);
    await until(()=>watcher.info?.stats.shown>1,'spectator');
    watcher.send('p');
    await until(()=>watcher.session.screen.ch.slice(0,8).join('')==='Watching','PiP');
    watcher.send('f');
    for(const c of party) shoot(c);
    await until(()=>party.every((c,i)=>c.state.yaw!==initial[i].yaw &&
      c.state.ammo<initial[i].ammo && c.sound),'aim, fire and audio '+rule);
    assert.ok(party[0].info.stats.modes.kitty && party[1].info.stats.modes.sixel &&
      party[2].info.stats.modes.blocks);
    for(const c of party) c.send('q');
    await Promise.all([...party,watcher].map(c=>c.task));
    assert.equal(game.occupied(),0);
    assert.equal(watcher.session.reading,false);
    console.log('PASS',rule,'4 players + viewer, Kitty/Sixel/ANSI, aim, fire, audio, capacity, PiP, exit');
  }
} catch(error) {
  console.error(log.slice(-700));
  throw error;
} finally {
  for(const c of all) c.session.close();
  await game.close();
  await rm(saveDir,{recursive:true,force:true});
}
