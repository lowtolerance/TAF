// Trusted, local developer tools only. Never imported by the runtime.
import { basename, relative, resolve } from 'node:path';
import { validateProject, testProject } from './checks.js';
import { compile, buildProject, ProjectError } from './compiler.js';
import { bundleProject } from './bundle.js';
import { projectPeer } from './peer.js';
import { sourceEntry } from './project.js';
import { startServer } from './server.js';

export { buildProject, ProjectError };
export { debugSession, formatDebug } from './debug.js';
export { apiIndex, apiSpec } from './api.js';
export { buildRuntimePackage, verifyRuntimePackage } from './runtime-package.js';
export { scaffold } from './project.js';
export { captureProject } from './capture.js';
export { openProjectSources } from './sources.js';

export { validateProject, testProject };
export { qualifyProject } from './qualify.js';
export { buildTerminal } from './terminal-build.js';
export { buildPage } from './web-build.js';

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

export * from './embedded.js';
