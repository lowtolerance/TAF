import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { maxTraceBytes, readTrace } from '../testing/replay.js';
import { Worker } from 'node:worker_threads';
import {sourceEntry} from './project.js';
import {ProjectError} from './compiler.js';

export function pair(value,separator) {
  const parts = value.split(separator);
  if (parts.length!==2 || parts.some(n=>!/^\d{1,3}$/.test(n)))
    throw new ProjectError('TAF_OPTIONS',separator==='x' ? 'Use COLSxROWS, for example 80x25.' : 'Use --click or --tap COL,ROW with zero-based coordinates.');
  return parts.map(Number);
}

export function loadTrace(file) {
  const info = statSync(file,{throwIfNoEntry:false});
  if (!info?.isFile() || info.size > maxTraceBytes)
    throw new ProjectError('TAF_TRACE','Expected a trace file up to 12 MiB');
  try {
    const bytes = readFileSync(file);
    if (bytes.length > maxTraceBytes) throw RangeError();
    return readTrace(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
  } catch {
    throw new ProjectError('TAF_TRACE','Invalid recording. Use an unchanged schema 1 capture file.');
  }
}

// Keep app stdout and app-owned timers out of the CLI protocol. A worker is
// disposable, not a sandbox. The in-process testing SDK remains directly usable.
export async function capture(entry,flags,tokens,directory=process.cwd(),baseline) {
  const recording = flags.record !== undefined, replaying = flags.replay !== undefined;
  if (replaying && Object.keys(flags).some(k=>!['replay','inspect','debug','json','export'].includes(k)))
    throw new ProjectError('TAF_OPTIONS','Replay uses the recorded settings and input. Remove other capture options.');
  if (recording && !flags.record)
    throw new ProjectError('TAF_OPTIONS','Choose a new trace file.');
  if (flags.seed !== undefined && (!/^\d+$/.test(flags.seed) || Number(flags.seed)>0xffffffff))
    throw new ProjectError('TAF_OPTIONS','Expected --seed from 0 to 4294967295.');
  const trace = replaying ? baseline ?? loadTrace(flags.replay) : undefined;
  const steps = tokens.filter(t=>t.kind==='option' &&
    ['key','text','resize','click','tap','advance'].includes(t.name)).map(({name,value})=>({
      [name]:name==='resize' ? pair(value,'x') : (name==='click'||name==='tap') ? pair(value,',')
        : name==='advance' ? Number(value) : value,
    }));
  const [cols,rows] = pair(flags.size ?? '80x25','x');
  const options = {cols,rows,profile:flags.profile ?? (flags.plain?'ansi':'web'),steps,plain:flags.plain,inspect:flags.inspect,
    debug:flags.debug,reducedMotion:flags['reduced-motion'],seed:flags.seed === undefined ? undefined : Number(flags.seed)};
  const app = {entry:sourceEntry(directory,entry),exportName:flags.export ?? 'default'};
  const worker = new Worker(new URL('./capture-worker.js',import.meta.url),{
    workerData:{app,options,recording,trace},stdout:true,stderr:true,execArgv:[],
  });
  worker.stdout.resume();
  worker.stderr.resume();
  let timeout;
  try {
    const result = await new Promise((resolve,reject)=>{
      timeout = setTimeout(()=>reject(Error('Capture worker timed out. Check startup and input waits.')),15000);
      worker.once('message',resolve);
      worker.once('error',reject);
      worker.once('exit',()=>reject(Error('App exited before producing a capture.')));
    });
    if (result.failure) {
      const {code,message,...evidence} = result.failure;
      throw Object.assign(new ProjectError(code,message),{evidence});
    }
    if (recording) {
      try { writeFileSync(flags.record,JSON.stringify(result.trace),{mode:0o600,flag:'wx'}); }
      catch (error) {
        throw new ProjectError('TAF_TRACE',error.code==='EEXIST' ?
          'Recording already exists. Choose a new filename.' : 'Could not write the recording. Choose a writable directory.');
      }
    }
    const stepsRun = trace?.steps.length ?? result.trace?.steps.length;
    return {capture:result.capture,...(stepsRun !== undefined && {
      trace:{mode:recording ? 'record' : 'replay',steps:stepsRun,checkpoints:stepsRun+1},
    })};
  } finally {
    clearTimeout(timeout);
    await worker.terminate();
  }
}
