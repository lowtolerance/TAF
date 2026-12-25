// The fast engine: V8, compiled code and all, in a process of its own. Node's vm
// module does not contain a hostile page by itself, so the process is what holds
// it: no files, no child processes, no environment. Linux and Node 25 also take
// away the network, and Linux the view of other processes. Before a page runs, the process also gives up its
// own globals and its ability to compile code outside the page.
import vm from 'node:vm';
import {createReadStream,writeSync} from 'node:fs';
import {runPage,sources} from './runner.js';
import {pack,unpacker} from './wire.js';

const leave = process.exit.bind(process);
function send(message) {
  const data = pack(message);
  for (let at = 0; at < data.length;) {
    try { at += writeSync(3,data,at,data.length-at); }
    catch (error) { if (error.code !== 'EAGAIN') leave(); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,1); }
  }
}
const waiting = new Map(), inbox = [];
let asked = 0, deliver, begin;
const first = new Promise(resolve=>{ begin = resolve; });
// Read as a file, not a socket. Newer versions of Node then refuse this process
// any networking at all.
const input = createReadStream('',{fd:4,autoClose:false});
input.on('data',unpacker(m=>{
  if (m.start) begin(m.start);
  else if (m.reply) { waiting.get(m.reply)?.(m.value); waiting.delete(m.reply); }
  else if (deliver) deliver(m); else inbox.push(m);
}));
input.on('end',()=>leave()); input.on('error',()=>leave()); input.on('close',()=>leave());
const link = {
  tell:(op,value)=>send({op,value}),
  ask:(op,value)=>new Promise(resolve=>{ waiting.set(++asked,resolve); send({op,value,ask:asked}); }),
  onMessage(fn) { deliver = fn; for (const m of inbox.splice(0)) fn(m); },
  exit:()=>leave(),
};

function createFast({dom,html,css}) {
  const context = vm.createContext(Object.create(null),{name:'page',codeGeneration:{strings:true,wasm:true},microtaskMode:'afterEvaluate'});
  const inside = (code,name = 'carrier:page')=>vm.runInContext(code,context,{filename:name});
  const make = inside(dom), tools = [inside(html),inside(css)];
  // Wrap what comes from out here, so the page only ever meets its own kind.
  const wrap = inside('(f=>(...a)=>{ const r = f(...a); if (r === null) throw new Error("The browser could not do that."); return r; })');
  const problem = inside('(m=>new Error(m))'), tell = inside('(e=>{ try { return e instanceof Error ? e.name+": "+e.message+"\\n"+(e.stack ?? "") : String(e); } catch { return "Unknown error"; } })');
  const drain = new vm.Script('0',{filename:'carrier:drain'}), step = new vm.Script('__carrier()',{filename:'carrier:step'});
  let report = ()=>{}, load, resolve, slot, poke = ()=>{};
  const modules = new Map();
  const words = error=>{ try { return error?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT' ? 'A script ran for too long and was stopped.' : tell(error); } catch { return 'Unknown error'; } };
  const once = (script,ms)=>{ try { script.runInContext(context,{timeout:Math.ceil(ms),displayErrors:false}); return true; } catch (error) { report(words(error)); return false; } };
  const importer = async (name,from)=>{
    try { const m = await fetchModule(resolve(from.identifier ?? from.filename ?? '',name)); await ready(m); return m; }
    catch (error) { throw problem(String(error?.message ?? error)); }
    finally { poke(); }
  };
  function fetchModule(url) {
    if (!modules.has(url)) modules.set(url,load(url).then(code=>compile(code,url)));
    return modules.get(url);
  }
  const compile = (code,url)=>new vm.SourceTextModule(code,{context,identifier:url,importModuleDynamically:importer});
  async function ready(m,ms = 8000) {
    if (m.status === 'unlinked') await m.link((name,from)=>fetchModule(resolve(from.identifier,name)));
    if (m.status === 'linking') while (m.status === 'linking') await new Promise(r=>setTimeout(r,2));
    if (m.status === 'linked') { const done = m.evaluate({timeout:ms}); once(drain,1000); done.then(poke,poke); m.finished = done; }
    // A module that waits for something must not hold back the ones after it.
    await Promise.race([m.finished ?? Promise.resolve(),new Promise(r=>setTimeout(r,m.finished ? 5 : 0))]);
    if (m.status === 'errored') throw m.error;
  }
  return {
    boot({boot,host,bytes,onError,load:l,resolve:r,poke:p}) {
      // Promises settled from out here only reach the page the next time it runs.
      poke = ()=>{ setImmediate(p); for (const ms of [2,8,20,60]) setTimeout(p,ms); };
      report = onError; load = l; resolve = r;
      const outside = wrap((op,value)=>{ try { return host(String(op),String(value)); } catch { return null; } });
      const pixels = wrap((op,value,buffer)=>{ try { return bytes(String(op),String(value),new Uint8Array(buffer)); } catch { return null; } });
      const entry = make(...tools,outside,pixels,inside('('+JSON.stringify(boot)+')'));
      // Work enters as a script run, which is what gives it a time limit.
      slot = inside('(entry=>{ let name, value, out; Object.defineProperty(globalThis,"__carrier",{value:()=>{ if (name === undefined) return; const n = name; name = undefined; out = entry(n,value); }}); return (n,v)=>{ if (n === undefined) { const o = out; out = undefined; return typeof o === "string" ? o : undefined; } name = n; value = v; out = undefined; }; })')(entry);
    },
    enter(name,value,ms) { slot(name,value); once(step,ms); return slot(); },
    script(code,url,ms) {
      let script;
      try { script = new vm.Script(code,{filename:url,importModuleDynamically:importer}); } catch (error) { report(String(error?.stack ?? error).split('\n').slice(0,5).join('\n')); return false; }
      return once(script,ms);
    },
    async module(code,url,ms) {
      try { await ready(compile(code,url),ms); return true; } catch (error) { report(words(error)); return false; }
    },
  };
}

// A page may drop an import on the floor. That is its business, not a crash.
process.on('unhandledRejection',()=>{});
process.on('uncaughtException',()=>leave());
const engine = createFast(sources());
// From here on this side of the process has nothing worth reaching.
const keep = new Set(['Object','Function','Array','Number','parseFloat','parseInt','Infinity','NaN','undefined','Boolean','String','Symbol','Date','Promise','RegExp','Error','AggregateError','EvalError','RangeError','ReferenceError','SyntaxError','TypeError','URIError','globalThis','JSON','Math','Intl','ArrayBuffer','Atomics','Uint8Array','Int8Array','Uint16Array','Int16Array','Uint32Array','Int32Array','Float32Array','Float64Array','Uint8ClampedArray','BigUint64Array','BigInt64Array','DataView','Map','BigInt','Set','WeakMap','WeakSet','WeakRef','Proxy','Reflect','FinalizationRegistry','SharedArrayBuffer','decodeURI','decodeURIComponent','encodeURI','encodeURIComponent','escape','unescape','Iterator','performance','setTimeout','clearTimeout','setImmediate','clearImmediate','setInterval','clearInterval','queueMicrotask','URL','URLSearchParams','Buffer','structuredClone','AbortController','AbortSignal','TextEncoder','TextDecoder','DOMException','Event','EventTarget']);
for (const name of ['kill','binding','_linkedBinding','dlopen','getBuiltinModule','abort','chdir','setuid','setgid','_kill','_debugProcess']) try { Object.defineProperty(process,name,{value:undefined,configurable:false,writable:false}); } catch { /* not there */ }
for (const name of Object.getOwnPropertyNames(globalThis)) if (!keep.has(name)) try { delete globalThis[name]; } catch { /* fixed */ }

send({op:'warm'});
await runPage({engine,link,...await first});
