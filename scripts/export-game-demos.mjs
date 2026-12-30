// Build standalone examples. The demos also include real board
// states and route controls for viewers that only render HTML and CSS.
import assert from 'node:assert/strict';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {buildPage} from '@lowtolerance/taf/dev';
import {root} from '../src/dev/project.js';
import {createWatch} from '../examples/night-watch/simulation.js';
import {cells} from '../examples/night-watch/art.js';
import {expedition} from '../examples/echo-vault/vault.js';
import {cells as diveCells} from '../examples/echo-vault/art.js';

import {tidepost} from '../examples/tidepost/harbor.js';
import {cells as harborCells} from '../examples/tidepost/art.js';
import {board} from './game-board.mjs';
import {voyage,nextMove} from '../examples/star-ferry/app.js';
import {textChart} from '../examples/star-ferry/art.js';
import {createCourse,goal} from '../examples/roofline/course.js';
import {cells as roofCells} from '../examples/roofline/art.js';
import {start,choose,options,describe,recommend} from '../examples/ashwing/run.js';
import {cells as ashCells} from '../examples/ashwing/art.js';
import {prompt} from '../examples/tidepost/app.js';

const choices=[
  [['Go to the corner','wwdd'],['Wait two turns first','..wwdd']],
  [['Whistle and move up','xwdd'],['Approach quietly','wdd']],
  [['Cross silently','dw'],['Whistle and cross','xdw']],
  [['Run for the key','wwwdd'],['Whistle before running','xwwwdd']],
  [['Take the east hall','dddssssdd']],
  [['Whistle at the corner','xdsssddd'],['Dash for the exit','dsssddd']],
];
const moves={w:'up',d:'right',s:'down',x:'whistle','.':'wait'};
const escape=text=>text.replace(/[<>&]/g,ch=>({'<':'&lt;','>':'&gt;','&':'&amp;'})[ch]);
const link=(label,next)=>'<label for="route'+next+'">'+escape(label)+'</label>';

function ashwing(html) {
  const pages=[],outcomes=new Set();
  function visit(s) {
    const id=pages.length;
    assert.ok(id<64 && s.stage!=='lost','bounded guided duel');
    pages.push('');
    const all=options(s),next=recommend(s);
    const choices=all.filter(c=>c.id===next || ['offer','fate'].includes(s.stage));
    choices.sort((a,b)=>Number(b.id===next)-Number(a.id===next));
    const buttons=choices.map(c=>link(c.text,visit(choose(s,c.id)))).join('');
    if (!all.length) outcomes.add(s.ending);
    const [main,detail]=describe(s);
    const status=s.stage==='duel'?'HP '+s.hp+' · MP '+s.power.resources.mana+' · Dragon '+s.enemy+' · ':'';
    pages[id]=step(id,main,ashCells(s,'ansi16',80,20,id,.5),status+detail,
      buttons+(id?link('Restart',0):''));
    return id;
  }
  visit(start());
  assert.deepEqual(outcomes,new Set(['share','vale','brood']));
  return pocket(html,pages,'Choose an oath and follow the guided duel.','Ask Mara about the egg to unlock a third ending.');
}

function ferry(html) {
  const pages=[],trip=voyage();
  do {
    const n=pages.length,move=nextMove(trip),scene=trip.game.scene;
    assert.ok(n<96);
    const title=trip.arrived()?'All four stars delivered':(scene==='inlet'?'Inlet':'Sound')+
      ' · '+trip.game.world.get(trip.boat,'cargo')+'/4 stars';
    const action=(move?link('Sail '+move,n+1):'')+(n?link('Restart',0):'');
    const cue=trip.arrived()?'Docked':trip.remaining().length?'Collect the two gold stars.':'Sail to the green dock.';
    pages.push(step(n,title,textChart(trip,'ansi16',80,22,n),cue,action));
    if (!move) break;
    trip.move(move);
  } while (true);
  return pocket(html,pages,'Plot a course through both charts.','Steer the white sail around the violet reefs.');
}

function roofline(html) {
  const pages=[],course=createCourse();
  for (let tick=0;tick<400;tick++) {
    const n=pages.length,done=course.result();
    if (done || tick%15===0) {
      const frame=course.frame();
      const title=done?'DELIVERED':frame.s.motion.toUpperCase()+' · '+Math.ceil((goal-frame.s.x)/16)+' m';
      const buttons=(done?'':link('Next move',n+1))+(n?link('Restart',0):'');
      pages.push(step(n,title,roofCells(frame,'ansi16',false,80,21),
        done?'Beacon reached.':'Cross the rooftops to the beacon.',buttons));
    }
    if (done) break;
    course.step({demo:true});
  }
  assert.equal(course.result(),'delivered');
  return pocket(html,pages,'Step through a courier run.','Watch for the white chevrons at each jump.');
}

function step(id,heading,frame,caption,commands) {
  return '<input type="radio" hidden name="route" id="route'+id+'"'+(id?'':' checked')+'>'+
    '<section><h2>'+escape(heading)+'</h2>'+board(frame,id)+
    '<div>'+escape(caption)+'</div><div class="options">'+commands+'</div></section>';
}

function nightWatch(html) {
  const pages=[],results=new Set();
  function visit(path,depth) {
    const watch=createWatch();
    for (const key of path) watch.move(moves[key]);
    const {game:{world},player,guards}=watch;
    const id=pages.length;
    pages.push('');
    const end=watch.result();
    const held=world.get(player,'key');
    let command;
    if (end==='playing') {
      assert.ok(choices[depth],'every route has a conclusion');
      command=choices[depth].map(([label,keys])=>link(label,visit(path+keys,depth+1))).join('');
    } else {
      results.add(end);
      command=link('Try again',0);
    }
    const status=end==='playing' ? (held?'Key held · Reach E':'Steal K · Reach E') : end.toUpperCase();
    const guardsText=guards.map((g,i)=>'G'+(i+1)+' '+world.get(g,'mind').state).join('   ');
    pages[id]=step(id,status+' · T'+world.tick,cells(watch,0,'ansi16',{cols:76,rows:20}),guardsText,command);
    return id;
  }
  visit('',0);
  assert.deepEqual(results,new Set(['escaped','caught']));
  return pocket(html,pages,'Choose a route below.','You’re in teal. Take the gold key to the green exit. Avoid red sight lines.');
}

function echoVault(html) {
  const pages=[],game=expedition(17);
  try {
    for (;;) {
      const {level,state}=game;
      const me=state.entities[0],{safe}=state.meta,done=safe===4;
      assert.ok(state.tick===pages.length && pages.length<256,'bounded guided dive');
      const goal=done?'VAULT CLEAR':me.safe?'Wait for crew':me.charged?'Reach the exit':'Find the beacon';
      const title=goal+' · '+safe+'/4 SAFE · T'+state.tick;
      const caption=done?'All beacons recovered':me.safe?'Crew approaching':level.cue(me).caption;
      const next=me.safe?'Advance crew':'Swim '+level.guide(me);
      const buttons=(done?'':link(next,state.tick+1))+(state.tick?link('Restart',0):'');
      pages.push(step(state.tick,title,diveCells(level,state,1,true,'ansi16',{cols:76,rows:20}),caption,buttons));
      if (done) break;
      game.turn();
    }
  } finally { game.close(); }
  return pocket(html,pages,'Take a guided dive below.','You’re the white diver. Follow the sonar trail to the gold beacon, then the green exit.');
}

function harbor(html) {
  const pages=[],port=tidepost();
  try {
    for (;;) {
      const view=port.read(),{state,who,next,scene}=view;
      const n=pages.length,done=state.phase==='done';
      assert.ok(n<80 && (done || next));
      const heading=done?'HARBOR LIT':(who??'OFFLINE')+' · '+(scene.dawn?'Low tide':'High tide');
      const action=next==='next'?'Next login (+8h)':next==='use'?'Use':('Walk '+next);
      const buttons=(done?'':link(action,n+1))+(n?link('Restart',0):'');
      pages.push(step(n,heading,harborCells(scene,'ansi16',76,20,n),prompt(view).replace(/^X /,'').replace(' X Claim',' Claim'),buttons));
      if (done) break;
      assert.ok(port.act(next));
    }
  } finally { port.close(); }
  return pocket(html,pages,'Guide both sailors, one shift at a time.','Look for the white cap. Build at the gold flag and bring fuel across at low tide.');
}

function pocket(html,pages,intro,legend) {
  // The regular page hides the launch panel after the first successful paint.
  // Keep its startup-error message and make these controls independent of JS.
  const css=`
  [data-taf=boot]{padding:12px;gap:9px;align-content:safe center;background:#070811}
  [data-taf=boot] strong{letter-spacing:.06em;text-transform:uppercase}
  .pocket{width:min(100%,760px);min-width:0}
  .pocket section{display:none}.pocket input:checked+section{display:block}
  .pocket h2{font-size:16px;margin:0;padding:7px;color:#ffe98c;background:#171a34}
  .pocket svg{display:block;width:100%;max-height:52dvh;margin:0 auto 12px}
  .pocket .options{display:flex;gap:8px;margin:12px 0 6px;justify-content:center;flex-wrap:wrap}
  .pocket label{display:grid;place-content:center;border-radius:5px;min-height:48px;flex:1 0 140px;
    cursor:pointer;touch-action:manipulation;background:#283755;color:white;font-weight:bold;padding:5px}
  .pocket label:first-child{background:#6bf1f9;color:#090e20}
  .pocket label:active{background:#ffe98c;color:#070811}
  [data-taf=boot] p{font-size:13px;color:#b1bed9;max-width:52ch}
  `;
  const tip='<p>'+escape(intro)+'</p>';
  const content=tip+'<div class="pocket">'+pages.join('')+'</div><p>'+escape(legend)+'</p><p>For free play and all four tiers, open the file in a browser with JavaScript enabled.</p>';
  const start=html.indexOf('<p>Starting…</p>'),stop=html.indexOf('</div>',start);
  assert.ok(start>0 && stop>start);
  return html.slice(0,start).replace('</style>',css+'</style>')+content+html.slice(stop);
}

const out=mkdtempSync(join(tmpdir(),'taf-games-'));
for (const [name,title,file,guide] of [
  ['ashwing','Ashwing','Ashwing.html',ashwing],
  ['star-ferry','Star Ferry','Star-Ferry.html',ferry],
  ['night-watch','Night Watch','Night-Watch-Mobile.html',nightWatch],
  ['roofline','Roofline','Roofline.html',roofline],
  ['echo-vault','Echo Vault','Echo-Vault.html',echoVault],
  ['tidepost','Tidepost','Tidepost.html',harbor],
]) {
  // Isolate dependency discovery. Node caches package lookups by path.
  const directory=join(out,name);
  try {
    mkdirSync(join(directory,'node_modules/@lowtolerance'),{recursive:true});
    for (const [from,to] of [['.','@lowtolerance/taf'],['node_modules/typescript','typescript'],['node_modules/esbuild','esbuild']])
      symlinkSync(join(root,from),join(directory,'node_modules',to),'junction');
    if (name==='echo-vault')
      symlinkSync(join(root,'packages/audio'),join(directory,'node_modules/@lowtolerance/taf-audio'),'junction');
    cpSync(join(root,'examples',name),join(directory,'src'),{recursive:true});
    const json=(file,data)=>writeFileSync(join(directory,file),JSON.stringify(data));
    json('package.json',{private:true,name,type:'module'});
    json('tsconfig.json',{compilerOptions:{target:'ES2022',module:'NodeNext',allowJs:true,
      types:[],rootDir:'src',outDir:'dist'},include:['src']});
    json('src/web.json',{title:title+' | TAF Game'});
    const {web}=await buildPage({directory,minCols:40});
    assert.equal(web.audio,name==='echo-vault');
    const html=readFileSync(join(directory,web.file),'utf8');
    writeFileSync(join(out,file),guide(html));
    console.log(join(out,file));
  } finally {
    rmSync(directory,{force:true,recursive:true});
  }
}
