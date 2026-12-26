// The checks themselves. These run only in the worker process.
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import { statfs } from 'node:fs/promises';

const reasons = {
  ECONNREFUSED:'Connection refused', ECONNRESET:'Connection dropped', ENOTFOUND:'Name not found', EAI_AGAIN:'Name lookup failed',
  EHOSTUNREACH:'Host unreachable', ENETUNREACH:'Network unreachable', ENOENT:'Folder not found', EACCES:'Not allowed',
  CERT_HAS_EXPIRED:'Certificate expired', DEPTH_ZERO_SELF_SIGNED_CERT:'Certificate is self-signed',
  SELF_SIGNED_CERT_IN_CHAIN:'Certificate is self-signed', ERR_TLS_CERT_ALTNAME_INVALID:'Certificate is for another name',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE:'Certificate is not trusted', UNABLE_TO_GET_ISSUER_CERT_LOCALLY:'Certificate is not trusted',
};
const explain = error => reasons[error?.code ?? error?.errors?.[0]?.code] ?? 'Failed: ' + String(error?.code ?? 'unknown error');

// One deadline covers lookup, connection and response. The socket is always
// destroyed, so a slow target cannot leave work behind.
function timed(seconds, begin) {
  return new Promise(resolve => {
    const start = performance.now();
    let open;
    const finish = (status, detail) => {
      if (!timer) return;
      clearTimeout(timer);
      timer = undefined;
      open?.destroy();
      resolve({status, ms:Math.round(performance.now()-start), detail});
    };
    let timer = setTimeout(() => finish('down','No answer in ' + seconds + ' s'), seconds*1000);
    open = begin(finish, start);
    open.on('error', error => finish('down',explain(error)));
  });
}
const speed = (ms, slow) => ms > slow ? 'warn' : 'up';

const kinds = {
  web:c => timed(c.timeout, (finish, start) => {
    const client = c.target.startsWith('https:') ? https : http;
    return client.get(c.target,{agent:false,headers:{'User-Agent':'TAF-Lookout'}}, response => {
      const ms = Math.round(performance.now()-start), code = response.statusCode;
      if (code >= 400) return finish('down','HTTP ' + code);
      const good = () => finish(speed(ms,c.slow),'HTTP ' + code + (ms > c.slow ? ', slower than ' + c.slow + ' ms' : ''));
      if (!c.contains) return good();
      let text = '';
      response.setEncoding('utf8');
      response.on('data', chunk => {
        text += chunk;
        if (text.includes(c.contains)) good();
        else if (text.length > 262144) finish('down','Expected text is missing');
      });
      response.on('end', () => finish('down','Expected text is missing'));
      response.on('error', error => finish('down',explain(error)));
    });
  }),
  port:c => timed(c.timeout, (finish, start) => {
    const socket = net.connect({host:c.host,port:c.port}, () => {
      const ms = performance.now()-start;
      finish(speed(ms,c.slow),'Port ' + c.port + ' is open');
    });
    return socket;
  }),
  cert:c => timed(c.timeout, finish => {
    const socket = tls.connect({host:c.host,port:c.port,servername:net.isIP(c.host) ? '' : c.host}, () => {
      const days = Math.floor((Date.parse(socket.getPeerCertificate().valid_to)-Date.now())/86400000);
      if (!Number.isFinite(days)) finish('down','No certificate');
      else finish(days < c.days ? 'warn' : 'up','Expires in ' + days + (days === 1 ? ' day' : ' days'));
    });
    return socket;
  }),
  async disk(c) {
    try {
      const s = await statfs(c.target), free = Math.floor(s.bavail/s.blocks*100);
      return {status:free < c.free ? 'warn' : 'up', ms:0, detail:free + '% free'};
    } catch (error) { return {status:'down', ms:0, detail:explain(error)}; }
  },
};

export async function probe(check) {
  return {id:check.id, ...await kinds[check.kind](check)};
}
