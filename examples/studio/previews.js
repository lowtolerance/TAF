// Private admission for the trusted host. A live worker owns its place until
// finished, including cancellation, and a capture settles after termination.
import {createAdmission} from './admission.js';
import {ProjectError} from '@lowtolerance/taf/dev';

const between=(n,min,max)=>Number.isInteger(n) && n>=min && n<=max;

// Do not return the worker's controls directly. A quiet session might have
// its authorization withdrawn between frames, or a caller might retain a key.
function controls(session,check) {
  const {finished}=session;
  const release=()=>{ session=check=undefined; };
  finished.then(release,release);
  const handle={finished,async close() { check=undefined; await session?.close(); }};
  for (const name of ['key','click','wheel','drag','cancelDrag','speed','advance','resize']) {
    handle[name]=(...args)=>{
      if (!check) return false;
      try { check(); } catch { return false; }
      return session[name](...args);
    };
  }
  return Object.freeze(handle);
}

export function createStudioPreviews({
  previewConcurrency=2,maxPreviewQueued=6,previewTimeoutMs=300000,previewRefreshMs=1000,queueTimeoutMs,
}={}) {
  if (!between(previewConcurrency,1,8) || !between(maxPreviewQueued,0,8) ||
      !between(previewTimeoutMs,1,900000) || !between(previewRefreshMs,1,60000))
    throw new ProjectError('TAF_JOB_OPTIONS','Invalid Studio preview limits.');

  return createAdmission({concurrency:previewConcurrency,maxQueued:maxPreviewQueued,queueTimeoutMs,
    timeoutMs:previewTimeoutMs,refreshMs:previewRefreshMs,controls});
}
