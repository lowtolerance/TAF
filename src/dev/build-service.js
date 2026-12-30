// Node can wait for esbuild's helper process on Windows. A terminal export
// and a web export may share a helper, or use different installed versions.
const active = new WeakMap();
export function beginBuild(esbuild) {
  active.set(esbuild,(active.get(esbuild) ?? 0)+1);
  return async () => {
    const left = active.get(esbuild)-1;
    if (left) active.set(esbuild,left);
    else {
      active.delete(esbuild);
      await esbuild.stop();
    }
  };
}
