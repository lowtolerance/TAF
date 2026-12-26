import {resolve} from 'node:path';
import {Worker} from 'node:worker_threads';
import {sourceEntry} from './project.js';
import {projectPeer} from './peer.js';
import {ProjectError} from './compiler.js';
import {cleanInput} from './server.js';

// Adapt the browser preview's existing worker, input validation and drain
// protocol. The host gets a cell stream without opening an HTTP listener.
export async function openPreviewSession(options) {
  const names = ['directory','entry','exportName','cols','rows','reducedMotion','inspect','debug','onFrame','signal'];
  if (!options || typeof options!=='object' || ![Object.prototype,null].includes(Object.getPrototypeOf(options)) ||
      Reflect.ownKeys(options).some(k=>!names.includes(k)))
    throw new ProjectError('TAF_OPTIONS','Expected embedded preview options.');
  const {directory=process.cwd(),entry,exportName='default',cols=80,rows=25,
    reducedMotion=false,inspect=false,debug=false,onFrame,signal} = options;
  if (typeof onFrame!=='function' || !cleanInput({type:'resize',cols,rows}) ||
      ![inspect,debug,reducedMotion].every(v=>typeof v==='boolean') ||
      [directory,exportName,...(entry===undefined ? [] : [entry])].some(v=>typeof v!=='string' || !v || v.includes('\0')) ||
       (signal!==undefined && !(signal instanceof AbortSignal)))
    throw new ProjectError('TAF_OPTIONS','Choose a preview of 20x8 to 240x80 and supply an onFrame callback.');
  signal?.throwIfAborted();
  const file = sourceEntry(resolve(directory),entry);
  const peer = projectPeer(file,'dev');
  if (peer) {
    const local = await import(peer);
    if (!local.openPreviewSession) throw new ProjectError('TAF_ENTRY','Install a project SDK with embedded preview support.');
    return local.openPreviewSession({...options,entry:file});
  }
  const worker = new Worker(new URL('./worker.js',import.meta.url),{
    workerData:{app:{entry:file,exportName},embedded:true,cols,rows,debug,inspect:inspect||debug,reduced:reducedMotion},
    execArgv:[],stdout:true,stderr:true,
  });
  worker.stdout.resume();
  worker.stderr.resume();

  const ready = Promise.withResolvers(), done = Promise.withResolvers();
  let closed = false, started = false, result = {}, retire, pending = 0;
  let delivering = false, ending, exited = false;
  let revision, width = cols, height = rows;
  const timeout = setTimeout(()=>stop('Timed out waiting for the first preview frame.'),15000);
  const abort = ()=>stop('Preview cancelled.');
  signal?.addEventListener('abort',abort,{once:true});
  function finish() {
    clearTimeout(retire);
    done.resolve(result);
    if (!started) ready.reject(new ProjectError('TAF_CAPTURE',result.error ?? 'Application exited before its first frame.'));
  }
  function stop(error) {
    if (closed) return;
    closed = true;
    if (error) result = {error:String(error).slice(0,1000)};
    clearTimeout(timeout);
    signal?.removeEventListener('abort',abort);
    if (exited) return finish();
    // Let effect disposers run, then reclaim an uncooperative development worker.
    worker.postMessage({type:'close'});
    retire = setTimeout(()=>void worker.terminate(),250);
    retire.unref();
  }
  function post(input) {
    if (closed || !input || pending>=128) return false;
    pending++;
    worker.postMessage(input);
    return true;
  }
  const session = Object.freeze({
    key(input) {
      return post(cleanInput(input?.name==='paste' ? {type:'paste',text:input.text} : {type:'keys',keys:[input]}));
    },
    click(col,row,token) {
      if (!revision || token!==revision || col>=width || row>=height || pending>126) return false;
      const event = {kind:'pointer',action:'press',button:0,deltaRows:0,revision,col,row,shift:false,alt:false,ctrl:false};
      return post(cleanInput({type:'mouse',event})) && post({type:'mouse',event:{...event,action:'release'}});
    },
    resize(cols,rows) {
      if (!post(cleanInput({type:'resize',cols,rows}))) return false;
      width = cols;
      height = rows;
      revision = undefined;
      return true;
    },
    finished:done.promise,
    async close() { stop(); await done.promise; },
  });
  worker.on('message',async message=>{
    if (closed || !message) return;
    if (message.type==='ack') { if (pending) pending--; return; }
    if (message.type==='failure' || message.type==='exit') {
      ending = message;
      if (!delivering) stop(ending.message);
      return;
    }
    if (message.type!=='frame' || !message.frame) return;
    const {frame,semantics,inspector,debug} = message;
    revision = frame.cols===width && frame.rows===height ? frame.pointerRevision : undefined;
    delivering = true;
    try {
      await onFrame({profile:'web',frame,semantics,inspector,debug});
    } catch (error) {
      return stop(error?.message || 'Preview frame callback failed.');
    }
    delivering = false;
    if (closed) return;
    if (!started) {
      clearTimeout(timeout);
      started = true;
      ready.resolve(session);
    }
    if (ending) return stop(ending.message);
    worker.postMessage({type:'drain'});
  });
  worker.once('error',error=>stop(error.message));
  worker.once('exit',code=>{
    exited = true;
    if (closed) finish();
    else if (!ending) stop('Preview worker exited ('+code+').');
    // A one-frame app can exit while the host still presents that frame.
  });
  return ready.promise;
}
