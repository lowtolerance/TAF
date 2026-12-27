import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {chmodSync,copyFileSync,cpSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const windows=process.platform==='win32';
if (!windows && process.platform!=='linux') throw Error('Unsupported OS');
const root=fileURLToPath(new URL('../../',import.meta.url));
const work=mkdtempSync(join(windows?tmpdir():'/tmp','taf-cell-'));
const stage=join(work,'sdk'), sentinel=join(work,'other-project.txt');
const sample=readFileSync(join(root,'scripts/isolation/cell/sample.mjs'));
let connections=0;
const server=createServer(socket=>{ connections++; socket.destroy(); });
try {
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  mkdirSync(stage);
  writeFileSync(sentinel,'private');
  writeFileSync(join(stage,'control.json'),JSON.stringify({sentinel,port:server.address().port}));
  for (const file of ['src','package.json']) cpSync(join(root,file),join(stage,file),{recursive:true});
  copyFileSync(join(root,'scripts/isolation/cell/run.mjs'),join(stage,'run.mjs'));
  copyFileSync(process.execPath,join(stage,windows?'node.exe':'node'));
  chmodSync(stage,0o755);
  writeFileSync(join(stage,'app.mjs'),sample);
  const command=windows?['pwsh','-NoProfile','-NonInteractive','-File','scripts/isolation/cell/windows.ps1','-Stage',stage]
    : ['bash','scripts/isolation/cell/linux.sh',stage,'15000'];
  const child=spawn(command[0],command.slice(1),{cwd:root,stdio:['ignore','inherit','inherit'],
    env:{...process.env,TAF_FAKE_KEY:'never forward'}});
  const [status]=await once(child,'exit');
  assert.equal(status,0,'Cell failed');
  assert.equal(connections,0);
  assert.equal(readFileSync(sentinel,'utf8'),'private');
  assert.deepEqual(readFileSync(join(stage,'app.mjs')),sample);
  console.log('Read, overwrite, creation, TCP, credential and ANSI/web capture checks passed.');
} finally {
  server.close();
  rmSync(work,{recursive:true,force:true,maxRetries:5});
}
