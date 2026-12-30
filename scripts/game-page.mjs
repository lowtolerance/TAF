// One bundler and one script-free ANSI guide for the offline exports.
import assert from 'node:assert/strict';
import {cpSync,mkdirSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {buildPage} from '@lowtolerance/taf/dev';
import {root} from '../src/dev/project.js';
import {board} from './game-board.mjs';

const escape=text=>text.replace(/[<>&]/g,ch=>({'<':'&lt;','>':'&gt;','&':'&amp;'})[ch]);
export const link=(label,next)=>'<label for="route'+next+'">'+escape(label)+'</label>';

export function step(id,heading,frame,caption,commands) {
  return '<input type="radio" hidden name="route" id="route'+id+'"'+(id?'':' checked')+'>'+
    '<section><h2>'+escape(heading)+'</h2>'+board(frame,id)+
    '<div>'+escape(caption)+'</div><div class="options">'+commands+'</div></section>';
}

export function pocket(html,pages,intro,legend) {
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

export async function exportGame(out,name,title,file,guide,sound=false) {
  // Isolate dependency discovery. Node caches package lookups by path.
  const directory=join(out,name);
  try {
    mkdirSync(join(directory,'node_modules/@lowtolerance'),{recursive:true});
    for (const [from,to] of [['.','@lowtolerance/taf'],['node_modules/typescript','typescript'],['node_modules/esbuild','esbuild']])
      symlinkSync(join(root,from),join(directory,'node_modules',to),'junction');
    if (sound)
      symlinkSync(join(root,'packages/audio'),join(directory,'node_modules/@lowtolerance/taf-audio'),'junction');
    cpSync(join(root,'examples',name),join(directory,'src'),{recursive:true});
    const json=(file,data)=>writeFileSync(join(directory,file),JSON.stringify(data));
    json('package.json',{private:true,name,type:'module'});
    json('tsconfig.json',{compilerOptions:{target:'ES2022',module:'NodeNext',allowJs:true,
      types:[],rootDir:'src',outDir:'dist'},include:['src']});
    json('src/web.json',{title:title+' | TAF Game'});
    const {web}=await buildPage({directory,minCols:40});
    assert.equal(web.audio,sound);
    const html=readFileSync(join(directory,web.file),'utf8');
    writeFileSync(join(out,file),guide(html));
    console.log(join(out,file));
  } finally {
    rmSync(directory,{force:true,recursive:true});
  }
}
