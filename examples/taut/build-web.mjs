// Write TAUT as one web page. The note workers travel inside it as text.
//   node examples/taut/build-web.mjs OUTPUT.html
import {cpSync,mkdirSync,mkdtempSync,rmSync,symlinkSync,writeFileSync,readFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {buildPage} from '../../src/dev/index.js';

const here=fileURLToPath(new URL('.',import.meta.url)), root=resolve(here,'../..');
const output=resolve(process.argv[2]??'taut.html'), directory=mkdtempSync(join(tmpdir(),'taut-'));
try {
  mkdirSync(join(directory,'src')); mkdirSync(join(directory,'node_modules/@lowtolerance'),{recursive:true});
  // TAUT is 2D. Leave the 3D solver's megabytes out of the page.
  const modules=join(directory,'node_modules'), flat=join(modules,'@dimforge/rapier3d-compat');
  for(const part of ['src','package.json']) cpSync(join(root,part),join(modules,'@lowtolerance/taf',part),{recursive:true});
  mkdirSync(flat,{recursive:true});
  writeFileSync(join(flat,'package.json'),'{"name":"@dimforge/rapier3d-compat","version":"0.0.0","type":"module","exports":"./index.js"}');
  writeFileSync(join(flat,'index.js'),'export const init=async()=>{ throw Error("This page has no 3D solver"); };\n');
  for(const [from,to] of [['packages/audio','@lowtolerance/taf-audio'],['node_modules/@dimforge/rapier2d-compat','@dimforge/rapier2d-compat'],
    ['node_modules/typescript','typescript'],['node_modules/esbuild','esbuild']])
    symlinkSync(join(root,from),join(directory,'node_modules',to),'junction');
  for(const file of readdirSync(here)) if(/\.js$/.test(file) && file!=='run.js') cpSync(join(here,file),join(directory,'src',file));
  const worker=await build({entryPoints:[join(here,'worker.js')],bundle:true,write:false,format:'esm',platform:'browser',
    target:'es2022',minify:true,external:['node:*','@dimforge/rapier3d-compat'],legalComments:'none',alias:{'@lowtolerance/taf/physics':join(root,'src/physics/index.js')}});
  // A classic worker has no top-level await, so wrap the module.
  const code='(async()=>{'+worker.outputFiles[0].text+'})()';
  writeFileSync(join(directory,'src/worker-text.js'),'export default '+JSON.stringify(code)+';\n');
  rmSync(join(directory,'src/worker.js'));
  cpSync(join(here,'taf.json'),join(directory,'taf.json'));
  writeFileSync(join(directory,'package.json'),'{"type":"module","private":true}');
  writeFileSync(join(directory,'tsconfig.json'),JSON.stringify({compilerOptions:{target:'ES2022',module:'NodeNext',
    allowJs:true,resolveJsonModule:true,skipLibCheck:true,types:[],rootDir:'src',outDir:'dist'},include:['src']}));
  const {web}=await buildPage({directory});
  writeFileSync(output,readFileSync(join(directory,web.file)));
  console.log(output+' '+Math.round(web.bytes/1024)+' KB, audio '+web.audio);
} catch(error) { console.error(error.message,error.details??error.diagnostics??''); process.exitCode=1; }
finally { rmSync(directory,{recursive:true,force:true}); }
