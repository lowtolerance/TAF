// Starting engines, keeping one warm, and hiding whether it is a thread or a process.
import {spawn,spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {MessageChannel,Worker} from 'node:worker_threads';
import {pack,unpacker} from './wire.js';

function sealed(memory) {
  const bell = new Int32Array(new SharedArrayBuffer(4)), {port1:line,port2:far} = new MessageChannel();
  const worker = new Worker(new URL('./worker.js',import.meta.url),{
    workerData:{bell,line:far,memory},transferList:[far],
    // A deep stack lets the engine's own limit trip first, as an ordinary error.
    resourceLimits:{maxOldGenerationSizeMb:192,stackSizeMb:32},execArgv:[],env:{},stdout:true,stderr:true,
  });
  worker.unref(); line.unref();
  return {
    kind:'sealed',
    post(m) { worker.postMessage(m); },
    reply(id,value,now) {
      if (!now) { worker.postMessage({reply:id,value}); return; }
      line.postMessage({ask:id,value});
      Atomics.add(bell,0,1);
      Atomics.notify(bell,0);
    },
    listen(onMessage,onExit) { worker.on('message',onMessage); worker.on('error',e=>onExit(e)); worker.on('exit',()=>onExit()); },
    end() { line.close(); worker.terminate(); },
  };
}

let locks;
/** What this computer offers for holding the fast engine in. */
function lockdown() {
  if (locks) return locks;
  const own = process.allowedNodeEnvironmentFlags, flag = own.has('--permission') ? '--permission' : own.has('--experimental-permission') ? '--experimental-permission' : undefined;
  const isolate = ['-rnpf','--kill-child','--'];
  const linux = process.platform === 'linux' && spawnSync('unshare',[...isolate,'true'],{stdio:'ignore',timeout:3000}).status === 0;
  return locks = {flag,isolate:linux ? isolate : undefined};
}
export const fastAvailable = ()=>!!lockdown().flag;
export const fastIsolated = ()=>!!lockdown().isolate;

function fast(memory) {
  const {flag,isolate} = lockdown(), folder = fileURLToPath(new URL('../',import.meta.url));
  // Node reads the nearest package.json to learn that these files are modules.
  let home = dirname(folder);
  while (!existsSync(join(home,'package.json')) && dirname(home) !== home) home = dirname(home);
  const args = [flag,'--allow-fs-read='+folder+'*','--allow-fs-read='+join(home,'package.json'),// Early releases stop looking at the first folder they may not read.
    ...(flag === '--experimental-permission' && process.allowedNodeEnvironmentFlags.has('--experimental-default-type') ? ['--experimental-default-type=module'] : []),
    '--disallow-code-generation-from-strings','--experimental-vm-modules','--no-warnings','--no-addons','--max-old-space-size='+Math.max(96,Math.round(memory/1048576)),fileURLToPath(new URL('./fast.js',import.meta.url))];
  const [command,all] = isolate ? ['unshare',[...isolate,process.execPath,...args]] : [process.execPath,args];
  const child = spawn(command,all,{stdio:['ignore','ignore',process.env.CARRIER_DEBUG ? 'inherit' : 'ignore','pipe','pipe'],env:process.platform === 'win32' ? {SystemRoot:process.env.SystemRoot} : {PATH:process.env.PATH},windowsHide:true});
  child.unref();
  for (const s of [child.stdio[3],child.stdio[4]]) { s.unref?.(); s.on('error',()=>{}); }
  const end = ()=>{ child.stdio[4].destroy(); child.kill('SIGKILL'); };
  return {
    kind:'fast',
    post(m) { child.stdio[4].write(pack(m)); },
    reply(id,value) { child.stdio[4].write(pack({reply:id,value})); },
    listen(onMessage,onExit) {
      const feed = unpacker(onMessage);
      child.stdio[3].on('data',d=>{ try { feed(d); } catch (error) { end(); onExit(error); } });
      child.on('error',onExit);
      child.on('exit',()=>onExit());
    },
    end,
  };
}

/** Keeps the next engine warm, so opening a page does not wait for one. */
export function createEngines({kind = 'sealed',memory = 128*1024*1024} = {}) {
  let spare, mode = kind === 'fast' && fastAvailable() ? 'fast' : 'sealed', closed = false;
  const make = ()=>mode === 'fast' ? fast(memory) : sealed(memory);
  return {
    get kind() { return mode; },
    take() {
      const engine = spare ?? make();
      spare = undefined;
      // Wait for the new page to settle before warming the next.
      setTimeout(()=>{ if (!closed && !spare) spare = make(); },1500).unref();
      return engine;
    },
    use(next) { next = next === 'fast' && fastAvailable() ? 'fast' : 'sealed'; if (next !== mode) { mode = next; spare?.end(); spare = undefined; } return mode; },
    warm() { if (!spare && !closed) spare = make(); },
    close() { closed = true; spare?.end(); spare = undefined; },
  };
}
