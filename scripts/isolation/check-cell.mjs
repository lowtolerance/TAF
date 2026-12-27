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
const sample=readFileSync(join(root,'scripts/isolation/cell/sample.mjs'));
// The supervisor accepts bounded bytes only. No developer paths, runtime
// options, package installs or operator functions cross this boundary.
async function exercise(source,expected) {
  if (!Buffer.isBuffer(source) || !source.length || source.length>128*1024)
    throw Error('Expected a single 1–131072 byte module');
  source=Buffer.from(source);
  const hosted=expected==='hosted';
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
    writeFileSync(join(stage,'control.json'),JSON.stringify({sentinel,expected:hosted?digest:undefined,port:server.address().port,fixture:expected!=='module'}));
    const files=['src','package.json'];
    if (hosted) files.push('examples/studio','node_modules/typescript');
    for (const file of files) {
      cpSync(join(root,file),join(stage,file),{recursive:true,filter(path) {
        const item=lstatSync(path);
        if (!item.isFile() && !item.isDirectory()) throw Error('Invalid SDK entry');
        return true;
      }});
    }
    const driver=hosted?'author.mjs':'run.mjs';
    copyFileSync(join(root,'scripts/isolation/cell',driver),join(stage,driver));
    copyFileSync(process.execPath,join(stage,windows?'node.exe':'node'));
    chmodSync(stage,0o755);
    writeFileSync(join(stage,'app.mjs'),source);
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
      console.log('Confined author matched independent fixture',digest);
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
    assert.deepEqual(readFileSync(join(stage,'app.mjs')),source);
    if (expected!=='module') console.log('Verified isolated session',expected);
  } finally {
    server.close();
    rmSync(work,{recursive:true,force:true,maxRetries:5});
  }
}

const args=process.argv.slice(2);
if (args.length===1 && args[0]==='--stdin') {
  const chunks=[];
  let size=0;
  for await (const chunk of process.stdin) {
    size+=chunk.length;
    if (size>128*1024) throw Error('Module exceeds 128 KiB');
    chunks.push(chunk);
  }
  await exercise(Buffer.concat(chunks),'module');
  console.log('Isolated module exited with status zero. This result grants no trust.');
} else if (args.length===1 && args[0]==='--hosted') {
  await exercise(sample,'hosted');
} else if (args.length) {
  throw Error('Expected no arguments, --hosted or --stdin');
} else {
  await exercise(sample,'capture');
  await exercise(Buffer.from('process.exit(73)'),'crash');
  await exercise(Buffer.from('for (;;) {}'),'timeout');
  await exercise(sample,'recovery');
}
