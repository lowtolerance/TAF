// Exchange only the ephemeral public certificate and TCP endpoint. The key
// never leaves this runner. No agent, persistent SSH identity or production listener.
import {execFileSync,spawn} from 'node:child_process';
import {openSync,readFileSync,writeFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';

const dir=process.env.RUNNER_TEMP;
assert.ok(dir && process.env.GITHUB_ACTIONS==='true');
const file=name=>join(dir,name);
if(process.argv.includes('--close')){
  try {process.kill(Number(readFileSync(file('lab.pid'))));} catch {}
} else {
  execFileSync('openssl',['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-nodes',
    '-keyout',file('lab.key'),'-out',file('lab.pem'),'-days','1','-subj','/CN=skyline.test',
    '-addext','subjectAltName=DNS:skyline.test']);
  execFileSync('ssh-keygen',['-q','-t','ed25519','-N','','-f',file('lab_ssh')]);
  const fd=openSync(file('lab.log'),'w');
  const child=spawn('ssh',['-F','none','-T','-o','BatchMode=yes','-o','IdentityAgent=none',
    '-i',file('lab_ssh'),'-o','IdentitiesOnly=yes','-o','StrictHostKeyChecking=accept-new',
    '-o','UserKnownHostsFile=lab_hosts','-o','ExitOnForwardFailure=yes','-o','ServerAliveInterval=15',
    '-o','ConnectTimeout=15','-p','443','-R','0:127.0.0.1:39142','tcp@free.pinggy.io'],
    {stdio:['ignore',fd,fd],cwd:dir,detached:true,windowsHide:true});
  writeFileSync(file('lab.pid'),String(child.pid));
  child.unref();
  let endpoint;
  for(let i=0;i<100;i++){
    await sleep(250);
    const log=readFileSync(file('lab.log'),'utf8');
    endpoint=log.match(/tcp:\/\/([a-z0-9.-]+):(\d+)/i);
    if(endpoint || child.exitCode!==null) break;
  }
  if(!endpoint){
    child.kill();
    throw Error('TCP relay unavailable '+readFileSync(file('lab.log'),'utf8').replace(/[a-z0-9.-]{10,}/gi,'...').slice(-420));
  }
  const [,host,port]=endpoint;
  writeFileSync(file('public.json'),JSON.stringify({host,port:Number(port),platform:process.platform,cert:readFileSync(file('lab.pem'),'utf8')}));
}
