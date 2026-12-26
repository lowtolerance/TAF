// Dev-only orchestration. A build is shared, but a checkpoint is never
// shared. Only a worker that reached its first input wait may replace a tab.
import {isDeepStrictEqual} from 'node:util';
import {createLiveResource} from '../runtime/live.js';
import {createPreviewBuilder} from './build-preview.js';

const clean = text=>String(text).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g,'').slice(0,512);

export function hotProject(project) {
  const builder = createPreviewBuilder(project);
  const live = createLiveResource(undefined);
  const tabs = new Set();
  let revision = 0, timer, queued = false, busy = false, closed = false;
  let pending, issue;

  // Keep the last successful module graph for newly opened tabs, too.
  function accept(build) {
    if (closed || pending !== build) return;
    live.commit();
    pending = undefined;
    issue = undefined;
  }
  function notice() {
    return issue ?? {state:'building',revision};
  }
  async function run() {
    if (busy || closed) return;
    busy = true;
    queued = false;
    const target = revision;
    try {
      const {files,rebuilt,total} = await builder.build();
      if (closed || revision !== target) return;
      pending = {revision,files,rebuilt,total};
      live.stage(pending);
      for (const tab of tabs) tab.stage(pending);
    } catch (error) {
      if (closed || revision !== target) return;
      issue = {state:'failed',revision,message:clean(error.message),
        diagnostics:(error.diagnostics ?? []).slice(0,10).map(({code,message,file,line,column})=>
          ({code,message:clean(message),file:file && clean(file),line,column}))};
      for (const tab of tabs) tab.change(issue,live.current);
    } finally {
      busy = false;
      if (queued) void run();
    }
  }
  function change() {
    if (closed) return;
    revision++;
    pending = issue = undefined;
    live.discard();
    queued = false;
    clearTimeout(timer);
    for (const tab of tabs) tab.change(notice());
    timer = setTimeout(()=>{ queued = true; void run(); },125);
  }
  change();
  return {
    change,
    attach(host) {
      const tab = hotTab(host,accept,()=>live.current);
      tabs.add(tab);
      if (pending && !issue) tab.stage(pending);
      else if (live.current) tab.stage(live.current,issue ?? (live.current.revision!==revision ? notice() : undefined));
      else tab.change(notice());
      return {
        input:tab.input, checkpoint:tab.checkpoint, exited:tab.exited,
        close() { tabs.delete(tab); tab.cancel(); },
      };
    },
    async close() {
      closed = true;
      clearTimeout(timer);
      live.close();
      await builder.close();
    },
  };
}

// All operations on a generation are serialized by the host's event loop.
// Input always goes to the visible worker. Re-check its state before commit
// in case an effect changed a hook even with no physical input.
function hotTab({send,active,spawn,retire,promote},accept,previous) {
  let target, candidate, request, retry, timeout, serial = 0, deferred = false;
  const status = info=>send({type:'reload',...info});
  function clearCandidate() {
    clearTimeout(retry);
    request = undefined;
    if (candidate) retire(candidate);
    candidate = undefined;
  }
  function cancel() {
    clearCandidate();
    clearTimeout(timeout);
    target = undefined;
    deferred = false;
  }
  function fail(message) {
    const {build} = target;
    const error = {state:'failed',revision:build.revision,message:clean(message)};
    cancel();
    // Only compilation errors apply to every caller. A failed restore,
    // timeout or incompatible layout must never poison a clean restart.
    const fallback = previous();
    if (!active() && fallback && fallback !== build) return stage(fallback,error);
    status(error);
  }
  function defer() {
    clearCandidate();
    if (!deferred) status({state:'deferred',revision:target.build.revision});
    deferred = true;
    retry = setTimeout(begin,100);
  }
  function ask(resume) {
    const token = ++serial;
    request = {token,resume};
    active().postMessage({type:'checkpoint',token});
  }
  function begin() {
    if (active()) ask(prepare);
    else prepare();
  }
  function prepare(restore) {
    const {build,after} = target;
    const {revision,rebuilt,total} = build;
    if (!deferred) status({state:'staging',revision,rebuilt,total});
    let frame, sound = false;
    let current;
    try { current = candidate = spawn(build.files,restore); }
    catch (error) { return fail(error.message); }
    const onError = error=>{ if (candidate===current) fail(error.message); };
    const onExit = ()=>{ if (candidate===current) fail('Replacement exited before its first input wait.'); };
    function onMessage(data) {
      if (candidate!==current) return;
      if (data.type==='failure') return fail(data.message);
      if (data.type==='exit') return onExit();
      if (data.type==='soundAvailable') sound = true;
      if (data.type==='frame') frame = data;
      if (data.type!=='prepared' || !frame) return;
      const commit = latest => {
        if (!isDeepStrictEqual(restore,latest)) return defer();
        current.off('error',onError).off('exit',onExit).off('message',onMessage);
        candidate = undefined;
        cancel();
        accept(build);
        promote(current,revision,frame,sound);
        status(after ?? {state:data.status,revision,rebuilt,total});
      };
      if (active()) ask(commit);
      else commit();
    }
    current.on('message',onMessage).on('error',onError).on('exit',onExit);
  }
  function stage(build,after) {
    cancel();
    target = {build,after};
    timeout = setTimeout(()=>fail('No safe input wait within 30 seconds. Save again after the app is idle.'),30000);
    begin();
  }
  return {
    stage,
    change(info,fallback) {
      if (fallback && !active()) return stage(fallback,info);
      cancel();
      status(info);
    },
    checkpoint(data) {
      if (!request || request.token !== data.token) return;
      const {resume} = request;
      request = undefined;
      if (data.error) return fail(data.error);
      if (data.busy) return defer();
      resume(data.state);
    },
    input() { if (target) defer(); },
    exited:cancel,
    cancel,
  };
}
