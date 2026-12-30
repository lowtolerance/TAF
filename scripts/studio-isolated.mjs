import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

const [mode='ansi',...extra]=process.argv.slice(2);
if (extra.length || !['ansi','modern','plain','check','soak','rehearse'].includes(mode)) throw Error('Invalid Studio profile');
const launch={
  linux:['bash','scripts/isolation/linux.sh'],
  // Packaged pwsh can leave Node outside the supervisor's Job Object.
  win32:[process.env.SystemRoot+'/System32/WindowsPowerShell/v1.0/powershell.exe','-NoProfile','-NonInteractive','-File','scripts/isolation/windows.ps1'],
}[process.platform];
if (!launch) throw Error('Studio isolation requires Windows or Linux');
const check=['check','soak','rehearse'].includes(mode);
const result=spawn(launch[0],[...launch.slice(1),...(process.platform==='win32'?['-Mode',mode,'-Node',process.execPath]:[mode])],{
  cwd:fileURLToPath(new URL('../',import.meta.url)),encoding:'utf8',
  stdio:check?['ignore','pipe','inherit']:'inherit',
});
const exit=once(result,'close');
let pid;
if (check) {
  for await (const line of createInterface({input:result.stdout,crlfDelay:Infinity})) {
    console.log(line);
    const probe=line.match(/^TAF cleanup probe pid=(\d+)$/);
    if (probe) pid=Number(probe[1]);
  }
}
const [status]=await exit;
if (status!==0) process.exit(status??1);
if (check) {
  if (!pid) throw Error('Missing cleanup probe');
  for (let i=0;i<50;i++) {
    try { process.kill(pid,0); } catch (error) {
      if (error.code!=='ESRCH') throw error;
      console.log('Verified descendant teardown.');
      process.exit(0);
    }
    await delay(100);
  }
  throw Error('Studio descendant survived teardown');
}
