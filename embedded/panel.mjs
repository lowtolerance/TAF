import {parseArgs} from 'node:util';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {runPanel} from './host.mjs';

const {values,positionals}=parseArgs({allowPositionals:true,options:{
  port:{type:'string'}, python:{type:'string'}, stdio:{type:'boolean'}, help:{type:'boolean'},
}});
if (values.help || positionals.length>1 || !!values.port===!!values.stdio) {
  console.error('Usage: node embedded/panel.mjs (--port DEVICE [--python PATH] | --stdio) [trusted-app.js]');
  if (!values.help) process.exitCode=2;
} else {
  const entry=positionals[0] ?? fileURLToPath(new URL('../examples/panel/app.js',import.meta.url));
  const stop=new AbortController();
  const interrupt=()=>stop.abort();
  const python=values.python ?? (process.platform==='win32'?'python':'python3');
  const child=values.port && spawn(python,
    ['-u',fileURLToPath(new URL('serial_bridge.py',import.meta.url)),values.port],
    {stdio:['pipe','pipe','inherit']});
  child?.once('error',e=>stop.abort(e));
  child?.once('exit',()=>stop.abort(Error('Serial bridge exited')));
  process.on('SIGINT',interrupt);
  process.on('SIGTERM',interrupt);
  try {
    await runPanel({entry,input:child?.stdout??process.stdin,output:child?.stdin??process.stdout,signal:stop.signal});
  } catch (e) {
    if (e.name!=='AbortError') {
      console.error('TAF panel:',e.message);
      process.exitCode=1;
    }
  } finally {
    process.stdin.pause();
    child?.stdin.end();
    process.off('SIGINT',interrupt);
    process.off('SIGTERM',interrupt);
  }
}
