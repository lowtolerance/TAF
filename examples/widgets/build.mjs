// Build the one-file browser gallery and a small source kit. The optional
// modules live outside TAF's runtime imports and need no registry release.
import {build, transform} from 'esbuild';
import ts from 'typescript';
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {basename, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {compileApps} from '../../embedded/portable.mjs';
import {widgets} from './catalog.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const read = path => readFileSync(new URL(path, import.meta.url),'utf8').replaceAll('\r\n','\n');
const save = (path,data) => {
  const url = new URL('out/' + path,import.meta.url);
  mkdirSync(new URL('.',url),{recursive:true});
  writeFileSync(url,data);
};
const ref = process.argv[2] ?? 'experimental/jsx-widgets';
if (ref !== 'experimental/jsx-widgets' && !/^[a-f0-9]{40}$/.test(ref)) throw Error('Expected a Git commit SHA');
const docs = 'https://github.com/lowtolerance/TAF/blob/' + ref + '/examples/widgets';
const jsx = {jsx:'automatic',jsxImportSource:'@lowtolerance/taf'};
const demos = {};
for (const w of widgets) {
  save('kit/' + w.path,w.source);
  if (w.symbol) {
    const output = await transform(w.component,{loader:'jsx',...jsx,format:'esm',target:'es2022'});
    w.js = output.code;
    save('kit/widgets/' + w.id + '.js',w.js);
    save('kit/' + w.id + '.jsx',w.usage);
  } else {
    const {apps} = compileApps([{name:w.id+'.jsx',source:w.source}]);
    demos[w.id] = apps[0].desktop;
  }
}
// Emit declarations from the same typed JSX fragments as the JS modules.
// Keep the demo (and its default export) out of the reusable surface.
const options = {
  allowJs:true, checkJs:true, strict:true, declaration:true, emitDeclarationOnly:true,
  target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.NodeNext, types:[],
  jsx:ts.JsxEmit.ReactJSX, jsxImportSource:'@lowtolerance/taf', newLine:ts.NewLineKind.LineFeed,
};
const fragments = new Map(widgets.filter(w=>w.symbol).map(w=>[w.id+'.jsx',w.component]));
const host = ts.createCompilerHost(options);
const original = host.readFile;
host.readFile = name => fragments.get(basename(name)) ?? original(name);
const program = ts.createProgram([...fragments.keys()].map(file=>join(here,'desktop',file)),options,host);
const diagnostics = ts.getPreEmitDiagnostics(program);
if (diagnostics.length) throw Error(ts.formatDiagnostics(diagnostics,host));
program.emit(undefined, (file,text) => save('kit/widgets/'+basename(file),text));

save('kit/LICENSE',read('../../LICENSE'));
save('kit/README.md',read('KIT.md'));
save('kit/package.json',JSON.stringify({name:'taf-widget-kit',version:'0.1.0-experimental.1',private:true,license:'MIT',type:'module',
  files:['widgets'],
  exports:{'./*':'./widgets/*.js'},peerDependencies:{'@lowtolerance/taf':'>=1.6.0-dev.1 || >=1.7.0-0'}},null,2)+'\n');

// Only the view runtime is needed. Server and terminal transports are not
// included, and no snippet pasted by a visitor is ever evaluated.
const data = widgets.map((w,i) => 'import run'+i+' from "./'+w.path+'";').join('\n') +
  '\nexport const demos={' + widgets.map((w,i) => JSON.stringify(w.id)+':run'+i).join(',') + '};' +
  '\nexport const docs=' + JSON.stringify(docs) + ';export const widgets=' + JSON.stringify(widgets) + ';';
const result = await build({
  absWorkingDir:here,entryPoints:['gallery/app.mjs'],bundle:true,minify:true,write:false,
  platform:'browser',target:'es2022',format:'iife',...jsx,external:['node:*'],
  banner:{js:'(()=>{const setImmediate=fn=>setTimeout(fn,0);'},footer:{js:'})();'},
  plugins:[{name:'examples',setup(ctx){
    ctx.onResolve({filter:/^(examples-data|@lowtolerance\/taf)$/}, ({path}) => ({path,namespace:'catalog'}));
    ctx.onLoad({filter:/.*/,namespace:'catalog'}, ({path}) => ({resolveDir:here,
      contents:path === 'examples-data' ? data :
        "export {createElement} from '../../src/ui/node.js'; export {runView} from '../../src/ui/view.js';"}));
    ctx.onLoad({filter:/[\\/]portable[\\/][^/\\]+\.jsx$/}, ({path}) => ({
      contents:demos[path.split(/[\\/]/).at(-1).slice(0,-4)],resolveDir:here,
    }));
  }}],
});
const js = result.outputFiles[0].text;
if (/require\(["']node:|import\(["']node:/.test(js)) throw Error('A Node dependency reached the browser');
const links = widgets.map(w => '<a href="'+docs+'/'+w.path+'">'+w.name+'</a>').join('\n');
const html = read('gallery/page.html').replace('/* CSS */',()=>read('gallery/style.css'))
  .replace('<!-- LINKS -->',()=>links).replace('/* APP */',()=>js.replaceAll(/<\/script/gi,'<\\/script'));
save('TAF-Widgets.html',html.replace('<head>', () => '<head>\n<!--\n'+read('../../LICENSE')+'-->'));
console.log('Built', widgets.length, 'widgets and the offline gallery in examples/widgets/out');
