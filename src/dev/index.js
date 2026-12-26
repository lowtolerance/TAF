// Trusted, local developer tools only. Never imported by the runtime.
import { basename, join, relative, resolve } from 'node:path';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { parseManifest } from '../services/manifest.js';
import { compile, buildProject, ProjectError } from './compiler.js';
import { bundleProject } from './bundle.js';
import { projectPeer } from './peer.js';
import { sourceEntry } from './project.js';
import { startServer } from './server.js';

export { buildProject, ProjectError };
export { debugSession, formatDebug } from './debug.js';
export { apiIndex } from './api.js';
export { scaffold } from './project.js';

export function validateProject({directory = process.cwd(), file = 'taf.json', target = '1.3.0'} = {}) {
  if (!['1.3.0','1.4.0'].includes(target)) throw new ProjectError('TAF_TARGET','Choose --target 1.3.0 or 1.4.0.');
  const path = resolve(directory,file);
  const info = statSync(path,{throwIfNoEntry:false});
  if (!info) throw new ProjectError('TAF_MANIFEST','Missing manifest. Run taf check from the project folder or supply a file path');
  if (!info.isFile() || info.size>8192) throw new ProjectError('TAF_MANIFEST','Expected a manifest file of up to 8 KiB');
  const bytes = readFileSync(path);
  try {
    return parseManifest(new TextDecoder('utf-8',{fatal:true}).decode(bytes),{target});
  } catch (error) {
    // Avoid echoing arbitrary descriptor bytes, including JSON parser excerpts.
    const why = error instanceof SyntaxError ? 'Malformed manifest JSON'
      : error.code==='ERR_ENCODING_INVALID_ENCODED_DATA' ? 'Save the manifest as UTF-8'
      : 'TAF '+target+' manifest check failed. '+error.message;
    throw new ProjectError('TAF_MANIFEST',why);
  }
}

export async function previewProject({directory = process.cwd(), entry, exportName = 'default',
  size, port = 0, watch = true, hot = false, debug = false, inspect = false, reader = false, locale} = {}) {
  const project = resolve(directory);
  const file = sourceEntry(project,entry);
  const peer = projectPeer(file,'dev');
  if (peer) {
    const local = await import(peer);
    return local.previewProject({directory:project,entry:file,exportName,size,port,watch,hot,debug,inspect,reader,locale});
  }
  const app = {entry:file,exportName,name:basename(project),path:relative(project,file),icon:'code'};
  return startServer({apps:[app],project,host:'127.0.0.1',size,port,watch,hot,debug,inspect,reader,locale});
}

export function packageProject({directory = process.cwd(), target = '1.3.0', assets = []} = {}) {
  directory = resolve(directory);
  validateProject({directory,target});
  // Include exactly the current successful emit. Never crawl or trust dist/.
  return bundleProject({directory,target,files:compile(directory),assets});
}

export function testProject({directory = process.cwd()} = {}) {
  directory = resolve(directory);
  const suites = [];
  if (existsSync(join(directory,'src/check.mjs'))) suites.push('src/check.mjs');
  if (existsSync(join(directory,'test'))) {
    for (const file of readdirSync(join(directory,'test'),{recursive:true}).sort())
      if (/\.test\.[cm]?js$/.test(file)) suites.push(join('test',file));
  }
  if (!suites.length) throw new ProjectError('TAF_TESTS','Add src/check.mjs or a test directory before running taf test.');
  const build = buildProject({directory});
  const argv = ['--test',...suites];
  const run = spawnSync(process.execPath,argv,{cwd:directory,encoding:'utf8',timeout:60000,maxBuffer:1024*1024});
  if (run.error) throw new ProjectError('TAF_TESTS','Test runner failed. Check for a timeout or excessive output.');
  return {build,passed:run.status===0,output:run.stdout+run.stderr};
}
