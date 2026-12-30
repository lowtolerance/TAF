import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { maxTraceBytes, readTrace } from '../testing/replay.js';
import { validateStep } from '../testing/capture.js';
import { makeCaps } from '../term/caps.js';
import { checkSeed } from '../ui/transition-kind.js';
import {projectWorker} from './project-worker.js';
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

// Validate the entire script before importing the developer's entry. The
// host owns the deadline and cancellation. Only data crosses into the worker.
function projectRequest(input) {
  const flags = ['mouse','plain','reducedMotion','inspect','debug'];
  const names = ['directory','entry','exportName','signal','hosted','cols','rows','profile','seed','steps',...flags];
  if (!input || typeof input!=='object' || ![Object.prototype,null].includes(Object.getPrototypeOf(input)) ||
      Reflect.ownKeys(input).some(k=>!names.includes(k)))
    throw new ProjectError('TAF_OPTIONS','Expected project capture options. Use captureApp for clocks and services.');
  const {directory=process.cwd(),entry,exportName='default',signal,hosted=false,...options} = input;
  const {cols=80,rows=25,plain=false,profile=plain?'ansi':'web',steps=[],seed,mouse} = options;
  if ([directory,exportName,...(entry===undefined ? [] : [entry])].some(v=>typeof v!=='string' || !v || v.includes('\0')) ||
      (signal!==undefined && !(signal instanceof AbortSignal)))
    throw new ProjectError('TAF_OPTIONS','Choose a project directory, entry, export name and optional AbortSignal.');
  if (typeof hosted!=='boolean' || flags.some(k=>options[k]!==undefined && typeof options[k]!=='boolean') ||
      (plain && (profile==='web' || mouse)))
    throw new ProjectError('TAF_OPTIONS','Use boolean capture flags. Plain output requires a byte profile without mouse input.');
  if (!Array.isArray(steps) || steps.length>1024)
    throw new ProjectError('TAF_OPTIONS','Expected at most 1024 capture steps.');
  try {
    makeCaps(profile);
    if (seed!==undefined) checkSeed(seed);
    validateStep({resize:[cols,rows]},{});
    const geometry = {cols,rows,cells:profile==='web'};
    for (const step of steps) {
      validateStep(step,geometry);
      if ((step.click || step.tap || step.drag || step.wheel) && (mouse===false || plain))
        throw TypeError('Pointer input requires a mouse-enabled capture.');
      if (step.resize) [geometry.cols,geometry.rows] = step.resize;
    }
  } catch (error) { throw new ProjectError('TAF_OPTIONS',error.message); }
  signal?.throwIfAborted();
  return {app:{entry:sourceEntry(directory,entry),exportName},options:{...options,profile},signal,hosted};
}

export async function captureProject(input={}) {
  const {app,options,signal,hosted} = projectRequest(input);
  try {
    const {capture} = await runWorker({app,options},signal,hosted);
    return capture;
  } catch (error) {
    if (error instanceof ProjectError || signal?.aborted) throw error;
    throw new ProjectError('TAF_CAPTURE',error?.message ?? 'The project capture failed.');
  }
}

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
        : name==='advance' && value!=='frame' ? Number(value) : value,
    }));
  const [cols,rows] = pair(flags.size ?? '80x25','x');
  const options = {cols,rows,profile:flags.profile ?? (flags.plain?'ansi':'web'),steps,plain:flags.plain,inspect:flags.inspect,
    debug:flags.debug,reducedMotion:flags['reduced-motion'],seed:flags.seed === undefined ? undefined : Number(flags.seed)};
  const app = {entry:sourceEntry(directory,entry),exportName:flags.export ?? 'default'};
  const result = await runWorker({app,options,recording,trace});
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
}

export async function progressiveProject(entry,directory,tokens) {
  const app = {entry:sourceEntry(directory,entry),exportName:'default'};
  const options = {steps:tokens.map(({value:key})=>({key}))};
  return runWorker({app,options,progressive:true});
}

// Keep app stdout, module state and timers local to each trusted run. A
// worker is disposable and does not restrict the app's host privileges.
async function runWorker(workerData,signal,hosted=false) {
  const reply = Promise.withResolvers();
  const worker = projectWorker(new URL('./capture-worker.js',import.meta.url),workerData,hosted,
    message=>reply.reject(Error(message)));
  let timeout, cancel;
  try {
    const {resolve,reject} = reply;
    timeout = setTimeout(()=>reject(Error('Capture worker timed out. Check startup and input waits.')),15000);
    worker.once('message',resolve);
    worker.once('error',reject);
    worker.once('exit',()=>reject(Error('App exited before producing a capture.')));
    if (signal) {
      cancel = ()=>reject(signal.reason);
      signal.addEventListener('abort',cancel,{once:true});
      if (signal.aborted) cancel();
    }
    const result = await reply.promise;
    if (result.failure) {
      const {code,message,...evidence} = result.failure;
      throw Object.assign(new ProjectError(code,message),{evidence});
    }
    return result;
  } finally {
    clearTimeout(timeout);
    if (cancel) signal.removeEventListener('abort',cancel);
    await worker.terminate();
  }
}
