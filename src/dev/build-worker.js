import {parentPort,workerData as directory} from 'node:worker_threads';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile,ProjectError} from './compiler.js';

const preview = {};
parentPort.on('message',()=>{
  try {
    const files = new Map();
    for (const [path,code] of compile(directory,preview))
      files.set(pathToFileURL(join(directory,path)).href,code);
    parentPort.postMessage({build:{files,rebuilt:preview.rebuilt,total:files.size}});
  } catch (error) {
    const {code,message,diagnostics} = error instanceof ProjectError ? error :
      new ProjectError('TAF_COMPILER','Preview build failed. Check the project files and compiler.');
    parentPort.postMessage({error:{code,message,diagnostics}});
  }
});
