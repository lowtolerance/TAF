// Disposable native integration fixture, using LibreQuake Lite.
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {createQuake} from './index.js';
import {meter} from './baseline.js';

const [engine,dataDir]=process.argv.slice(2);
const saveDir=await mkdtemp(join(tmpdir(),'q8-'));
const sessions=[];
let allowed=true;
const game=await createQuake({engine,dataDir,saveDir,maxPlayers:2,port:29481,
  rotation:{dm:['lq_e0m1','lq_e0m5']},roundSeconds:5,reconnectMs:1200,
  canWatch:id=>allowed && id==='viewer'});
function seat(id){
  const {session}=meter('web');
  sessions.push(session);
  const c={session,id,name:id,ready(info){c.info=info;},pixelSink(){return true;}};
  c.key=name=>session.post({name});
  return c;
}
async function until(fn,label){
  for(let i=0;i<400;i++){
    if(fn())return;
    await sleep(25);
  }
  throw Error('Timed out: '+label);
}
try{
  const a=seat('Alice'),b=seat('Bob'),v=seat('viewer');
  const enter=c=>game.play(c.session,c,{rule:'dm',share:true});
  const first=enter(a),second=enter(b);
  await until(()=>a.info?.stats.shown && b.info?.stats.shown,'initial frames');
  const room=()=>game.standings(v)[0];
  assert.equal(room().playing,2);
  assert.equal(room().next,'lq_e0m5');
  assert.equal(room().scores.length,2);
  await until(()=>room().scores.every(p=>Number.isInteger(p.frags)),'native scores');
  assert.equal(game.standings(a)[0].scores.length,0);
  const viewing=game.watch(v.session,v,a.info.slot);
  await until(()=>v.info?.stats.shown,'viewer');
  v.key('right');
  await until(()=>v.info?.slot===b.info.slot && v.info.stats.shown,'switch');
  allowed=false;
  v.key('left');
  await viewing;
  assert.equal(v.session.reading,false);
  allowed=true;
  a.session.close();
  await first;
  assert.equal(game.canResume(a),true);
  assert.equal(room().held,1);
  assert.equal(room().scores.length,1);
  await assert.rejects(game.play(v.session,v,{rejoin:true}),/expired/);
  await assert.rejects(enter(v),/occupied/);
  const back=seat('Alice');
  const returned=game.play(back.session,back,{rejoin:true});
  await until(()=>back.info?.stats.shown,'resume');
  assert.equal(back.info.pid,a.info.pid);
  assert.equal(back.info.slot,a.info.slot);
  assert.equal(game.advance('dm'),true);
  await until(()=>room().map==='lq_e0m5','map rotation');
  const before=back.info.stats.shown;
  await until(()=>back.info.stats.shown>before+15,'new map frames');
  assert.equal(room().next,'lq_e0m1');
  await until(()=>room().map==='lq_e0m1','scheduled return');
  back.session.close();
  await returned;
  await until(()=>game.occupied()===1,'seat expiry');
  assert.equal(game.canResume(a),false);
  b.key('escape');
  await second;
  assert.equal(game.occupied(),0);
  console.log('PASS shared standings, spectator switch/revocation, reserved seat, identity, same PID, rotation, expiry');
}finally{
  for(const session of sessions)session.close();
  await game.close();
  await rm(saveDir,{recursive:true,force:true});
}
