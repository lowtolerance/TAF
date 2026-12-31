// One host-owned socket, one SSH session channel, one interactive shell.
// ssh2, parsed or in-memory host keys and all admission policy come from the host.
import { createHash } from 'node:crypto';
import { capsForTerm } from '../term/caps.js';
import { connection, deadline, finishSocket } from './contract.js';

const legacy = ['password','keyboard-interactive'];
const hints = new Set(['LANG','LC_ALL','COLORTERM','TERM_PROGRAM','TERM_PROGRAM_VERSION']);
const printable = value => typeof value === 'string' && /^[ -~]{1,128}$/.test(value);
const keyTypes = new Set(['ssh-ed25519','ecdsa-sha2-nistp256','ecdsa-sha2-nistp384','ecdsa-sha2-nistp521']);
const bounded = (value,max) => Buffer.isBuffer(value) && value.length > 0 && value.length <= max;

// ssh2 normalizes RSA-SHA2 to ssh-rsa plus an explicit hash. Never let an
// absent RSA hash select the provider's legacy default.
function publicKeyRequest(ctx) {
  const {username,key,signature,blob,hashAlgo} = ctx;
  if (!username || /[\x00-\x1f\x7f]/.test(username) || !bounded(key?.data,16384)) return;
  const algorithm = key.algo;
  if (algorithm === 'ssh-rsa') {
    if (hashAlgo !== 'sha256' && hashAlgo !== 'sha512') return;
  } else if (!keyTypes.has(algorithm) || hashAlgo !== undefined) return;
  const signed = signature !== undefined;
  if (signed ? !bounded(signature,16384) || !bounded(blob,65536) : blob !== undefined) return;
  const fingerprint = 'SHA256:' + createHash('sha256').update(key.data).digest('base64').replace(/=+$/,'');
  return {algorithm,fingerprint,signed};
}

function matches(ctx,request,key) {
  if (key?.type !== request.algorithm || typeof key.verify !== 'function' || key.isPrivateKey() !== false) return false;
  const bytes = key.getPublicSSH();
  if (!Buffer.isBuffer(bytes) || !bytes.equals(ctx.key.data)) return false;
  // verify() may return an Error. Only an exact true proves possession.
  return !request.signed || key.verify(ctx.blob,ctx.signature,ctx.hashAlgo) === true;
}

// One hidden question at a time. The provider owns the wire exchange.
// A failed or unfinished challenge cannot be converted into an approval
// by a host catching an error or returning before its prompt completes.
function interactive(ctx, signal) {
  let rounds = 0, waiting, failed = false, done = false;
  const error = () => new Error('SSH challenge unavailable');
  function prompt(question) {
    const reply = ask(question);
    // Unawaited challenges still deny access without an unhandled rejection.
    reply.catch(() => {});
    return reply;
  }
  async function ask(question) {
    if (done || failed || waiting || signal.aborted || ++rounds > 6 ||
        typeof question !== 'string' || !question.length || question.length > 512 ||
        /[\x00-\x1f\x7f]/.test(question)) {
      failed = true;
      throw error();
    }
    return new Promise((resolve,reject) => {
      function finish(answers) {
        if (waiting !== finish) return;
        waiting = undefined;
        signal.removeEventListener('abort',cancel);
        if (done || signal.aborted || !Array.isArray(answers) || answers.length !== 1 ||
            typeof answers[0] !== 'string' || answers[0].length > 4096) {
          failed = true;
          reject(error());
        } else resolve(answers[0]);
      }
      const cancel = () => finish();
      waiting = finish;
      signal.addEventListener('abort',cancel,{once:true});
      try { ctx.prompt([{prompt:question,echo:false}],finish); }
      catch { cancel(); }
    });
  }
  return {prompt, finish() {
    done = true;
    waiting?.();
    return !failed;
  }};
}

export function sshTransport(socket, {Server, hostKeys, authenticate, authorizePublicKey, setupMs = 15000}, onConnect) {
  deadline(setupMs,60000);
  // Small SSH channel messages must not wait on the peer's delayed ACK.
  socket.setNoDelay?.(true);
  const methods = typeof authorizePublicKey === 'function'
    ? (authenticate ? ['publickey',...legacy] : ['publickey']) : legacy;
  const server = new Server({hostKeys, keepaliveInterval:30000, keepaliveCountMax:2});
  // Bound the entire setup, including a peer that never sends a banner.
  const timer = setTimeout(() => socket.destroy(),setupMs);
  socket.once('close',() => clearTimeout(timer));
  server.on('connection',(client,info) => {
    let stream, channel, principal, pending;
    let term = '', attempts = 0, authenticated = false;
    const env = Object.create(null);
    const link = connection({
      kind:'ssh', remote:info.ip, onConnect,
      queuedBytes: () => stream?.writableLength,
      write(bytes) {
        if (!stream?.writable) throw new Error('SSH stream closed');
        return stream.write(bytes);
      },
      end() {
        clearTimeout(timer);
        pending?.abort();
        principal = undefined;
        if (socket.destroyed) return;
        function finish() {
          if (socket.destroyed) return;
          try {
            client.end();
            finishSocket(socket);
          } catch { socket.destroy(); }
        }
        if (!stream?.writable) return finish();
        // Wait for the peer's channel close. An immediate SSH disconnect
        // can discard the final mode reset and exit status on OpenSSH.
        const closeTimer = setTimeout(() => socket.destroy(),2000);
        closeTimer.unref();
        socket.once('close',() => clearTimeout(closeTimer));
        stream.once('close',() => {
          clearTimeout(closeTimer);
          finish();
        });
        try {
          stream.exit(0);
          stream.end();
        } catch { socket.destroy(); }
      },
    });
    // The provider can raise another error while closing channels. Keep its
    // error sink through socket teardown, even after the app has detached.
    client.on('error',link.close);
    client.once('close',() => client.off('error',link.close));
    link.listen(client,'end',link.close);
    link.listen(client,'close',link.close);
    link.listen(socket,'close',link.close);
    // A reply can throw if the provider is already tearing down its socket.
    link.listen(client,'authentication',ctx => { decide(ctx).catch(link.close); });
    async function decide(ctx) {
      if (authenticated || ++attempts > 6) return link.close();
      pending?.abort();
      pending = undefined;
      const {method,username} = ctx;
      if (typeof username !== 'string' || username.length > 256 || !methods.includes(method) ||
          (method !== 'publickey' && !authenticate) ||
          (method === 'password' && (typeof ctx.password !== 'string' || ctx.password.length > 4096))) {
        return ctx.reject(methods);
      }
      const request = method === 'publickey' ? publicKeyRequest(ctx) : undefined;
      if (method === 'publickey' && !request) return ctx.reject(methods);
      const attempt = new AbortController();
      pending = attempt;
      const abort = () => attempt.abort();
      ctx.once('abort',abort);
      const current = () => !attempt.signal.aborted && !link.transport.closed &&
        !socket.destroyed && pending === attempt;
      const peer = {username,remote:info.ip,signal:attempt.signal};
      let granted = false, identity;
      const challenge = method === 'keyboard-interactive' ? interactive(ctx,attempt.signal) : undefined;
      try {
        if (request) {
          // Look up the current binding every time, including a direct signed
          // request without a probe. No authorization survives a key rotation.
          const binding = await authorizePublicKey({...peer,...request});
          if (current() && binding && typeof binding === 'object') {
            identity = binding.principal;
            granted = identity != null && (!('allow' in binding) || binding.allow === true) &&
              matches(ctx,request,binding.key);
          }
        } else {
          const result = await authenticate(challenge
            ? {...peer,method,prompt:challenge.prompt}
            : {...peer,method,password:ctx.password});
          if (result === true || result?.allow === true) {
            identity = result === true ? undefined : result.principal;
            granted = true;
          }
        }
      } catch { /* Fail closed without logging credentials or provider errors. */ }
      if (challenge && !challenge.finish()) granted = false;
      ctx.off('abort',abort);
      if (!current()) return;
      pending = undefined;
      if (!granted) return ctx.reject(methods);
      // For an unsigned offer ssh2 sends PK_OK. Only a completed decision
      // can authorize a session, even if a provider emits ready too early.
      if (request && !request.signed) return ctx.accept();
      principal = identity;
      authenticated = true;
      ctx.accept();
    }

    link.listen(client,'ready',() => {
      if (!authenticated || socket.destroyed) return link.close();
      link.listen(client,'session',(accept,reject) => {
        if (channel) return reject();
        channel = accept();
        if (!channel) return link.close();
        link.listen(channel,'close',link.close);
        link.listen(channel,'env',(ok,no,{key,val}) => {
          if (!hints.has(key) || !printable(val)) return no?.();
          env[key] = val;
          ok?.();
        });
        link.listen(channel,'pty',(ok,no,pty) => {
          if (stream) return no?.();
          term = printable(pty.term) ? pty.term : '';
          link.resize(pty.cols,pty.rows);
          ok?.();
        });
        link.listen(channel,'window-change',(ok,no,{cols,rows}) => {
          link.resize(cols,rows);
          ok?.();
        });
        link.listen(channel,'exec',(_accept,no) => no?.());
        link.listen(channel,'subsystem',(_accept,no) => no?.());
        link.listen(channel,'shell',(open,no) => {
          if (stream) return no?.();
          stream = open();
          if (!stream) return link.close();
          clearTimeout(timer);
          stream.on('error',link.close);
          stream.once('close',() => stream.off('error',link.close));
          link.listen(stream,'close',link.close);
          link.listen(stream,'end',link.close);
          link.listen(stream,'drain',link.drain);
          link.listen(stream,'data',link.data);
          link.start(capsForTerm(term,env),principal);
          principal = undefined;
        });
      });
    });
  });
  server.injectSocket(socket);
}
