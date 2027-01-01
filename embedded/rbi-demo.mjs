// Build and run the RBI pedalboard. Connect Relay to the port it prints.
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const win=process.platform==='win32', cc=process.env.CC || (win?'gcc':'cc');
const dir=mkdtempSync(join(tmpdir(),'taf-rbi-')), binary=join(dir,'rbi_demo'+(win?'.exe':''));
process.on('SIGINT',()=>{}); // The child stops first, then the folder goes
try {
  execFileSync(cc,['-std=gnu11','-O2','-Imain',...['taf_rbi','taf_ansi','rbi_serve','taf_native','pedalboard','pedal_scene'].map(n=>`main/${n}.c`),
    'native/rbi_demo.c','-o',binary,...(win?['-lws2_32']:[])],{cwd:fileURLToPath(new URL('esp32s3/',import.meta.url)),stdio:'inherit'});
  process.exitCode=spawnSync(binary,process.argv.slice(2),{stdio:'inherit'}).status ?? 0;
} finally {
  rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}
