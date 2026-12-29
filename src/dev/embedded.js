import {resolve} from 'node:path';
import {projectWorker} from './project-worker.js';
import {sourceEntry} from './project.js';
import {projectPeer} from './peer.js';
import {ProjectError} from './compiler.js';
import {cleanInput} from './server.js';

// Adapt the browser preview's existing worker, input validation and drain
// protocol. The host gets a cell stream without opening an HTTP listener.
export async function openPreviewSession(options) {
  const names = ['directory','entry','exportName','cols','rows','reducedMotion','inspect','debug','clock','onFrame','signal','openAudio','display','hosted'];
  if (!options || typeof options!=='object' || ![Object.prototype,null].includes(Object.getPrototypeOf(options)) ||
      Reflect.ownKeys(options).some(k=>!names.includes(k)))
    throw new ProjectError('TAF_OPTIONS','Expected embedded preview options.');
  let display;
  if (options.display !== undefined) {
    const {encoding,color,pointer,drag,maxFPS}=options.display ?? {};
    if (!['cp437','utf8'].includes(encoding) || ![16,256,'truecolor'].includes(color) ||
        typeof pointer!=='boolean' || typeof drag!=='boolean' || (drag && !pointer) ||
        !Number.isInteger(maxFPS) || maxFPS<1 || maxFPS>60)
      throw new ProjectError('TAF_OPTIONS','Invalid embedded display limits.');
    display={encoding,color,pointer,drag,maxFPS};
  }
  const {directory=process.cwd(),entry,exportName='default',cols=80,rows=25,
    reducedMotion=false,inspect=false,debug=false,clock=false,onFrame,signal,openAudio,hosted=false} = options;
  // A character panel is fixed-size and keyboard-only. Keep the ordinary
  // browser resize validator and its minimum window size unchanged.
  const lcd=cols===16 && rows===2 && display?.encoding==='cp437' && display.color===16 && !display.pointer;
  if ((openAudio!==undefined && typeof openAudio!=='function') || typeof onFrame!=='function' || (!lcd && !cleanInput({type:'resize',cols,rows})) ||
      ![inspect,debug,clock,reducedMotion,hosted].every(v=>typeof v==='boolean') ||
      [directory,exportName,...(entry===undefined ? [] : [entry])].some(v=>typeof v!=='string' || !v || v.includes('\0')) ||
       (signal!==undefined && !(signal instanceof AbortSignal)))
    throw new ProjectError('TAF_OPTIONS','Choose a 20x8 to 240x80 preview or 16x2 character LCD and supply an onFrame callback.');
  signal?.throwIfAborted();
  const file = sourceEntry(resolve(directory),entry);
  const peer = projectPeer(file,'dev');
  if (peer) {
    const local = await import(peer);
    if (!local.openPreviewSession) throw new ProjectError('TAF_ENTRY','Install a project SDK with embedded preview support.');
    signal?.throwIfAborted();
    return local.openPreviewSession({...options,entry:file,...(hosted && {hosted})});
  }
  const bridge=openAudio && (await import('./embedded-audio.js')).audioBridge;
  signal?.throwIfAborted();
  const worker = projectWorker(new URL('./worker.js',import.meta.url),{
    app:{entry:file,exportName},embedded:true,display,liveAudio:!!bridge,cols,rows,debug,clock,inspect:inspect||debug,reduced:reducedMotion,
  },hosted,stop);
  const audio=bridge?.(worker,openAudio);

  const ready = Promise.withResolvers(), done = Promise.withResolvers();
  let closed = false, started = false, result = {}, retire, pending = 0;
  let delivering = false, ending, exited = false;
  let revision, width = cols, height = rows, dragEnabled = false, held;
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
    audio?.close();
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
    // Keep a slot for release/cancel even during a burst of moves.
    if (closed || !input || pending>=(held ? 127 : 128)) return false;
    pending++;
    worker.postMessage(input);
    return true;
  }
  function mouse(action,col,row,modifiers,deltaRows=0) {
    if (!revision || !Number.isInteger(col) || !Number.isInteger(row) || col>=width || row>=height) return;
    return cleanInput({type:'mouse',event:{kind:'pointer',action,button:action==='wheel'?null:0,
      deltaRows,revision,col,row,shift:modifiers?.shift ?? false,alt:modifiers?.alt ?? false,
      ctrl:modifiers?.ctrl ?? false}},dragEnabled);
  }
  function cancelDrag() {
    if (!held) return false;
    const {col,row} = held;
    held = undefined;
    return post({...mouse('cancel',col,row),continuation:true});
  }
  function drag(event,token) {
    // A Surface reports only moves and an end. Recreate the original press
    // once, even for a client that delivered only the two endpoints.
    const {action,startCol,startRow,previousCol,previousRow,col,row,target} = event ?? {};
    const moving = action==='move';
    const packet = mouse(moving?'move':'release',col,row,event);
    const press = held ? undefined : mouse('press',startCol,startRow,event);
    if (!dragEnabled || token!==revision || !packet || (!moving && action!=='end') ||
        event?.button!==0 || event.type!=='drag' ||
        previousCol!==(held?.col ?? startCol) || previousRow!==(held?.row ?? startRow) ||
        (held ? held.target!==target || held.startCol!==startCol || held.startRow!==startRow :
          !press || (col===startCol && row===startRow)) ||
        pending+(held ? 1 : 2)+(moving ? 1 : 0)>128) {
      cancelDrag();
      return false;
    }
    if (press && !post(press)) return false;
    if (held && !moving) packet.continuation = true;
    held = moving ? {target,startCol,startRow,col,row} : undefined;
    return post(packet);
  }
  const session = Object.freeze({
    speed(rate) {
      const ok=clock && [0,0.1,0.25,0.5,1].includes(rate) && post({type:'speed',rate});
      if (ok) audio?.pause(rate===0);
      return ok;
    },
    advance(ms) {
      const ok=clock && (ms===undefined || (Number.isInteger(ms) && ms>=1 && ms<=1000)) && post({type:'advance',ms});
      if (ok) audio?.pause(true);
      return ok;
    },
    key(input) {
      const message = cleanInput(input?.name==='paste' ? {type:'paste',text:input.text} : {type:'keys',keys:[input]});
      if (message) cancelDrag();
      return post(message);
    },
    click(col,row,token,modifiers) {
      const press = mouse('press',col,row,modifiers);
      if (!revision || token!==revision || !press) return false;
      cancelDrag();
      return pending<=126 && post(press) && post({type:'mouse',event:{...press.event,action:'release'}});
    },
    wheel(col,row,deltaRows,token,modifiers) {
      const packet = mouse('wheel',col,row,modifiers,deltaRows);
      if (!revision || token!==revision || !packet) return false;
      cancelDrag();
      return post(packet);
    },
    drag, cancelDrag,
    resize(cols,rows) {
      if (lcd || !post(cleanInput({type:'resize',cols,rows}))) return false;
      width = cols;
      height = rows;
      held = revision = undefined;
      return true;
    },
    finished:done.promise,
    async close() { stop(); await done.promise; },
  });
  worker.on('message',async message=>{
    if (closed || !message) return;
    if (audio && ['audioBank','cue'].includes(message.type)) {
      try { await audio.receive(message); } catch { stop('Preview audio failed.'); }
      return;
    }
    if (message.type==='ack') { if (pending) pending--; return; }
    if (message.type==='failure' || message.type==='exit') {
      ending = message;
      if (!delivering) stop(ending.message);
      return;
    }
    if (message.type!=='frame' || !message.frame) return;
    const {frame,semantics,inspector,debug} = message;
    revision = frame.cols===width && frame.rows===height ? frame.pointerRevision : undefined;
    dragEnabled = !!revision && frame.pointerDrag===true;
    // The child's router preserves capture across unrelated repaints and
    // checks the target again on the latest revision. Never press it twice.
    if (!dragEnabled) held = undefined;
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
