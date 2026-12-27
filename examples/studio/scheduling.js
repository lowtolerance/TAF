// The gallery and development hosts can share one Node event loop. Count
// only active compiler processes in this isolate. Never share a caller,
// directory, input, grant, report or worker handle with the gallery.
let compilers=0;
// Scheduling hint only. The launcher enforces quotas independently.
const parallelBatch=process.env.TAF_STUDIO_CPU_LIMITED==='1' ? 1 : 2;

export function trackCompiler(child) {
  compilers++;
  child.once('close',()=>{ compilers--; });
}

// Keep both compiler slots available. Under parallel compilation, split each
// four-view redraw burst into smaller groups so pending input gets another turn.
export function replayBatch() {
  return compilers>1 ? parallelBatch : 4;
}
