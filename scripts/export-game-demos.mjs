// Build standalone examples. The turn-based demos also include real board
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

function board({ch,cols}) {
  let html='';
  for (let i=0;i<ch.length;i++) {
    if (i && i%cols===0) html+='\n';
    const glyph=ch[i];
    const color='@KE+A'.includes(glyph)?'mark':':<>v^'.includes(glyph)?'danger':
      glyph==='*'?'beacon':'234'.includes(glyph)?'crew':'';
    html+=color ? '<b class="'+color+'">'+escape(glyph)+'</b>' : escape(glyph);
  }
  return '<pre>'+html+'</pre>';
}

function step(id,heading,frame,caption,commands) {
  return '<input type="radio" hidden name="route" id="route'+id+'"'+(id?'':' checked')+'>'+
    '<section><h2>'+escape(heading)+'</h2>'+board(frame)+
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
    pages[id]=step(id,status+' · T'+world.tick,cells(watch,0),guardsText,command);
    return id;
  }
  visit('',0);
  assert.deepEqual(results,new Set(['escaped','caught']));
  return pocket(html,pages,'Choose a route below.','You are @. Avoid red sight lines.');
}

function echoVault(html) {
  const pages=[],game=expedition(17);
  try {
    for (;;) {
      const {level,state}=game;
      const me=state.entities[0],{safe}=state.meta,done=safe===4;
      assert.ok(state.tick===pages.length && pages.length<256,'bounded guided dive');
      const goal=done?'VAULT CLEAR':me.safe?'Wait for crew':me.charged?'Reach E':'Find *';
      const title=goal+' · '+safe+'/4 SAFE · T'+state.tick;
      const caption=done?'All beacons recovered':me.safe?'Crew approaching':level.cue(me).caption;
      const next=me.safe?'Advance crew':'Swim '+level.guide(me);
      const buttons=(done?'':link(next,state.tick+1))+(state.tick?link('Restart',0):'');
      pages.push(step(state.tick,title,diveCells(level,state,1,true),caption,buttons));
      if (done) break;
      game.turn();
    }
  } finally { game.close(); }
  return pocket(html,pages,'Take a guided dive below.','You are @. Follow + to the beacon * and then the exit E.');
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
      pages.push(step(n,heading,harborCells(scene),prompt(view).replace(/^X /,'').replace(' X Claim',' Claim'),buttons));
      if (done) break;
      assert.ok(port.act(next));
    }
  } finally { port.close(); }
  return pocket(html,pages,'Guide both sailors, one shift at a time.','You are @. Build at +, then follow the sand to A.');
}

function pocket(html,pages,intro,legend) {
  // The regular page hides the launch panel after the first successful paint.
  // Keep its startup-error message and make these controls independent of JS.
  const css=`
  [data-taf=boot]{padding:10px;gap:10px;align-content:safe center}
  .pocket section{display:none}.pocket input:checked+section{display:block}
  .pocket h2{font-size:16px;margin:4px;color:#ffda78}
  .pocket pre{font:clamp(10px,3.9vw,19px)/1.15 monospace;margin:12px 0;color:#8ea4c0}
  .pocket .mark{color:#80ffda}.pocket .danger{color:#ff6b78}
  .pocket .beacon{color:#ffda78}.pocket .crew{color:#e0abff}
  .pocket .options{display:grid;gap:7px;margin:14px 0 6px}
  .pocket label{display:grid;place-content:center;border-radius:6px;min-height:48px;
    cursor:pointer;touch-action:manipulation;background:#283755;color:white}
  .pocket label:active{background:#4b6899}
  [data-taf=boot] p{font-size:13px;color:#b1bed9;max-width:40ch}
  `;
  const tip='<p>'+escape(intro)+' Open this file in a browser with JavaScript for free movement and all four tiers.</p>';
  const content=tip+'<div class="pocket">'+pages.join('')+'</div><p>'+escape(legend)+'</p>';
  const start=html.indexOf('<p>Starting…</p>'),stop=html.indexOf('</div>',start);
  assert.ok(start>0 && stop>start);
  return html.slice(0,start).replace('</style>',css+'</style>')+content+html.slice(stop);
}

const out=mkdtempSync(join(tmpdir(),'taf-games-'));
for (const [name,title,file,guide] of [
  ['night-watch','Night Watch','Night-Watch-Mobile.html',nightWatch],
  ['roofline','Roofline','Roofline.html'],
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
    writeFileSync(join(out,file),guide?guide(html):html);
    console.log(join(out,file));
  } finally {
    rmSync(directory,{force:true,recursive:true});
  }
}
