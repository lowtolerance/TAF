import {spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

const [mode='ansi',...extra]=process.argv.slice(2);
if (extra.length || !['ansi','modern','plain','check'].includes(mode)) throw Error('Invalid Studio profile');
const launch={
  linux:['bash','scripts/isolation/linux.sh'],
  win32:['pwsh','-NoProfile','-NonInteractive','-File','scripts/isolation/windows.ps1'],
}[process.platform];
if (!launch) throw Error('Studio isolation requires Windows or Linux');
const check=mode==='check';
const result=spawnSync(launch[0],[...launch.slice(1),...(process.platform==='win32'?['-Mode',mode,'-Node',process.execPath]:[mode])],{
  cwd:fileURLToPath(new URL('../',import.meta.url)),encoding:'utf8',
  stdio:check?['ignore','pipe','inherit']:'inherit',
});
if (result.error) throw result.error;
if (check) process.stdout.write(result.stdout);
if (result.status!==0) process.exit(result.status??1);
if (check) {
  const pid=Number(result.stdout.match(/TAF cleanup probe pid=(\d+)/)?.[1]);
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
