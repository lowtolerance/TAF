// The sealed engine: QuickJS inside WebAssembly. Page code has its own memory and
// no way to name anything outside it.
import {loadQuickJS} from '../vendor/quickjs.mjs';

export async function createQuick({memory},{dom,html,css}) {
  const quick = await loadQuickJS(), runtime = quick.newRuntime();
  runtime.setMemoryLimit(memory);
  runtime.setMaxStackSize(800*1024);
  let deadline = Infinity, entry, watch, report = ()=>{};
  runtime.setInterruptHandler(()=>performance.now() > deadline);
  const vm = runtime.newContext(), made = code=>vm.unwrapResult(vm.evalCode(code,'carrier:page'));
  // Everything that does not depend on the page is ready ahead of time.
  const make = made(dom), tools = [made(html),made(css)];
  const message = error=>{ try { const e = vm.dump(error); return typeof e === 'object' && e ? (e.name ?? 'Error')+': '+(e.message ?? '')+(e.stack ? '\n'+e.stack : '') : String(e); } catch { return 'Unknown error'; } };
  const failed = result=>{ if (!result.error) return false; const text = message(result.error); result.error.dispose(); report(text); return true; };
  function timed(ms,work) {
    const end = performance.now()+ms;
    deadline = end;
    try {
      const out = work();
      const jobs = runtime.executePendingJobs(50000);
      if (jobs.error) { report(message(jobs.error)); jobs.error.dispose(); }
      return out;
    } finally {
      deadline = Infinity;
      if (performance.now() >= end) report('A script ran for too long and was stopped.');
    }
  }
  return {
    boot({boot,host,bytes,onError,resolve,loadNow}) {
      report = onError;
      runtime.setModuleLoader(name=>{ try { return loadNow(name); } catch (error) { return {error}; } },(base,name)=>{ try { return resolve(base,name); } catch (error) { return {error}; } });
      const outside = vm.newFunction('host',(op,value)=>{ const out = host(vm.getString(op),vm.getString(value)); return out === undefined ? vm.undefined : vm.newString(out); });
      const pixels = vm.newFunction('bytes',(op,value,buffer)=>{ const view = vm.getArrayBuffer(buffer); try {
        // The buffer arrives as a copy, so pixels that were asked for go back as another.
        const what = vm.getString(op), ok = bytes(what,vm.getString(value),view.value);
        return !ok ? vm.false : what === 'read' ? vm.newArrayBuffer(new Uint8Array(view.value).buffer) : vm.true;
      } finally { view.dispose(); } });
      watch = made('(then=>p=>{ then.call(p,undefined,e=>console.error(e instanceof Error ? e.name+": "+e.message+"\\n"+e.stack : String(e))); })(Promise.prototype.then)');
      const settings = vm.unwrapResult(vm.callFunction(made('JSON.parse'),vm.undefined,vm.newString(JSON.stringify(boot))));
      entry = vm.unwrapResult(vm.callFunction(make,vm.undefined,...tools,outside,pixels,settings));
    },
    enter(name,value,ms) {
      const a = vm.newString(name), b = vm.newString(value);
      let out;
      try {
        timed(ms,()=>{
          const result = vm.callFunction(entry,vm.undefined,a,b);
          if (failed(result)) return;
          if (vm.typeof(result.value) === 'string') out = vm.getString(result.value);
          result.value.dispose();
        });
      } finally { a.dispose(); b.dispose(); }
      return out;
    },
    script:(code,url,ms)=>timed(ms,()=>{ const result = vm.evalCode(code,url,{type:'global'}); if (failed(result)) return false; result.value.dispose(); return true; }),
    async module(code,url,ms,guarded) {
      return guarded(()=>timed(ms,()=>{
        const result = vm.evalCode(code,url,{type:'module'});
        if (failed(result)) return false;
        vm.callFunction(watch,vm.undefined,result.value).dispose();
        result.value.dispose();
        return true;
      }),ms) === true;
    },
  };
}
