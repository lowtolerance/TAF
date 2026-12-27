// Privileged host adapter for reviewed projects only. Keep owner and directory
// selection outside Studio. One outstanding request per owner and workspace
// keeps a fast caller from filling the FIFO or racing two dist/ writers.
import {trackCompiler} from './scheduling.js';
import {createAdmission} from './admission.js';
import {addAbortListener} from 'node:events';
import {execFile, fork} from 'node:child_process';
import {lstatSync, realpathSync} from 'node:fs';
import {isAbsolute, join} from 'node:path';
import {ProjectError} from '@lowtolerance/taf/dev';

const windows = process.platform==='win32';
const environment = windows ? {SystemRoot:process.env.SystemRoot} : {};
// Nested node --test processes inherit only the host-selected heap policy.
// Keep taskkill's own environment independent of Node configuration.
const jobEnv = {...environment,NODE_OPTIONS:'--max-old-space-size=256 --max-semi-space-size=8'};
const worker = new URL('./job-worker.js',import.meta.url);
const invalid = ()=>new ProjectError('TAF_JOB_OPTIONS','Expected a host-selected Studio job.');
const unavailable = ()=>new ProjectError('TAF_JOB_FAILED','Studio job failed before returning a report.');
const between = (n,min,max)=>Number.isInteger(n) && n>=min && n<=max;

function workspace(path) {
  try {
    const info = lstatSync(path,{bigint:true});
    if (info.isDirectory()) return {directory:realpathSync(path),dev:info.dev,ino:info.ino};
  } catch {}
  throw invalid();
}

// The long-lived runtime/process supervisor handles one direct child. Here
// the SDK can itself block in spawnSync(node --test). Use a fresh POSIX
// group or Windows process tree and stop it before releasing the queue slot.
// This covers ordinary cooperating tools, not hostile or detached descendants.
async function stopTree(child) {
  if (!child.pid || child.exitCode!==null || child.signalCode!==null) return;
  if (windows) {
    const tool = join(environment.SystemRoot,'System32','taskkill.exe');
    await new Promise(resolve=>execFile(tool,['/PID',String(child.pid),'/T','/F'],
      {env:environment,windowsHide:true,timeout:5000,maxBuffer:16384},()=>resolve()));
  } else {
    try { process.kill(-child.pid,'SIGKILL'); } catch {}
  }
  if (child.exitCode===null && child.signalCode===null) child.kill('SIGKILL');
}

async function execute(job,signal) {
  const {directory,dev,ino} = workspace(job.directory);
  if (directory!==job.directory || dev!==job.dev || ino!==job.ino)
    throw new ProjectError('TAF_JOB_STALE','Workspace changed while waiting. Reopen the project.');
  job.beforeStart?.();
  signal.throwIfAborted();
  const child = fork(worker,[],{
    cwd:directory,env:jobEnv,execArgv:[],
    windowsHide:true,detached:!windows,stdio:['ignore','ignore','ignore','ipc'],
  });
  trackCompiler(child);
  let failure, stopping, reply;
  const stop = reason=>{
    if (stopping) return;
    failure = reason;
    stopping = stopTree(child);
  };
  const done = new Promise(resolve=>child.once('close',resolve));
  child.once('error',()=>stop(unavailable()));
  child.once('message',message=>{ reply = message; });
  const listener = addAbortListener(signal,()=>stop(signal.reason));
  try { child.send(job.request,error=>{ if (error) stop(unavailable()); }); }
  catch { stop(unavailable()); }
  const code = await done;
  listener[Symbol.dispose]();
  await stopping;
  if (stopping) throw failure;
  if (code!==0 || !reply) throw unavailable();
  if (reply.error) {
    const {code,message,diagnostics,evidence} = reply.error;
    const error = new ProjectError(code,message,diagnostics);
    if (evidence) error.evidence = evidence;
    throw error;
  }
  if (!reply.report) throw unavailable();
  return reply.report;
}

export function createStudioJobs({concurrency=2,maxQueued=8,timeoutMs=60000,refreshMs=1000,queueTimeoutMs}={}) {
  if (!between(concurrency,1,8) || !between(maxQueued,0,64) || !between(timeoutMs,1,120000)) throw invalid();
  if (!between(refreshMs,1,60000)) throw invalid();
  const pool=createAdmission({concurrency,maxQueued,timeoutMs,refreshMs,queueTimeoutMs});
  async function run(owner,operation,{directory,assets=[],cols=80,rows=25,signal,beforeStart,checkGrant}={}) {
    if (pool.stats().closed) throw new ProjectError('TAF_JOB_CLOSED','Studio job queue is closed.');
    if (!owner || !['string','symbol','object'].includes(typeof owner) ||
        !['build','test','qualify'].includes(operation) ||
        typeof directory!=='string' || !isAbsolute(directory) ||
        !between(cols,1,300) || !between(rows,1,120) ||
        !Array.isArray(assets) || assets.length>256 ||
        (checkGrant!==undefined && typeof checkGrant!=='function') ||
        (beforeStart!==undefined && typeof beforeStart!=='function') ||
        (signal!==undefined && !(signal instanceof AbortSignal))) throw invalid();
    signal?.throwIfAborted();
    const selection = [...assets];
    if (selection.some(name=>typeof name!=='string' || name.length>240 || !name.startsWith('assets/') ||
        name.split('/').some(part=>!part || part.startsWith('.') || /[\\:\0]/.test(part)))) throw invalid();
    const root = workspace(directory);
    const request = {operation,assets:selection,size:cols+'x'+rows};
    return pool.run(owner,operation,signal,checkGrant,
      cancel=>execute({...root,request,beforeStart},cancel),root.dev+':'+root.ino);
  }
  return Object.freeze({...pool,run});
}
