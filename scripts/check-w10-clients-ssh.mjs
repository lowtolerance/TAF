// Ephemeral loopback SSH fixture shared by the Catalog and W10 checks.
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import ssh2 from 'ssh2';

export function openSSH(t, term, principal) {
  const host = '127.0.0.1';
  const cwd = mkdtempSync(join(tmpdir(),'taf-openssh-'));
  const env = {PATH:process.env.PATH,HOME:cwd,TERM:term};
  const read = name => readFileSync(join(cwd,name),'utf8');
  t.after(() => rmSync(cwd,{recursive:true,force:true,maxRetries:3}));
  const keygen = (...args) => execFileSync('ssh-keygen',args,{cwd,env,encoding:'utf8',timeout:5000});
  for (const name of ['host','caller'])
    keygen('-q','-t','ed25519','-N','','-C','taf-test','-f',name);
  const key = ssh2.utils.parseKey(read('caller.pub'));
  const fingerprint = keygen('-l','-E','sha256','-f','caller.pub').split(/\s+/)[1];
  let signed = false;
  const options = {
    Server:ssh2.Server, hostKeys:[read('host')],
    authorizePublicKey(request) {
      if (request.username !== 'reader' || request.remote !== host ||
          request.algorithm !== 'ssh-ed25519' || request.fingerprint !== fingerprint) return;
      signed = request.signed;
      return {key,principal};
    },
  };
  function args(port) {
    writeFileSync(join(cwd,'known_hosts'),`[${host}]:${port} ${read('host.pub')}`);

    // Pin the temporary server and bypass agent, user and system settings.
    return [
      '-F','none','-tt','-e','none','-o','BatchMode=yes','-o','PreferredAuthentications=publickey',
      '-o','IdentitiesOnly=yes','-o','IdentityAgent=none','-i','caller','-o','StrictHostKeyChecking=yes',
      '-o','UserKnownHostsFile=known_hosts','-o','GlobalKnownHostsFile=none','-o','UpdateHostKeys=no',
      '-p',port,'reader@'+host,
    ];
  }
  return {options,args,cwd,env,get signed(){ return signed; }};
}
