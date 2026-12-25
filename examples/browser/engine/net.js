// Every request a page causes goes through here. A board runs this on its own
// machine for its callers, so a page must never reach the board's own network.
// Addresses are checked after DNS, on the socket that is actually used.
import http from 'node:http';
import https from 'node:https';
import {lookup} from 'node:dns';
import {BlockList,isIP} from 'node:net';
import {promisify} from 'node:util';
import {brotliDecompress,gunzip,inflate,inflateRaw} from 'node:zlib';
import {frames,handshake} from './socket.js';
import {gopher,gemini,finger} from './smallnet.js';

const unpack = {gzip:promisify(gunzip),'x-gzip':promisify(gunzip),br:promisify(brotliDecompress)};
const inflateAny = async (data,options)=>promisify(inflate)(data,options).catch(()=>promisify(inflateRaw)(data,options));

const blocked = new BlockList();
for (const [net,bits] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],
  ['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4]]) blocked.addSubnet(net,bits,'ipv4');
// Only global unicast is public in IPv6. Tunnels can carry a private IPv4 address.
const global6 = new BlockList(), tunnel6 = new BlockList();
global6.addSubnet('2000::',3,'ipv6');
for (const [net,bits] of [['2001::',23],['2001:db8::',32],['2002::',16],['3fff::',20]]) tunnel6.addSubnet(net,bits,'ipv6');

export function isPublicAddress(address) {
  const kind = isIP(address);
  if (kind === 4) return !blocked.check(address,'ipv4');
  if (kind !== 6) return false;
  const plain = address.split('%')[0];
  return global6.check(plain,'ipv6') && !tunnel6.check(plain,'ipv6');
}

// Ports where an HTTP request could be mistaken for another protocol's commands.
const PORTS = new Set([0,1,7,9,11,13,15,17,19,20,21,22,23,25,37,42,43,53,69,77,79,87,95,101,102,103,104,109,110,111,113,115,117,119,123,135,137,139,143,161,179,389,427,465,512,513,514,515,526,530,531,532,540,548,554,556,563,587,601,636,989,990,993,995,1719,1720,1723,2049,3306,3389,3659,4045,4190,5060,5061,5432,5900,6000,6379,6566,6665,6666,6667,6668,6669,6679,6697,9200,10080,11211,27017]);

export class NetError extends Error {
  constructor(title,detail) { super(title); this.name = 'NetError'; this.detail = detail; }
}

/** Two names share a site when they end in the same registrable-looking domain. */
export function sameSite(a,b) {
  const site = host=>{
    if (isIP(host.replace(/^\[|\]$/g,''))) return host;
    const p = host.split('.');
    const short = p.length > 2 && p.at(-1).length === 2 && /^(co|com|org|net|ac|gov|edu|ne|or|go)$/.test(p.at(-2));
    return p.slice(short ? -3 : -2).join('.');
  };
  return a.protocol === b.protocol && site(a.hostname) === site(b.hostname);
}

/** Cookies for one browser, in memory. Third parties never set or receive any. */
export function createCookies() {
  const jar = new Map();
  const key = c=>c.domain+'\n'+c.path+'\n'+c.name;
  return {
    get size() { return jar.size; },
    clear() { jar.clear(); },
    store(url,headers,script = false) {
      for (const line of [headers].flat().filter(Boolean)) {
        if (line.length > 4096) continue;
        const [pair,...rest] = line.split(';'), eq = pair.indexOf('=');
        if (eq < 1) continue;
        const c = {name:pair.slice(0,eq).trim(),value:pair.slice(eq+1).trim(),domain:url.hostname,host:true,path:url.pathname.replace(/\/[^/]*$/,'') || '/',secure:false,expires:Infinity};
        if (/[\x00-\x1f\x7f]/.test(c.name+c.value)) continue;
        if (/;\s*httponly\s*(;|$)/i.test(line)) { if (script) continue; c.secret = true; }
        let bad = false;
        for (const item of rest) {
          const at = item.indexOf('='), name = (at < 0 ? item : item.slice(0,at)).trim().toLowerCase(), value = at < 0 ? '' : item.slice(at+1).trim();
          if (name === 'secure') c.secure = true;
          else if (name === 'path' && value[0] === '/') c.path = value;
          else if (name === 'max-age' && /^-?\d+$/.test(value)) c.expires = Date.now()+value*1000;
          else if (name === 'expires' && c.expires === Infinity) { const t = Date.parse(value); if (!Number.isNaN(t)) c.expires = t; }
          else if (name === 'domain' && value) {
            const d = value.replace(/^\./,'').toLowerCase();
            // Refuse a cookie for a whole suffix, such as .com or .co.uk.
            const wide = !d.includes('.') || !sameSite(new URL('http://'+url.hostname),new URL('http://x.'+d)) || !sameSite(new URL('http://a.'+d),new URL('http://b.'+d));
            if (wide && d === url.hostname) continue;
            if (wide || isIP(url.hostname) || !('.'+url.hostname).endsWith('.'+d)) bad = true;
            else { c.domain = d; c.host = false; }
          }
        }
        if (bad || (c.secure && url.protocol !== 'https:')) continue;
        // A script can neither read nor replace a cookie the server kept to itself.
        if (script && jar.get(key(c))?.secret) continue;
        jar.delete(key(c));
        if (c.expires > Date.now()) jar.set(key(c),c);
        while (jar.size > 600) jar.delete(jar.keys().next().value);
      }
    },
    readable(url) { return this.header(url,true); },
    header(url,script = false) {
      const out = [];
      for (const [k,c] of jar) {
        if (c.expires <= Date.now()) { jar.delete(k); continue; }
        const host = c.host ? url.hostname === c.domain : url.hostname === c.domain || url.hostname.endsWith('.'+c.domain);
        const path = url.pathname === c.path || url.pathname.startsWith(c.path.endsWith('/') ? c.path : c.path+'/');
        if (script && c.secret) continue;
        if (host && path && (!c.secure || url.protocol === 'https:')) out.push(c);
      }
      return out.sort((a,b)=>b.path.length-a.path.length).map(c=>c.name+'='+c.value).join('; ').slice(0,8192);
    },
  };
}

function explain(error,url) {
  const code = error.code ?? '';
  const text = {
    ENOTFOUND:['No such address','There is no server named '+url.hostname+'. Check the spelling.'],
    EAI_AGAIN:['Name lookup failed','The network could not look up '+url.hostname+'. Try again in a moment.'],
    ECONNREFUSED:['Connection refused',url.host+' is up but is not accepting connections.'],
    ECONNRESET:['Connection dropped',url.host+' closed the connection before answering.'],
    ETIMEDOUT:['No answer',url.host+' took too long to answer.'],
    EHOSTUNREACH:['Host unreachable','No route to '+url.host+'.'],ENETUNREACH:['Network unreachable','No route to '+url.host+'.'],
    CERT_HAS_EXPIRED:['Certificate expired','The security certificate of '+url.hostname+' is out of date, so the page was not loaded.'],
  }[code];
  if (text) return new NetError(...text);
  if (/CERT|SELF_SIGNED|ALTNAME|UNABLE_TO/.test(code)) return new NetError('Connection not secure',url.hostname+' could not prove its identity ('+code+'), so the page was not loaded.');
  return new NetError('Could not load the page',String(error.message).slice(0,200));
}

/**
 * options.allowPrivate   let pages reach loopback and local addresses. Only for
 *                        a person running the browser on their own computer.
 * options.schemes        {name: async (url,{signal}) => ({type,body})}. A host can
 *                        serve its own pages, such as nightline://boards
 */
export function createNet({allowPrivate = false,schemes = {},maxBytes = 8*1024*1024,timeoutMs = 20000,agentName = 'Carrier/0.1 (textmode; TAF)',cookies = createCookies(),language = 'en'} = {}) {
  const agents = {'http:':new http.Agent({keepAlive:true,maxSockets:6,timeout:15000}),'https:':new https.Agent({keepAlive:true,maxSockets:6,timeout:15000})};
  const certificates = new Map();
  const permitted = address=>allowPrivate || isPublicAddress(address);
  const refuse = host=>new NetError('Address not allowed',host+' points at a private network. Pages cannot open addresses on the machine that hosts this browser.');

  // Passed to every socket, so a name cannot answer differently the second time.
  function guardedLookup(host,options,done) {
    lookup(host,{...options,all:true},(error,list)=>{
      if (error) return done(error);
      const ok = list.filter(a=>permitted(a.address));
      if (!ok.length) return done(Object.assign(refuse(host),{code:'EPRIVATE'}));
      if (options.all) done(null,ok); else done(null,ok[0].address,ok[0].family);
    });
  }
  function checkHost(url) {
    const host = url.hostname.replace(/^\[|\]$/g,'');
    if (isIP(host) && !permitted(host)) throw refuse(host);
    if (!host) throw new NetError('Incomplete address','That address has no server name.');
  }

  function once(url,{method,body,headers,signal,limit,onProgress}) {
    return new Promise((resolve,reject)=>{
      const secure = url.protocol === 'https:', port = +(url.port || (secure ? 443 : 80));
      if (PORTS.has(port)) return reject(new NetError('Port not allowed','Port '+port+' is reserved for another service.'));
      const request = (secure ? https : http).request(url,{method,headers,agent:agents[url.protocol],lookup:guardedLookup,signal,maxHeaderSize:65536},response=>{
        const chunks = [];
        let size = 0;
        const total = +response.headers['content-length'] || 0;
        const finish = truncated=>resolve({status:response.statusCode,headers:response.headers,data:Buffer.concat(chunks),truncated});
        response.on('data',chunk=>{
          size += chunk.length;
          chunks.push(chunk);
          onProgress?.(size,total);
          // Keep what arrived. A very long page is still worth reading.
          if (size > limit) { finish(true); response.destroy(); }
        });
        response.on('end',()=>finish(false));
        response.on('error',reject);
        response.on('close',()=>{ if (!response.complete) reject(Object.assign(new Error('Connection closed early'),{code:'ECONNRESET'})); });
      });
      request.on('error',reject);
      request.end(body);
    });
  }

  async function web(first,{method = 'GET',body,contentType,signal,accept,from,top = false,limit,onProgress,headers:extra = {},credentials = true,redirect = true}) {
    let url = first;
    const page = from ?? first;
    for (let hop = 0; hop <= 10; hop++) {
      checkHost(url);
      // Cookies belong to the page a person opened, wherever it redirects.
      const own = credentials && (top || sameSite(url,page)), headers = {
        'User-Agent':agentName,Accept:accept ?? 'text/html,application/xhtml+xml,text/plain;q=0.9,image/png,image/jpeg,image/gif;q=0.8,*/*;q=0.5',
        'Accept-Language':language,'Accept-Encoding':'gzip, deflate, br',...extra,
      };
      // A redirect to another site must not carry what was meant for this one.
      if (url.origin !== first.origin) for (const k of Object.keys(headers)) if (/^authorization$/i.test(k)) delete headers[k];
      if (own) { const cookie = cookies.header(url); if (cookie) headers.Cookie = cookie; }
      if (body !== undefined) { if (contentType) headers['Content-Type'] = contentType; headers['Content-Length'] = Buffer.byteLength(body); if (!headers.origin) headers.Origin = page.origin; }
      const response = await once(url,{method,body,headers,signal,limit,onProgress});
      if (own) cookies.store(url,response.headers['set-cookie']);
      const location = response.headers.location;
      if (redirect && [301,302,303,307,308].includes(response.status) && location) {
        let next;
        try { next = new URL(location,url); } catch { throw new NetError('Bad redirect',url.host+' sent the browser to an address that makes no sense.'); }
        if (!/^https?:$/.test(next.protocol)) throw new NetError('Redirect not followed',url.host+' tried to open '+next.protocol+' instead of a web page.');
        if (!next.hash) next.hash = url.hash;
        if (response.status === 303 || (method === 'POST' && response.status < 303)) { method = 'GET'; body = undefined; }
        url = next;
        continue;
      }
      let {data} = response;
      const encoding = (response.headers['content-encoding'] ?? '').toLowerCase().trim();
      if (encoding && encoding !== 'identity' && data.length) {
        const options = {maxOutputLength:limit*4,finishFlush:2};
        const how = encoding === 'deflate' ? inflateAny : unpack[encoding];
        if (!how) throw new NetError('Unknown compression',url.host+' answered in '+encoding+', which this browser cannot read.');
        try { data = await how(data,encoding === 'br' ? {maxOutputLength:limit*4,flush:2,finishFlush:2} : options); }
        catch (error) { throw new NetError('Damaged response',error.code === 'ERR_BUFFER_TOO_LARGE' ? 'The page is too large to open.' : 'The page could not be decompressed.'); }
      }
      return {url,status:response.status,type:response.headers['content-type'] ?? '',disposition:response.headers['content-disposition'] ?? '',headers:response.headers,redirected:hop > 0,data,truncated:response.truncated};
    }
    throw new NetError('Too many redirects',first.host+' keeps sending the browser in circles.');
  }

  return {
    cookies,
    /** Resolves to {url,status,type,data,truncated}. Rejects with a NetError a person can read. */
    async load(address,options = {}) {
      const url = address instanceof URL ? address : new URL(address);
      const timer = AbortSignal.timeout(options.timeoutMs ?? timeoutMs);
      const signal = options.signal ? AbortSignal.any([options.signal,timer]) : timer;
      const limit = options.limit ?? maxBytes, name = url.protocol.slice(0,-1);
      try {
        // Abort even if a scheme handler ignores the signal.
        const stop = new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
        stop.catch(()=>{});
        if (Object.hasOwn(schemes,name)) {
          const answer = await Promise.race([schemes[name](url,{signal,method:options.method ?? 'GET',body:options.body}),stop]);
          return {url:answer.url ? new URL(answer.url,url) : url,status:answer.status ?? 200,type:answer.type ?? 'text/html; charset=utf-8',disposition:'',data:Buffer.from(answer.body ?? ''),truncated:false,trusted:true};
        }
        if (name === 'data') return dataURL(url,limit);
        if (name === 'http' || name === 'https') return await Promise.race([web(url,{...options,signal,limit}),stop]);
        const small = {gopher,gemini,finger}[name];
        if (small) { checkHost(url); return await Promise.race([small(url,{signal,limit,lookup:guardedLookup,certificates,checkHost,NetError}),stop]); }
        throw new NetError('Cannot open '+name+': addresses','This browser reads web, Gopher, Gemini and Finger pages.');
      } catch (error) {
        if (options.signal?.aborted) throw options.signal.reason;
        if (error instanceof NetError) throw error;
        if (error.name === 'TimeoutError' || timer.aborted) throw new NetError('No answer',(url.host || name)+' took too long to answer.');
        throw explain(error,url);
      }
    },
    /**
     * Open a WebSocket for a page. Same address rules, and the server is told
     * which site is asking. Callbacks: onOpen(protocol), onMessage(data), onClose.
     */
    socket(address,{origin,protocols = [],from,signal,onOpen,onMessage,onClose}) {
      let line, ended = false;
      const end = v=>{ if (ended) return; ended = true; onClose(v); };
      const lost = ()=>end({code:1006,reason:'',clean:false});
      try {
        const url = new URL(address);
        url.protocol = {'ws:':'http:','wss:':'https:'}[url.protocol] ?? url.protocol;
        checkHost(url);
        const secure = url.protocol === 'https:';
        if (PORTS.has(+(url.port || (secure ? 443 : 80)))) throw new NetError('Port not allowed','');
        const {key,answer} = handshake(), headers = {Connection:'Upgrade',Upgrade:'websocket','Sec-WebSocket-Version':'13','Sec-WebSocket-Key':key,'User-Agent':agentName,Origin:origin};
        if (protocols.length) headers['Sec-WebSocket-Protocol'] = protocols.join(', ');
        const cookie = sameSite(url,from) && cookies.header(url);
        if (cookie) headers.Cookie = cookie;
        const request = (secure ? https : http).request(url,{headers,lookup:guardedLookup,signal,agent:false,timeout:15000});
        request.on('upgrade',(r,socket,head)=>{
          const chosen = r.headers['sec-websocket-protocol'] ?? '';
          if (r.statusCode !== 101 || r.headers['sec-websocket-accept'] !== answer || (chosen && !protocols.includes(chosen)) || r.headers['sec-websocket-extensions']) { socket.destroy(); lost(); return; }
          cookies.store(url,r.headers['set-cookie']);
          socket.setTimeout(0);
          line = frames(socket,head,{onMessage,onClose:end});
          onOpen(chosen);
        });
        request.on('response',r=>{ r.resume(); lost(); });
        request.on('timeout',()=>request.destroy(new Error('No answer')));
        request.on('error',lost);
        request.end();
        return {send:d=>line?.send(d),close:(c,w)=>{ if (line) line.close(c,w); else { request.destroy(); lost(); } },destroy() { if (line) line.destroy(); else request.destroy(); },pause:()=>line?.pause(),resume:()=>line?.resume()};
      } catch { setImmediate(lost); return {send() {},close() {},destroy() {},pause() {},resume() {}}; }
    },
    /** A response that keeps coming, for server-sent events. */
    stream(address,{from,signal,headers:extra = {},credentials = true,onHead,onData,onEnd}) {
      let over = false;
      const end = ()=>{ if (!over) { over = true; onEnd(); } };
      try {
        const url = new URL(address);
        checkHost(url);
        const secure = url.protocol === 'https:';
        if (PORTS.has(+(url.port || (secure ? 443 : 80)))) throw new NetError('Port not allowed','');
        const headers = {'User-Agent':agentName,Accept:'text/event-stream','Cache-Control':'no-cache',...extra}, cookie = credentials && sameSite(url,from) && cookies.header(url);
        if (cookie) headers.Cookie = cookie;
        const request = (secure ? https : http).request(url,{headers,lookup:guardedLookup,signal,agent:false},r=>{
          if (onHead(r.statusCode,r.headers) === false) { r.destroy(); end(); return; }
          r.setEncoding('utf8');
          r.on('data',onData); r.on('end',end); r.on('error',end); r.on('close',end);
        });
        request.on('error',end);
        request.end();
      } catch { setImmediate(end); }
    },
    close() { agents['http:'].destroy(); agents['https:'].destroy(); },
  };
}

function dataURL(url,limit) {
  const m = /^data:([^,]*?)(;base64)?,([^]*)$/i.exec(url.href);
  if (!m || m[3].length > limit*1.4) throw new NetError('Bad data address','The embedded data could not be read.');
  let data;
  try { data = m[2] ? Buffer.from(decodeURIComponent(m[3]),'base64') : Buffer.from(decodeURIComponent(m[3])); }
  catch { throw new NetError('Bad data address','The embedded data could not be read.'); }
  return {url,status:200,type:m[1] || 'text/plain;charset=US-ASCII',disposition:'',data,truncated:false};
}

/** Text from bytes: byte order mark, then header, then <meta>, then a guess. */
export function decodeText(data,type = '',{html = false} = {}) {
  const make = label=>{ try { return new TextDecoder(label); } catch { return undefined; } };
  if (data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf) return new TextDecoder().decode(data);
  if ((data[0] === 0xff && data[1] === 0xfe) || (data[0] === 0xfe && data[1] === 0xff)) return new TextDecoder(data[0] === 0xff ? 'utf-16le' : 'utf-16be').decode(data);
  let label = /charset\s*=\s*["']?([\w:-]+)/i.exec(type)?.[1];
  if (!label && html) {
    label = /<meta[^>]+charset\s*=\s*["']?\s*([\w:-]+)/i.exec(data.toString('latin1',0,2048))?.[1];
    if (/^utf-?16/i.test(label ?? '')) label = 'utf-8';
  }
  const chosen = label && make(label);
  if (chosen) return chosen.decode(data);
  try { return new TextDecoder('utf-8',{fatal:true}).decode(data); }
  catch { return new TextDecoder('windows-1252').decode(data); }
}
