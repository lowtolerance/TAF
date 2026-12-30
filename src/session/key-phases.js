import {report} from '../ui/actions.js';

// Like pointer revisions, a token belongs to one presented input owner.
// Retire queued reports before an imperative child can read them as keys.
export function keyPhases(queue,toggle) {
  let serial=0, revision, owner;
  function reset() {
    owner?.clear();
    revision=undefined;
    let kept=0;
    for (const item of queue) if (!item[report]) queue[kept++]=item;
    queue.length=kept;
  }
  return {
    reset,
    get revision() { return revision; },
    present() { if (owner) return revision ??= ++serial; },
    open(controls) {
      reset();
      if (!!owner !== !!controls) toggle?.(!!controls);
      owner=controls;
    },
    prepare(key,source) {
      if (source.phase===undefined) return key;
      if (!revision || source.actionRevision!==revision ||
          !['press','release','cancel'].includes(source.phase)) return;
      if (source.phase==='cancel' && key.name!=='cancel') return;
      key[report]={phase:source.phase,revision};
      return key;
    },
  };
}
