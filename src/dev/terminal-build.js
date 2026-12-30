// Build a small local Node entry. Keep the application and runtime in a
// single ESM file, with Node builtins supplied by the target machine.
import {existsSync,readFileSync} from 'node:fs';
import {createRequire,isBuiltin} from 'node:module';
import {join,resolve} from 'node:path';
import {ProjectError,writeBuild} from './compiler.js';
import {beginBuild} from './build-service.js';
import {terminalHost} from './project.js';

function bundler(directory) {
  let path;
  for (const from of [join(directory,'package.json'),import.meta.url]) {
    try { path = createRequire(from).resolve('esbuild'); break; }
    catch (error) { if (error.code!=='MODULE_NOT_FOUND') throw error; }
  }
  if (!path) throw new ProjectError('TAF_BUNDLER','Install esbuild in your project or SDK.');
  return createRequire(import.meta.url)(path);
}

export async function buildTerminal({directory=process.cwd()}={},inspectMetafile) {
  directory = resolve(directory);
  const entry = 'src/start.js';
  const src = join(directory,'src');
  const explicit = existsSync(join(directory,entry));
  if (!explicit && !existsSync(join(src,'app.js')))
    throw new ProjectError('TAF_ENTRY','Supply a terminal host in src/start.js or a default application in src/app.js.');
  const esbuild = bundler(directory);
  const license = readFileSync(new URL('../../LICENSE',import.meta.url),'utf8').replace(/\r\n/g,'\n').trim();
  const finish = beginBuild(esbuild);
  let result;
  try {
    result = await esbuild.build({
      absWorkingDir:directory,platform:'node',format:'esm',target:'node22.5',
      ...(explicit ? {entryPoints:[entry]} : {stdin:{contents:terminalHost,resolveDir:src}}),
      bundle:true,write:false,metafile:true,minify:true,legalComments:'inline',charset:'utf8',
      banner:{js:'/*!\n'+license+'\n*/'},logLevel:'silent',
    });
  } catch (error) {
    const reason = error.errors?.[0]?.text ?? error.message;
    throw new ProjectError('TAF_BUILD','Terminal build failed. '+reason);
  } finally { await finish(); }
  if (result.outputFiles.length!==1 ||
      Object.values(result.metafile.outputs).some(output=>output.imports.some(i=>i.external && !isBuiltin(i.path))))
    throw new ProjectError('TAF_BUILD','The terminal entry needs files outside its Node bundle.');
  inspectMetafile?.(result.metafile);
  const file = 'dist/terminal.mjs', bytes = result.outputFiles[0].contents;
  writeBuild(directory,new Map([[file,bytes]]));
  return {file,bytes:bytes.length};
}
