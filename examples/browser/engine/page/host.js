// The browser's side of a running page. It owns the worker, answers its requests
// under the page's own permissions and turns its reports into ordinary nodes.
import {createHash} from 'node:crypto';
import {MessageChannel,Worker} from 'node:worker_threads';
import {decodeText} from '../net.js';
import {element} from '../html.js';

/** Read the script rules out of a Content-Security-Policy. */
export function scriptPolicy(texts,page) {
  const rules = [];
  for (const text of texts) for (const policy of String(text ?? '').split(',')) {
    const found = {};
    for (const part of policy.split(';')) { const [name,...values] = part.trim().split(/\s+/); if (name && !(name.toLowerCase() in found)) found[name.toLowerCase()] = values; }
    const list = found['script-src-elem'] ?? found['script-src'] ?? found['default-src'];
    if (list || 'sandbox' in found) rules.push({list:list ?? ['*',"'unsafe-inline'"],sandboxed:'sandbox' in found && !found.sandbox.includes('allow-scripts')});
  }
  const own = new URL(page), keyword = (l,k)=>l.some(v=>v.toLowerCase() === "'"+k+"'");
  const strict = l=>l.some(v=>/^'(nonce-|sha(256|384|512)-)/i.test(v));
  function covers(source,url) {
    if (source === "'self'") return url.origin === own.origin;
    if (source === '*') return /^https?:$/.test(url.protocol);
    if (/^[a-z][a-z0-9+.-]*:$/i.test(source)) return url.protocol === source.toLowerCase() || (source === 'http:' && url.protocol === 'https:');
    const m = /^(?:([a-z][a-z0-9+.-]*):\/\/)?(\*|(?:\*\.)?[^:/]+)(?::(\d+|\*))?(\/.*)?$/i.exec(source);
    if (!m || source[0] === "'") return false;
    const [,scheme,host,port,path] = m, name = host.toLowerCase();
    if (scheme ? url.protocol !== scheme.toLowerCase()+':' && !(scheme === 'http' && url.protocol === 'https:') : url.protocol !== own.protocol && url.protocol !== 'https:') return false;
    if (name !== '*' && !(name.startsWith('*.') ? url.hostname.endsWith(name.slice(1)) : url.hostname === name)) return false;
    if (port !== '*' && port !== undefined ? url.port !== port && !(url.port === '' && port === (url.protocol === 'https:' ? '443' : '80')) : port === undefined && url.port !== '') return false;
    return !path || (path.endsWith('/') ? url.pathname.startsWith(path) : url.pathname === path);
  }
  return {
    /** Whether onclick="..." attributes and inline scripts may run without a nonce. */
    inline:rules.every(r=>!r.sandboxed && keyword(r.list,'unsafe-inline') && !strict(r.list)),
    allows({url,nonce,code}) {
      return rules.every(({list,sandboxed})=>{
        if (sandboxed) return false;
        if (nonce && list.includes("'nonce-"+nonce+"'")) return true;
        if (url === undefined) {
          if (keyword(list,'unsafe-inline') && !strict(list)) return true;
          return list.some(v=>{ const m = /^'(sha256|sha384|sha512)-(.+)'$/i.exec(v); return m && createHash(m[1].toLowerCase()).update(code).digest('base64') === m[2].replace(/-/g,'+').replace(/_/g,'/'); });
        }
        // Scripts loaded by a trusted script are trusted too. The page asked for that.
        if (keyword(list,'strict-dynamic')) return nonce === undefined;
        const at = new URL(url);
        return list.some(v=>covers(v,at));
      });
    },
  };
}

const FORBIDDEN = /^(accept-charset|accept-encoding|access-control-.*|connection|content-length|cookie2?|date|dnt|expect|host|keep-alive|origin|referer|te|trailer|transfer-encoding|upgrade|via|proxy-.*|sec-.*|user-agent)$/i;
const SIMPLE = /^(accept|accept-language|content-language|content-type)$/i;
const token = s=>/^[\w!#$%&'*+.^`|~-]+$/.test(s);

/**
 * Start a page's scripts. Callbacks:
 *   onPage({head, body, root, title, focus, sheets})   the page changed
 *   onGo(request)      it wants to be somewhere else
 *   onEvent(name, v)   say, here, move, submit, scroll, storage, stopped, ready, log
 */
export function runPage({net,page,source,policy,viewport,agent,local,session,shows,limits = {},onPage,onGo,onEvent}) {
  const bell = new Int32Array(new SharedArrayBuffer(4)), {port1:line,port2:far} = new MessageChannel();
  const origin = new URL(page.url).origin, life = new AbortController(), requests = new Map(), waiting = new Map(), sources = new Map(), known = new Map();
  let serial = 0, dead = false, count = 0;
  const worker = new Worker(new URL('./worker.js',import.meta.url),{
    workerData:{bell,line:far,source,boot:{url:page.url,viewport,agent,local,session,shows,inline:policy.inline},limits:{memory:128*1024*1024,turnMs:3000,scriptMs:8000,totalMs:120000,frameMs:60,...limits}},
    transferList:[far],// A deep stack lets the engine's own limit trip first, as an ordinary error.
    resourceLimits:{maxOldGenerationSizeMb:192,stackSizeMb:32},execArgv:[],env:{},stdout:true,stderr:true,
  });
  worker.unref(); line.unref();
  const send = m=>{ if (!dead) worker.postMessage(m); };
  // The engine stops itself. This is for the day that it does not.
  let heard = Date.now(), asking = 0;
  const watch = setInterval(()=>{ if (waiting.size && !asking && Date.now()-heard > 20000) stop('This page stopped responding, so its scripts were stopped.'); },2000);
  watch.unref();

  function stop(reason) {
    if (dead) return;
    dead = true;
    clearInterval(watch);
    life.abort();
    for (const w of waiting.values()) w(undefined);
    waiting.clear();
    line.close();
    worker.terminate();
    if (reason) onEvent('stopped',reason);
  }

  function load(url,options = {}) {
    if (++count > 3000) return Promise.reject(new Error('Too many requests'));
    return net.load(url,{signal:life.signal,from:new URL(page.url),...options});
  }
  function script(url) {
    if (!sources.has(url)) sources.set(url,(async ()=>{
      try {
        const u = new URL(url);
        if (new URL(page.url).protocol === 'https:' && u.protocol === 'http:') u.protocol = 'https:';
        if (!/^(https?|data):$/.test(u.protocol) && !(page.trusted && u.protocol === new URL(page.url).protocol)) return {error:'Not allowed'};
        const r = await load(u,{accept:'*/*',limit:6e6});
        if (r.status >= 400 || r.truncated || /^(image|video|audio)\/|text\/html/.test(r.type)) return {error:'Not a script'};
        return {code:decodeText(r.data,r.type || 'text/javascript;charset=utf-8'),type:r.type};
      } catch (error) { return {error:error.message}; }
    })());
    return sources.get(url);
  }

  // fetch() and XMLHttpRequest, under the rules every browser has: a page reads
  // its own site freely and another site only if that site agrees.
  async function request(v,signal) {
    const url = new URL(v.url);
    if (new URL(page.url).protocol === 'https:' && url.protocol === 'http:') url.protocol = 'https:';
    if (url.protocol === 'data:') { const r = await net.load(url,{signal}); return answer(r,false); }
    if (!/^https?:$/.test(url.protocol)) throw new Error('Not allowed');
    const same = url.origin === origin, method = String(v.method).toUpperCase(), headers = {};
    if (!token(method) || /^(CONNECT|TRACE|TRACK)$/.test(method)) throw new Error('Method not allowed');
    for (const [k,value] of v.headers ?? []) if (token(k) && !FORBIDDEN.test(k) && !/[\r\n\0]/.test(value)) headers[k] = String(value);
    const credentials = v.credentials === 'include' || (v.credentials !== 'omit' && same);
    if (!same && v.mode === 'same-origin') throw new Error('Not the same site');
    const opaque = !same && v.mode === 'no-cors';
    if (opaque && !/^(GET|HEAD|POST)$/.test(method)) throw new Error('Method not allowed');
    const plainType = /^(application\/x-www-form-urlencoded|multipart\/form-data|text\/plain)/i;
    if (opaque) for (const k of Object.keys(headers)) if (!SIMPLE.test(k) || (/^content-type$/i.test(k) && !plainType.test(headers[k]))) delete headers[k];
    const special = Object.entries(headers).filter(([k,value])=>!SIMPLE.test(k) || (/^content-type$/i.test(k) && !plainType.test(value))).map(([k])=>k.toLowerCase());
    const agreed = h=>{ const who = h['access-control-allow-origin']; return credentials ? who === origin && h['access-control-allow-credentials'] === 'true' : who === '*' || who === origin; };
    if (!same && !opaque && (special.length || !/^(GET|HEAD|POST)$/.test(method))) {
      const ok = await load(url,{signal,method:'OPTIONS',headers:{'access-control-request-method':method,...(special.length ? {'access-control-request-headers':special.sort().join(',')} : {}),origin},credentials:false,redirect:false,accept:'*/*'});
      const list = n=>(ok.headers?.[n] ?? '').toLowerCase().split(/\s*,\s*/), methods = list('access-control-allow-methods'), names = list('access-control-allow-headers');
      if (ok.status >= 300 || !agreed(ok.headers ?? {}) || !(methods.includes(method.toLowerCase()) || (methods.includes('*') && !credentials) || /^(GET|HEAD|POST)$/.test(method)) || !special.every(k=>names.includes(k) || (names.includes('*') && !credentials && k !== 'authorization')))
        throw new Error(url.host+' does not allow this request from '+origin);
    }
    if (!same || !/^(GET|HEAD)$/.test(method)) headers.origin = origin;
    const r = await load(url,{signal,method,headers,body:/^(GET|HEAD)$/.test(method) ? undefined : v.body,credentials,accept:headers.accept ?? headers.Accept ?? '*/*',limit:8e6,timeoutMs:30000});
    if (!opaque && r.url.origin !== origin && !agreed(r.headers ?? {})) throw new Error(r.url.host+' does not share this with '+origin);
    return answer(r,opaque);
  }
  function answer(r,opaque) {
    if (opaque) return {status:0,url:'',headers:[],text:'',opaque:true};
    const cross = r.url.origin !== origin && r.url.protocol !== 'data:', shown = String(r.headers?.['access-control-expose-headers'] ?? '').toLowerCase().split(/\s*,\s*/);
    const headers = Object.entries(r.headers ?? {'content-type':r.type}).filter(([k])=>!/^set-cookie2?$|^content-(encoding|length)$/.test(k) && (!cross || shown.includes(k) || shown.includes('*') || /^(cache-control|content-language|content-type|expires|last-modified|pragma)$/.test(k))).map(([k,v])=>[k,[v].flat().join(', ')]);
    const words = /^(text\/|application\/(json|javascript|xml|.*\+(json|xml)|x-www-form-urlencoded|graphql))/.test(r.type) || !r.type;
    return {status:r.status,url:r.url.href,redirected:!!r.redirected,headers,...(words ? {text:decodeText(r.data,r.type)} : {b64:r.data.toString('base64')})};
  }

  // Keep one object per node for as long as it lives, so focus, fields and the
  // reading position survive every change a script makes.
  function apply({tree,title,focus,sheets,typed}) {
    const seen = new Set(), fields = new Map();
    let head, body;
    function build(n,parent) {
      if (typeof n === 'string') return {text:n,parent};
      let node = known.get(n.i);
      if (!node || node.tag !== n.t) known.set(n.i,node = element(n.t));
      node.parent = parent;
      if (node.attrs.class !== n.a.class) node.classes = undefined;
      node.attrs = Object.assign(Object.create(null),n.a);
      node.id = n.i;
      node.acts = !!n.k;
      node.scope = n.h;
      node.hosts = n.H;
      seen.add(n.i);
      node.children = (n.c ?? []).map(c=>build(c,node));
      if (n.v !== undefined) fields.set(node,{value:n.v});
      if (n.x !== undefined) fields.set(node,{checked:n.x});
      if (n.s !== undefined && n.s >= 0) fields.set(node,{value:n.s});
      if (n.t === 'head') head ??= node; else if (n.t === 'body') body ??= node;
      return node;
    }
    if (!tree) return;
    const root = build(tree,null);
    for (const id of known.keys()) if (!seen.has(id)) known.delete(id);
    if (!head) { head = element('head',{},root); root.children.unshift(head); }
    if (!body) { body = element('body',{},root); root.children.push(body); }
    onPage({root,head,body,title,focus:focus && known.get(focus),sheets,fields,typed});
  }

  const answers = {
    script:v=>script(v.url),
    allow:v=>policy.allows(v),
    cookie:()=>net.cookies.readable(new URL(page.url)),
    fetchNow:async v=>{ try { return await request(v,life.signal); } catch (error) { return {error:error.message}; } },
  };
  worker.on('message',async ({op,value,ask})=>{
    if (dead) return;
    heard = Date.now();
    if (ask) {
      asking++;
      let out;
      try { out = Object.hasOwn(answers,op) ? await answers[op](value) : {error:'Unknown request'}; } catch (error) { out = {error:String(error?.message ?? error)}; }
      asking--;
      if (dead) return;
      line.postMessage({ask,value:out});
      Atomics.add(bell,0,1);
      Atomics.notify(bell,0);
      return;
    }
    switch (op) {
      case 'page': apply(value); break;
      case 'answer': waiting.get(value.ask)?.(value.value); waiting.delete(value.ask); break;
      case 'cookie': net.cookies.store(new URL(page.url),[String(value)],true); break;
      case 'fetch': {
        const {id} = value, stopper = new AbortController();
        if (requests.size > 200) { send({name:'fetched',value:{id,error:'Too many requests at once'}}); break; }
        requests.set(id,stopper);
        request(value,AbortSignal.any([life.signal,stopper.signal])).then(r=>send({name:'fetched',value:{id,...r}}),error=>send({name:'fetched',value:{id,error:'Failed to fetch: '+(error.detail ?? error.message)}})).finally(()=>requests.delete(id));
        break;
      }
      case 'cancel': requests.get(value)?.abort(); break;
      case 'go': onGo(value); break;
      case 'stopped': stop(value); break;
      default: onEvent(op,value);
    }
  });
  worker.on('error',error=>stop('This page\'s scripts stopped: '+String(error.message).slice(0,200)));
  worker.on('exit',()=>stop());

  // Fetch what the markup already names, so scripts do not queue behind each other.
  for (const url of page.scriptUrls ?? []) script(url);

  return {
    get alive() { return !dead; },
    get id() { return worker.threadId; },
    send:(name,value)=>send({name,value}),
    /** Wait for the page to finish handling something. Undefined if it is gone. */
    ask(name,value) {
      if (dead) return Promise.resolve(undefined);
      const id = ++serial;
      return new Promise(resolve=>{ waiting.set(id,resolve); heard = Date.now(); send({name,value,ask:id}); });
    },
    stop,
  };
}
