// Privileged host adapter for reviewed projects only. Keep owner and directory
// selection outside Studio. One outstanding request per owner and workspace
// keeps a fast caller from filling the FIFO or racing two dist/ writers.
import {execFile, fork} from 'node:child_process';
import {lstatSync, realpathSync} from 'node:fs';
import {isAbsolute, join} from 'node:path';
import {ProjectError} from '@lowtolerance/taf/dev';

const windows = process.platform==='win32';
const environment = windows ? {SystemRoot:process.env.SystemRoot} : {};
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

async function execute(job,timeoutMs) {
  const {directory,dev,ino} = workspace(job.directory);
  if (directory!==job.directory || dev!==job.dev || ino!==job.ino)
    throw new ProjectError('TAF_JOB_STALE','Workspace changed while waiting. Reopen the project.');
  job.beforeStart?.();
  job.signal?.throwIfAborted();
  const child = fork(worker,[],{
    cwd:directory,env:environment,execArgv:['--max-old-space-size=256'],
    windowsHide:true,detached:!windows,stdio:['ignore','ignore','ignore','ipc'],
  });
  let failure, stopping, reply;
  job.stop = reason=>{
    if (stopping) return;
    failure = reason;
    stopping = stopTree(child);
  };
  const done = new Promise(resolve=>child.once('close',resolve));
  child.once('error',()=>job.stop(unavailable()));
  child.once('message',message=>{ reply = message; });
  const timer = setTimeout(()=>job.stop(new ProjectError('TAF_JOB_TIMEOUT','Studio job timed out.')),timeoutMs);
  try { child.send(job.request,error=>{ if (error) job.stop(unavailable()); }); }
  catch { job.stop(unavailable()); }
  const code = await done;
  clearTimeout(timer);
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

export function createStudioJobs({concurrency=2,maxQueued=8,timeoutMs=60000}={}) {
  if (!between(concurrency,1,8) || !between(maxQueued,0,64) || !between(timeoutMs,1,120000)) throw invalid();
  const jobs = new Map(), waiting = [];
  let running = 0, closed = false;
  function finish(job) {
    if (jobs.get(job.owner)!==job) return;
    jobs.delete(job.owner);
    job.signal?.removeEventListener('abort',job.abort);
    if (job.started) running--;
    pump();
  }
  function pump() {
    while (!closed && running<concurrency && waiting.length) {
      const job = waiting.shift();
      running++;
      job.started = true;
      execute(job,timeoutMs).then(job.resolve,job.reject);
    }
  }
  async function run(owner,operation,{directory,assets=[],cols=80,rows=25,signal,beforeStart}={}) {
    if (closed) throw new ProjectError('TAF_JOB_CLOSED','Studio job queue is closed.');
    if (!owner || !['string','symbol','object'].includes(typeof owner) ||
        !['build','test','qualify'].includes(operation) ||
        typeof directory!=='string' || !isAbsolute(directory) ||
        !between(cols,1,300) || !between(rows,1,120) ||
        !Array.isArray(assets) || assets.length>256 ||
        (beforeStart!==undefined && typeof beforeStart!=='function') ||
        (signal!==undefined && !(signal instanceof AbortSignal))) throw invalid();
    signal?.throwIfAborted();
    const selection = [...assets];
    if (selection.some(name=>typeof name!=='string' || name.length>240 || !name.startsWith('assets/') ||
        name.split('/').some(part=>!part || part.startsWith('.') || /[\\:\0]/.test(part)))) throw invalid();
    const root = workspace(directory);
    if (jobs.has(owner) || [...jobs.values()].some(j=>j.dev===root.dev && j.ino===root.ino))
      throw new ProjectError('TAF_JOB_BUSY','A job is already pending for this caller or project.');
    if (running>=concurrency && waiting.length>=maxQueued)
      throw new ProjectError('TAF_JOB_FULL','Studio queue full. Try again later.');
    const request = {operation,assets:selection,size:cols+'x'+rows};
    const job = {...Promise.withResolvers(),...root,owner,request,signal,beforeStart};
    job.abort = ()=>job.stop(signal.reason);
    job.stop = reason=>{
      // Remove queued work synchronously. A concurrent completion can pump
      // the next job before this rejection's finally handler runs.
      const i = waiting.indexOf(job);
      if (i!==-1) {
        waiting.splice(i,1);
        finish(job);
      }
      job.reject(reason);
    };
    signal?.addEventListener('abort',job.abort,{once:true});
    jobs.set(owner,job);
    waiting.push(job);
    pump();
    try { return await job.promise; }
    finally { finish(job); }
  }
  return Object.freeze({
    run,
    stats:()=>({running,queued:waiting.length,closed}),
    async close() {
      closed = true;
      const pending = [...jobs.values()];
      for (const job of pending) job.stop(new ProjectError('TAF_JOB_CLOSED','Studio job queue is closed.'));
      await Promise.allSettled(pending.map(job=>job.promise));
    },
  });
}
