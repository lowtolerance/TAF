import {supportedTarget} from '../services/versions.js';
import { join, resolve } from 'node:path';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { parseManifest } from '../services/manifest.js';
import { buildProject, ProjectError } from './compiler.js';

export function validateProject({directory = process.cwd(), file = 'taf.json', target = '1.3.0'} = {}) {
  if (!supportedTarget(target)) throw new ProjectError('TAF_TARGET','Choose --target 1.3.0, 1.4.0 or 1.5.0.');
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

export function testProject({directory = process.cwd()} = {}) {
  return runTests(resolve(directory));
}

export function runTests(directory,build) {
  const suites = [];
  if (existsSync(join(directory,'src/check.mjs'))) suites.push('src/check.mjs');
  if (existsSync(join(directory,'test'))) {
    for (const file of readdirSync(join(directory,'test'),{recursive:true}).sort())
      if (/\.test\.[cm]?js$/.test(file)) suites.push(join('test',file));
  }
  if (!suites.length) throw new ProjectError('TAF_TESTS','Add src/check.mjs or a test directory before running taf test.');
  build ??= buildProject({directory});
  const argv = ['--test',...suites];
  // A calling node:test runner marks its children as tests. Inheriting that
  // marker makes a nested --test command skip every suite and return success.
  const env = {...process.env};
  delete env.NODE_TEST_CONTEXT;
  const run = spawnSync(process.execPath,argv,{cwd:directory,env,encoding:'utf8',timeout:60000,maxBuffer:1024*1024});
  if (run.error) throw new ProjectError('TAF_TESTS','Test runner failed. Check for a timeout or excessive output.');
  return {build,passed:run.status===0,output:run.stdout+run.stderr};
}
