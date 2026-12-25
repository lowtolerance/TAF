// One host-owned socket, one SSH session channel, one interactive shell.
// ssh2, parsed or in-memory host keys and all admission policy come from the host.
import { capsForTerm } from '../term/caps.js';
import { connection, deadline, finishSocket } from './contract.js';

const methods = ['password','keyboard-interactive'];
const hints = new Set(['LANG','LC_ALL','COLORTERM']);
const printable = value => typeof value === 'string' && /^[ -~]{1,128}$/.test(value);

export function sshTransport(socket, {Server, hostKeys, authenticate, setupMs = 15000}, onConnect) {
  deadline(setupMs,60000);
  const server = new Server({hostKeys, keepaliveInterval:30000, keepaliveCountMax:2});
  // Bound the entire setup, including a peer that never sends a banner.
  const timer = setTimeout(() => socket.destroy(),setupMs);
  socket.once('close',() => clearTimeout(timer));
  server.on('connection',(client,info) => {
    let stream, channel, principal, pending;
    let term = '', attempts = 0;
    const env = Object.create(null);
    const link = connection({
      kind:'ssh', remote:info.ip, secure:true, onConnect,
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
    link.listen(client,'authentication',async ctx => {
      if (++attempts > 6) return link.close();
      if (!authenticate || !methods.includes(ctx.method) || ctx.username.length > 256 ||
          (ctx.method === 'password' && ctx.password.length > 4096)) {
        return ctx.reject(methods);
      }
      const attempt = new AbortController();
      pending = attempt;
      const abort = () => attempt.abort();
      ctx.once('abort',abort);
      let result;
      try {
        result = await authenticate({
          method:ctx.method, username:ctx.username, password:ctx.password,
          remote:info.ip, signal:attempt.signal,
        });
      } catch { /* Fail closed without logging credentials or provider errors. */ }
      ctx.off('abort',abort);
      if (attempt.signal.aborted || link.transport.closed || socket.destroyed || pending !== attempt) return;
      pending = undefined;
      if (result !== true && result?.allow !== true) return ctx.reject(methods);
      principal = result.principal;
      ctx.accept();
    });

    link.listen(client,'ready',() => {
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
