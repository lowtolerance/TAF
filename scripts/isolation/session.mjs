import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {chmodSync,copyFileSync,cpSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const windows=process.platform==='win32';
if (!windows && process.platform!=='linux') throw Error('Unsupported OS');
const root=fileURLToPath(new URL('../../',import.meta.url));

// The supervisor accepts bounded bytes only. No developer paths, runtime
// options, package installs or operator functions cross this boundary.
export async function exercise(source,expected) {
  const project=expected==='rebuild' || expected==='qualify';
  if (!Buffer.isBuffer(source) || !source.length || source.length>(project?3*1024*1024:128*1024))
    throw Error('Invalid or oversized sandbox input');
  source=Buffer.from(source);
  const hosted=project || expected==='hosted';
  const digest='0183f968e85fede0bbbfbbe101bc75530b62071b2883659a78dfd528025e6e9e';
  const work=mkdtempSync(join(windows?tmpdir():'/tmp','taf-cell-'));
  const stage=join(work,'sdk'), sentinel=join(work,'other-project.txt');
  let connections=0;
  const server=createServer(socket=>{ connections++; socket.destroy(); });
  try {
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    mkdirSync(stage);
    writeFileSync(sentinel,'private');
    writeFileSync(join(stage,'control.json'),JSON.stringify({sentinel,expected:project?expected:hosted?digest:undefined,port:server.address().port,fixture:expected!=='module'}));
    const files=['src','package.json'];
    if (hosted) files.push('node_modules/typescript');
    if (hosted && !project) files.push('examples/studio');
    for (const file of files) {
      cpSync(join(root,file),join(stage,file),{recursive:true,filter(path) {
        const item=lstatSync(path);
        if (!item.isFile() && !item.isDirectory()) throw Error('Invalid SDK entry');
        return true;
      }});
    }
    const driver=hosted?'author.mjs':'run.mjs';
    copyFileSync(join(root,'scripts/isolation/cell',project?'project.mjs':driver),join(stage,driver));
    copyFileSync(process.execPath,join(stage,windows?'node.exe':'node'));
    chmodSync(stage,0o755);
    const input=join(stage,project?'submission.json':'app.mjs');
    writeFileSync(input,source);
    const deadline=hosted?'120000':expected==='timeout'?'2000':'15000';
    const command=windows?['pwsh','-NoProfile','-NonInteractive','-File','scripts/isolation/cell/windows.ps1','-Stage',stage,'-Deadline',deadline]
      : ['bash','scripts/isolation/cell/linux.sh',stage,deadline];
    if (hosted) command.push(windows?'-Hosted':'hosted');
    const child=spawn(command[0],command.slice(1),{cwd:root,stdio:['ignore','pipe','pipe'],
      env:{...process.env,TAF_FAKE_KEY:'never forward'}});
    let log='',leaked=false;
    for (const stream of [child.stdout,child.stderr]) stream.on('data',data=>{
      const next=log+data;
      if (next.includes('TAF_OUTPUT_PROBE')) leaked=true;
      log=next.slice(-4096);
    });
    const [status]=await once(child,'close');
    assert.equal(leaked,false,'Application output crossed the sandbox');
    // Only supervisor diagnostics reach these pipes. The application has no
    // inherited handles, or null descriptors in the systemd service.
    if (hosted) {
      assert.equal(status,windows?1:78,log);
      if (windows) assert.match(log,/TAF_CELL=78\b/);
      if (!project) console.log('Confined author matched independent fixture',digest);
    } else if (expected==='timeout') {
      assert.notEqual(status,0);
      assert.match(log,windows?/TAF_DEADLINE/:/result: timeout/i);
    } else if (expected==='crash') {
      assert.equal(status,windows?1:73,log);
      if (windows) assert.match(log,/TAF_CELL=73/);
    } else {
      assert.equal(status,0,log);
      if (windows) assert.match(log,/TAF_CELL=0\b/);
    }
    assert.equal(connections,0);
    assert.equal(readFileSync(sentinel,'utf8'),'private');
    assert.deepEqual(readFileSync(input),source);
    if (!project && expected!=='module') console.log('Verified isolated session',expected);
  } finally {
    server.close();
    rmSync(work,{recursive:true,force:true,maxRetries:5});
  }
}
