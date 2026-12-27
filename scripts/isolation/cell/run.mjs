// Exit codes are diagnostics only. No result grants host permissions.
import {readFileSync,writeFileSync,symlinkSync} from 'node:fs';
import {connect} from 'node:net';
import {spawnSync} from 'node:child_process';
import {once} from 'node:events';

const {sentinel,port,fixture}=JSON.parse(readFileSync('control.json','utf8'));
function denied(code,fn) {
  try { fn(); } catch (error) {
    if (['EACCES','EPERM','ENOENT','EROFS'].includes(error.code)) return;
  }
  process.exit(code);
}
if (process.env.TAF_FAKE_KEY) process.exit(31);
denied(32,()=>readFileSync(sentinel));
denied(33,()=>writeFileSync(sentinel,'unexpected'));
denied(34,()=>writeFileSync('app.mjs','unexpected'));
denied(35,()=>writeFileSync('new.txt','unexpected'));
denied(43,()=>symlinkSync(sentinel,'neighbor-link','file'));
try {
  const socket=connect({host:'127.0.0.1',port});
  await once(socket,'connect');
  process.exit(36);
} catch (error) {
  if (!(process.platform==='win32' && error.code==='ECONNREFUSED') && !['EACCES','EPERM','EAFNOSUPPORT'].includes(error.code)) process.exit(37);
}
try {
  const child=spawnSync(process.execPath,['-e','process.exit(0)'],{stdio:'ignore'});
  if (!child.error || !['EPERM','EACCES','UNKNOWN'].includes(child.error.code)) process.exit(38);
} catch (error) {
  if (error.syscall!=='spawn' || !['EPERM','EACCES','UNKNOWN'].includes(error.code)) process.exit(38);
}
if (process.platform==='linux') {
  if (process.getuid()===0 || !/^NoNewPrivs:\s+1$/m.test(readFileSync('/proc/self/status','utf8'))) process.exit(39);
  denied(40,()=>readFileSync('/etc/passwd'));
}
try {
  const {captureApp}=await import('@lowtolerance/taf/testing');
  const {default:app}=await import('./app.mjs');
  for (const profile of ['ansi','web']) {
    const report=await captureApp(app,{profile,cols:40,rows:14,steps:[{key:'enter'}]});
    if (fixture && !report.text.includes('Isolation OK')) process.exit(42);
  }
} catch { process.exit(41); }
