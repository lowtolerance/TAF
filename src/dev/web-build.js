// Bundle a compiled app, TAF and a page host into one HTML file. The bundler
// belongs to the project, like its TypeScript. TAF itself keeps no dependency.
import {existsSync,readFileSync} from 'node:fs';
import {createRequire,isBuiltin} from 'node:module';
import {join,relative,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {compile,ProjectError,writeBuild} from './compiler.js';
import {validateProject} from './checks.js';
import {pageTheme,pageStyles} from './web-theme.js';
import {touchPadStyle} from './web/touch-pad-style.js';

export const page = 'dist/web/index.html';
const here = name => fileURLToPath(new URL(name,import.meta.url));
const shims = Object.fromEntries(['buffer','events','string_decoder','crypto'].map(name=>[name,here('../web/shims/'+name+'.js')]));
const portable = name => name.split(sep).join('/');
const inside = (directory,file) => { const path = portable(relative(directory,file)); return path.startsWith('../') || path.includes('node_modules/') ? '<package>' : path; };

function bundler(directory) {
  let esbuild;
  try { esbuild = createRequire(join(directory,'package.json'))('esbuild'); }
  catch { throw new ProjectError('TAF_BUNDLER','Install the page bundler with npm install -D esbuild.'); }
  return esbuild;
}

function nodeModules(directory,stubbed) {
  return {name:'taf-node',setup(build) {
    build.onResolve({filter:/.*/},({path,importer,kind})=>{
      if (!isBuiltin(path)) return;
      const name = path.replace(/^node:/,'');
      if (shims[name]) return {path:shims[name]};
      // A dynamic import inside a package may never run in a page. Your own
      // static import certainly would, so stop the build at its line.
      if (kind!=='dynamic-import' && !inside(directory,importer).startsWith('<'))
        return {errors:[{text:'node:'+name+' is not available in a page. Import data as a module, or take it as a service.'}]};
      stubbed.add('node:'+name);
      return {path:name,namespace:'taf-missing'};
    });
    build.onLoad({filter:/.*/,namespace:'taf-missing'},({path})=>({loader:'js',
      contents:'const missing=()=>{throw Error('+JSON.stringify('node:'+path+' is not available in a page')+')};'+
        'module.exports=new Proxy({},{get:(_,key)=>key==="__esModule"||typeof key==="symbol"?undefined:missing});'}));
  }};
}

// esbuild keeps a helper process alive between builds. Some Node versions on
// Windows wait for it at exit, so close it once the last page is finished.
let building = 0;
async function finished(esbuild) { if (--building===0) await esbuild.stop(); }

export async function buildPage({directory = process.cwd(),minCols} = {}) {
  if (minCols !== undefined && !(Number.isInteger(minCols) && minCols >= 20 && minCols <= 240))
    throw new ProjectError('TAF_OPTIONS','Minimum columns must be a whole number from 20 to 240.');
  directory = resolve(directory);
  const manifest = existsSync(join(directory,'taf.json')) ? validateProject({directory,target:'1.4.0'}) : undefined;
  const esbuild = bundler(directory);
  const theme = pageTheme(directory,manifest?.label ?? 'TAF app');
  const build = writeBuild(directory,compile(directory,undefined,{web:true}));
  // Sound is included only when the project has installed the engine.
  let sound = true;
  try { createRequire(join(directory,'package.json')).resolve('@lowtolerance/taf-audio/web/page'); }
  catch { sound = false; }
  const contents = [
    "import * as app from './dist/app.js';",
    "import {start} from '@lowtolerance/taf/web';",
    ...(sound ? ["import {createPageAudio} from '@lowtolerance/taf-audio/web/page';","import {defineBank,isBank} from '@lowtolerance/taf-audio/bank';",
      'const {sounds} = app;',
      // Some document viewers expose Blob but prohibit object URLs. The
      // audio player can mix on the page without a worklet in that case.
      'let worklet; try { worklet = URL.createObjectURL(new Blob([__TAF_WORKLET__],{type:"text/javascript"})); } catch {}',
      'const createAudio = () => createPageAudio({worklet,playbackSession:app.playbackSession===true,bank:sounds && (isBank(sounds) ? sounds : defineBank(sounds))});'] : []),
    'start(app.default,{root:document.body,gamepad:app.gamepad,touchKeys:app.touchKeys,touchPad:app.touchPad,multiTouch:app.multiTouch===true,midi:app.midi===true,share:app.share===true,id:'+JSON.stringify(manifest?.id ?? 'app')+(minCols ? ',minCols:'+minCols : '')+(sound ? ',createAudio' : '')+'});',
  ].join('\n');
  const stubbed = new Set();
  const shared = {absWorkingDir:directory,bundle:true,write:false,format:'iife',platform:'browser',target:'es2022',charset:'utf8',
    minifyWhitespace:true,minifySyntax:true,legalComments:'inline',logLevel:'silent'};
  let result,styles;
  building++;
  try {
    styles = await pageStyles(esbuild,directory,theme.css);
    // The mixer runs on the audio thread. Its script travels inside the page
    // as text. A page policy that forbids blob scripts mixes in the page instead.
    const worklet = sound && (await esbuild.build({...shared,entryPoints:['@lowtolerance/taf-audio/web/worklet']})).outputFiles[0].text;
    result = await esbuild.build({
      ...shared,...(worklet && {define:{__TAF_WORKLET__:JSON.stringify(worklet)}}),
      stdin:{contents,resolveDir:directory,sourcefile:'taf-page.js'},
      inject:[here('../web/shims/globals.js')],plugins:[nodeModules(directory,stubbed)],
    });
  } catch (error) {
    if (!Array.isArray(error.errors)) throw error;
    throw new ProjectError('TAF_WEB','This app cannot run in a page yet.',error.errors.slice(0,100).map(({text,location})=>({
      code:'WEB',message:text,...(location && {file:inside(directory,resolve(directory,location.file)),line:location.line,column:location.column+1}),
    })));
  } finally { await finished(esbuild); }
  const code = result.outputFiles[0].text.replace(/<\/(script)/gi,'<\\/$1').replaceAll('<!--','\\x3c!--');
  // Substitute once. Literal tokens and dollar signs in any user input
  // must never be treated as another placeholder or replacement pattern.
  const slots={'<!--TITLE-->':theme.title,'<!--META-->':theme.meta,'<!--CONTROLS-->':theme.footer,
    '/*STYLES*/':touchPadStyle+'\n'+styles,'/*BUNDLE*/':code};
  const html = readFileSync(here('./web/page.html'),'utf8')
    .replace(/<!--(?:TITLE|META|CONTROLS)-->|\/\*(?:STYLES|BUNDLE)\*\//g,key=>slots[key]);
  writeBuild(directory,new Map([[page,html]]));
  return {build,web:{file:page,bytes:Buffer.byteLength(html),audio:sound,unavailable:[...stubbed].sort()}};
}
