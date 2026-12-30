// Validate the actual starter import path in a disposable strict JSX project.
// Pass --write to regenerate the public GitHub index and terminal thumbnails.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {assertAccessible, assertCleanCapture, captureApp} from '@lowtolerance/taf/testing';
import {buildProject} from '../../src/dev/compiler.js';
import {compileApps} from '../../embedded/portable.mjs';
import {portableModule} from './check-native.mjs';
import {widgets} from './catalog.mjs';
import {palette} from './gallery/palette.mjs';
import {build} from 'esbuild';

const path = name => fileURLToPath(new URL(name,import.meta.url));
const read = name => readFileSync(path(name),'utf8').replaceAll('\r\n','\n');
const write = process.argv.includes('--write');
function generated(name, data) {
  if (write) writeFileSync(path(name),data);
  else assert.equal(read(name),data,'Refresh ' + name + ' with node examples/widgets/check.mjs --write');
}

const taps = {
  'filter-list': [{text:'fm'},{tap:[6,5]},{tap:[6,5]}],
  'detail-tabs': [{tap:[21,3]}],
  'choice-row': [{tap:[16,5]}],
  'confirm-row': [{tap:[18,7]}],
  'switch-list': [{tap:[6,7]}],
  'page-nav': [{tap:[32,8]},{tap:[32,8]}],
  'progress-card': Array.from({length:5},()=>({tap:[16,9]})),
  'action-menu': [{tap:[8,4]}],
};
const xml = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function preview({ch,fg,bg,at},name) {
  const parts = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="424" height="294" viewBox="0 0 424 294">',
    '<title>' + xml(name) + ' · TAF 40 × 15</title>',
    '<rect width="424" height="294" rx="10" fill="'+palette[0]+'"/>',
    '<g font-family="DejaVu Sans Mono,monospace" font-size="16" xml:space="preserve">',
  ];
  for (let start=0;start<600;) {
    const x=12+10*(start%40), y=12+18*Math.floor(start/40);
    let f=palette[fg[start]] ?? palette[7], b=palette[bg[start]] ?? palette[0];
    if (at[start]&32) [f,b]=[b,f];
    let end = start+1;
    while (end%40 && fg[end]===fg[start] && bg[end]===bg[start] && at[end]===at[start]) end++;
    const text = ch.slice(start,end).join(''), width=(end-start)*10;
    if (b!==palette[0]) parts.push(`<rect x="${x}" y="${y}" width="${width}" height="18" fill="${b}"/>`);
    if (text.trim()) parts.push(`<text x="${x}" y="${y+14}" fill="${f}" textLength="${width}" lengthAdjust="spacingAndGlyphs">${xml(text)}</text>`);
    start=end;
  }
  return parts.join('\n')+'\n</g>\n</svg>\n';
}

const table = widgets.map(w => '| ['+w.name+'](#'+w.anchor+') | '+(w.symbol ? 'Desktop' : 'Desktop + S3')+
  ' | ['+w.id+'.jsx]('+w.path+') |').join('\n');
const sections = [];
const directory = mkdtempSync(path('out/verify-'));
const src = join(directory,'src'), folder = join(src,'widgets');
const desktop = widgets.filter(w=>w.symbol);
const get = (...args) => execFileSync(process.execPath,[path('get.mjs'),...args],{stdio:'pipe'});
try {
  mkdirSync(folder,{recursive:true});
  copyFileSync(path('../../src/dev/templates/jsx/tsconfig.json'), join(directory,'tsconfig.json'));
  writeFileSync(join(src,'app.jsx'),"export {default} from './progress-card.js';\n");
  for (const w of widgets) {
    assert.match(w.anchor,/^[a-z0-9-]+$/);
    get(w.id,folder);
    assert.equal(readFileSync(join(folder,w.id+'.jsx'),'utf8'), w.source);
    if (w.symbol) {
      copyFileSync(path('out/kit/'+w.id+'.jsx'),join(src,w.id+'.jsx'));
    } else {
      // Keep the portable dialect out of the desktop starter's TS project.
      copyFileSync(join(folder,w.id+'.jsx'),join(directory,w.id+'.jsx'));
      rmSync(join(folder,w.id+'.jsx'));
    }
  }
  const existing = join(folder,'filter-list.jsx');
  const original = readFileSync(existing,'utf8');
  assert.throws(()=>get('filter-list',folder));
  assert.equal(readFileSync(existing,'utf8'),original);
  assert.throws(()=>get('../filter-list',folder));
  try { buildProject({directory}); }
  catch (e) { console.error(e.diagnostics); throw e; }

  const capture = async (module,profile,steps) => {
    const result=await captureApp(module.default,{profile,cols:40,rows:15,steps});
    assertCleanCapture(result);
    assertAccessible(result);
    return result;
  };
  for (const w of widgets) {
    const {name,id,path:file,symbol,keys,tip,summary}=w;
    const module=symbol ? await import(pathToFileURL(join(directory,'dist/widgets',id+'.js'))) :
      await portableModule(compileApps([{name:id+'.jsx',source:w.source}]).apps[0].desktop);
    const steps=keys.map(key=>({key}));
    const first=await capture(module,'web',[]);
    const after=await capture(module,'web',steps);
    assert.deepEqual((await capture(module,'ansi',steps)).text,after.text,id);
    assert.notDeepEqual(after.frame,first.frame,id);
    if (symbol) {
      assert.equal(typeof module[symbol],'function');
      const types = read('out/kit/widgets/'+id+'.d.ts');
      assert.ok(types.includes('export function '+symbol+'(') || types.includes('export function '+symbol+'<'));
      assert.doesNotMatch(types,/import\(['"]\.|export default/);
      assert.match(types,/import\("@lowtolerance\/taf"\)\.ViewNode/);
      const usage=await import(pathToFileURL(join(directory,'dist',id+'.js')));
      assert.deepEqual((await capture(usage,'web',steps)).frame,after.frame);
      assert.deepEqual((await capture(module,'web',taps[id])).text,after.text);
      // The JS-only module and the JSX drop-in must behave identically.
      const bundled=await build({entryPoints:[path('out/kit/'+id+'.jsx')],bundle:true,
        jsx:'automatic',jsxImportSource:'@lowtolerance/taf',platform:'node',format:'esm',
        packages:'external',write:false,metafile:true});
      assert.equal(Object.keys(bundled.metafile.inputs).length,2);
      const output=join(directory,id+'.mjs');
      writeFileSync(output,bundled.outputFiles[0].text);
      const linked=await import(pathToFileURL(output));
      assert.deepEqual((await capture(linked,'web',steps)).frame,after.frame);
    }
    generated('previews/'+id+'.svg',preview(first.frame,name));
    const raw='https://raw.githubusercontent.com/lowtolerance/TAF/refs/heads/experimental/jsx-widgets/examples/widgets/'+file;
    const use=symbol ? "import { "+symbol+" } from './widgets/"+id+".js';" :
      'node examples/widgets/get.mjs '+id+' examples/portable';
    sections.push('## '+name+'\n\n'+summary+'\n\n!['+name+' initial screen](previews/'+id+'.svg)\n\n'+
      '**Try** '+keys.map(k=>'`'+k+'`').join(' → ')+'\n\n'+tip+'\n\n```'+(symbol?'jsx':'sh')+'\n'+use+
      '\n```\n\n[View source]('+file+') · [Raw JSX]('+raw+') · [Index](#widgets)');
  }
  const doc=read('guide.md').trim()+'\n\n## Widgets\n\n| Example | Target | Source |\n| --- | --- | --- |\n'+table+
    '\n\n'+sections.join('\n\n')+'\n';
  generated('README.md',doc);
  console.log(desktop.length,'desktop starter imports, pointer traces and independent JS modules checked');
  console.log(widgets.length,'ANSI and web traces, source files, deep links and previews checked');
} finally {
  rmSync(directory,{recursive:true,force:true,maxRetries:5});
}
