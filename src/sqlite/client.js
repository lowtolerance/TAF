import { fork } from 'node:child_process';

// Each session owns one connection. After a timeout the next request
// transparently opens a new read-only connection to the same source.
export function connect(source, signal, timeout=5000) {
  let child, pending;
  function finish(response) {
    if (!pending) return;
    const {resolve,reject,timer} = pending;
    clearTimeout(timer);
    pending = undefined;
    if (response.error) reject(new Error(response.error));
    else resolve(response);
  }
  function cancel(reason='Query canceled') {
    const current = child;
    child = undefined;
    current?.kill('SIGKILL');
    finish({error:reason});
  }
  function close() {
    signal?.removeEventListener('abort',close);
    if (pending) cancel();
    else child?.disconnect();
    child = undefined;
  }
  signal?.addEventListener('abort',close,{once:true});
  function request(method,options={}) {
    signal?.throwIfAborted();
    if (pending) throw new Error('A database operation is in progress');
    const open = !child;
    if (open) {
      const proc = child = fork(new URL('./runner.js',import.meta.url),[],{
        serialization:'advanced',execArgv:['--max-old-space-size=160','--disable-warning=ExperimentalWarning'],
        stdio:['ignore','ignore','inherit','ipc'],
      });
      const fail = error => {
        if (proc !== child) return;
        child = undefined;
        finish({error:error?.message || 'SQLite process stopped. Try a smaller query.'});
      };
      proc.on('error',fail);
      proc.once('exit',() => fail());
      proc.on('message',data => { if (child===proc) finish(data); });
    }
    return new Promise((resolve,reject) => {
      const timer = setTimeout(()=>cancel('Query timed out. Try a narrower filter or add LIMIT.'),timeout);
      pending = {resolve,reject,timer};
      child.send({method,options,source:open ? source : undefined});
    });
  }
  return {request,cancel,close};
}
