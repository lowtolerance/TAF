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
const sample=readFileSync(join(root,"scripts/isolation/cell/sample.mjs"));
async function exercise(source,expected) {
  const work=mkdtempSync(join(windows?tmpdir():'/tmp','taf-cell-'));
  const stage=join(work,'sdk'), sentinel=join(work,'other-project.txt');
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
    writeFileSync(join(stage,'app.mjs'),source);
    const deadline=expected==='timeout'?'2000':'15000';
    const command=windows?['pwsh','-NoProfile','-NonInteractive','-File','scripts/isolation/cell/windows.ps1','-Stage',stage,'-Deadline',deadline]
      : ['bash','scripts/isolation/cell/linux.sh',stage,deadline];
    const child=spawn(command[0],command.slice(1),{cwd:root,stdio:['ignore','pipe','pipe'],
      env:{...process.env,TAF_FAKE_KEY:'never forward'}});
    let log='';
    for (const stream of [child.stdout,child.stderr]) stream.on('data',data=>{
      log=(log+data).slice(-4096);
    });
    const [status]=await once(child,'close');
    // Only supervisor diagnostics reach these pipes. The application has no
    // inherited handles, or null descriptors in the systemd service.
    if (expected==='timeout') {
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
    console.log('Verified isolated session',expected);
  } finally {
    server.close();
    rmSync(work,{recursive:true,force:true,maxRetries:5});
  }
}

await exercise(sample,'capture');
await exercise(Buffer.from('process.exit(73)'),'crash');
await exercise(Buffer.from('for (;;) {}'),'timeout');
await exercise(sample,'recovery');
