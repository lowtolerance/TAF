// Build two offline examples through the public web exporter. Give Night Watch
// a short branching route for file viewers that only render HTML and CSS.
import assert from 'node:assert/strict';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {buildPage} from '@lowtolerance/taf/dev';
import {root} from '../src/dev/project.js';
import {createWatch} from '../examples/night-watch/simulation.js';
import {cells} from '../examples/night-watch/art.js';

const choices=[
  [['Go to the corner','wwdd'],['Wait two turns first','..wwdd']],
  [['Whistle and move up','xwdd'],['Approach quietly','wdd']],
  [['Cross silently','dw'],['Whistle and cross','xdw']],
  [['Run for the key','wwwdd'],['Whistle before running','xwwwdd']],
  [['Take the east hall','dddssssdd']],
  [['Whistle at the corner','xdsssddd'],['Dash for the exit','dsssddd']],
];
const moves={w:'up',d:'right',s:'down',x:'whistle','.':'wait'};
const escape=ch=>({'<':'&lt;','>':'&gt;','&':'&amp;'})[ch]??ch;

function board(watch) {
  const {ch,cols}=cells(watch,0);
  let html='';
  for (let i=0;i<ch.length;i++) {
    if (i && i%cols===0) html+='\n';
    const glyph=ch[i];
    const color=('@KE'.includes(glyph)?'mark':':<>v^'.includes(glyph)?'danger':'');
    html+=color ? '<b class="'+color+'">'+escape(glyph)+'</b>' : escape(glyph);
  }
  return '<pre>'+html+'</pre>';
}

function pocket(html) {
  const pages=[],results=new Set();
  function visit(path,depth) {
    const watch=createWatch();
    for (const key of path) watch.move(moves[key]);
    const {game:{world},player,guards}=watch;
    const id=pages.length;
    pages.push('');
    const link=(label,next)=>'<label for="route'+next+'">'+label+'</label>';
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
    pages[id]='<input type="radio" hidden name="route" id="route'+id+'"'+(id?'':' checked')+'>'+
      '<section><h2>'+status+' · T'+world.tick+'</h2>'+board(watch)+
      '<div>'+guardsText+'</div><div class="options">'+command+'</div></section>';
    return id;
  }
  visit('',0);
  assert.deepEqual(results,new Set(['escaped','caught']));
  // The regular page hides the launch panel after the first successful paint.
  // Keep its startup-error message and make these controls independent of JS.
  const css=`
  [data-taf=boot]{padding:10px;gap:10px;align-content:safe center}
  .pocket section{display:none}.pocket input:checked+section{display:block}
  .pocket h2{font-size:16px;margin:4px;color:#ffda78}
  .pocket pre{font:clamp(10px,3.9vw,19px)/1.15 monospace;margin:12px 0;color:#8ea4c0}
  .pocket .mark{color:#80ffda}.pocket .danger{color:#ff6b78}
  .pocket .options{display:grid;gap:7px;margin:14px 0 6px}
  .pocket label{display:grid;place-content:center;border-radius:6px;min-height:48px;
    cursor:pointer;touch-action:manipulation;background:#283755;color:white}
  .pocket label:active{background:#4b6899}
  [data-taf=boot] p{font-size:13px;color:#b1bed9;max-width:40ch}
  `;
  const tip='<p>Choose a route below. Open this file in a browser with JavaScript for free movement and all four tiers.</p>';
  const content=tip+'<div class="pocket">'+pages.join('')+'</div><p>You are @. Avoid red sight lines.</p>';
  const start=html.indexOf('<p>Starting…</p>'),stop=html.indexOf('</div>',start);
  assert.ok(start>0 && stop>start);
  return html.slice(0,start).replace('</style>',css+'</style>')+content+html.slice(stop);
}

const out=mkdtempSync(join(tmpdir(),'taf-games-'));
for (const [name,title,file] of [['night-watch','Night Watch','Night-Watch-Mobile.html'],['roofline','Roofline','Roofline.html']]) {
  const directory=join(out,'build');
  try {
    mkdirSync(join(directory,'node_modules/@lowtolerance'),{recursive:true});
    for (const [from,to] of [['.','@lowtolerance/taf'],['node_modules/typescript','typescript'],['node_modules/esbuild','esbuild']])
      symlinkSync(join(root,from),join(directory,'node_modules',to),'junction');
    cpSync(join(root,'examples',name),join(directory,'src'),{recursive:true});
    const json=(file,data)=>writeFileSync(join(directory,file),JSON.stringify(data));
    json('package.json',{private:true,name,type:'module'});
    json('tsconfig.json',{compilerOptions:{target:'ES2022',module:'NodeNext',allowJs:true,
      types:[],rootDir:'src',outDir:'dist'},include:['src']});
    json('src/web.json',{title:title+' | TAF Game'});
    const {web}=await buildPage({directory,minCols:40});
    const html=readFileSync(join(directory,web.file),'utf8');
    writeFileSync(join(out,file),name==='night-watch'?pocket(html):html);
    console.log(join(out,file));
  } finally {
    rmSync(directory,{force:true,recursive:true});
  }
}
