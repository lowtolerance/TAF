// The life of one page, whichever engine runs it: scripts in order, timers,
// drawing, and reports to the browser. Page code reaches only `ops` below, and
// every value crosses as text.
import {readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {createRaster} from './raster.js';

const read = name=>readFileSync(new URL(name,import.meta.url),'utf8');
// The parsers are ordinary modules out here and plain scripts in there.
const plain = (code,names)=>'(()=>{'+code.replace(/^import .*$/gm,'').replace(/^export \{.*\};?$/gm,'').replace(/^export (?=function|const|class)/gm,'')+'\nreturn {'+names+'}})()';

/** What the engine loads before it knows which page it is for. */
export const sources = ()=>({
  dom:'('+read('./dom.js').replace(/^(\/\/.*\n)+/,'').trim()+')',
  html:plain(read('../html.js'),'parseHTML'),
  css:plain(read('../css.js'),'split,compileSelector,matches,mediaMatches,parseDeclarations'),
});

const KINDS = new Set(['NumberFormat','DateTimeFormat','RelativeTimeFormat','ListFormat','PluralRules','Collator','DisplayNames']), METHODS = new Set(['format','formatToParts','select','compare','of','resolvedOptions']);
const zone = new Map();
function format([kind,locale,options,method,args]) {
  const key = JSON.stringify([kind,locale,options]);
  let f = zone.get(key);
  if (!f) {
    const make = l=>new Intl[kind](l,options);
    try { f = make(locale ?? 'en-US'); } catch { try { f = make('en-US'); } catch { f = new Intl[kind]('en-US',kind === 'DisplayNames' ? {type:'language'} : undefined); } }
    if (zone.size > 200) zone.clear();
    zone.set(key,f);
  }
  return f[method](...args.map(a=>a?.date !== undefined ? new Date(a.date) : a));
}

/**
 * link: {tell(op,value), ask(op,value), askNow?(op,value), onMessage(fn), exit()}
 * engine: see quick.js and fast.js
 */
export async function runPage({engine,link,boot,source,limits}) {
  const {tell} = link, timers = new Map(), pictures = new Map(), maps = {imports:{},scopes:{}};
  let rest = 0, spent = 0, over = false, drew = false, cookies = boot.cookie ?? '';

  const raster = createRaster({image:url=>{
    const known = pictures.get(url);
    if (known) return known.data ? known : undefined;
    return undefined;
  }});
  const parts = u=>({href:u.href,protocol:u.protocol,host:u.host,hostname:u.hostname,port:u.port,pathname:u.pathname,search:u.search,hash:u.hash,username:u.username,password:u.password,origin:u.origin});
  // A form is sent with the values on screen, so those go out first.
  const after = [];
  const ops = {
    now:()=>Math.round(performance.now()*10)/10,
    random:n=>[...randomBytes(Math.max(0,Math.min(65536,n|0)))],
    url([href,base,key,value]) {
      let u;
      try { u = new URL(href,base ?? undefined); if (key === 'href') u = new URL(value); else if (key && key !== 'origin') u[key] = value; } catch { return null; }
      return parts(u);
    },
    intl(v) { if (!KINDS.has(v[0]) || !METHODS.has(v[3])) return null; try { return format(v); } catch { return String(v[4]?.[0] ?? ''); } },
    timer([id,ms]) {
      if (timers.size > 5000) return;
      // Work done now is paid back as rest, so a busy page gets half a thread at most.
      timers.set(id,setTimeout(()=>{ timers.delete(id); turn('timer',id); },Math.min(2**31-1,Math.max(ms,rest))));
    },
    cookie(v) {
      if (link.askNow) return v === null ? link.askNow('cookie',null) : void tell('cookie',v);
      if (v === null) return cookies;
      // Good enough until the browser confirms what it kept.
      const [pair] = String(v).split(';'), at = pair.indexOf('='), name = pair.slice(0,at).trim(), gone = /max-age=(0|-)|expires=[^;]*19[67]\d/i.test(v), kept = cookies.split('; ').filter(c=>c && !c.startsWith(name+'='));
      if (at > 0) cookies = [...kept,...(gone ? [] : [name+'='+pair.slice(at+1).trim()])].join('; ');
      tell('cookie',v);
    },
    fetchNow:v=>link.askNow ? link.askNow('fetchNow',v) : {error:'Synchronous requests are not available in fast mode.'},
    drew() { drew = true; show(); },
    draw(list) { raster.run(list); drew = true; show(); },
    png:id=>raster.png(id),
    submit(v) { after.push(v); show(); },
    image({id,url,cors}) {
      const done = v=>turn('imaged',v.data ? {id,width:v.width,height:v.height,url:key} : {id,error:true}), key = (cors ? 'cors ' : '')+url, known = pictures.get(key);
      if (known) { setTimeout(()=>done(known),0); return; }
      link.ask('image',{url,cors}).then(v=>{
        const p = v?.bytes ? {data:v.bytes,width:v.width,height:v.height,cols:v.cols,rows:v.rows,clean:v.clean} : {};
        if (pictures.size > 300) pictures.delete(pictures.keys().next().value);
        pictures.set(key,p);
        done(p);
      });
    },
  };
  for (const op of ['fetch','cancel','storage','go','here','move','say','log','scroll','ws','events']) ops[op] = v=>void tell(op,v);

  const host = (op,value)=>{
    if (!Object.hasOwn(ops,op)) return;
    const out = ops[op](JSON.parse(value));
    return out === undefined ? undefined : JSON.stringify(out);
  };
  // Pixels are the one thing too large for text. The page lends its buffer.
  const bytes = (op,value,buffer)=>{
    const [id,x,y,w,h,part] = JSON.parse(value);
    if (![x,y,w,h].every(Number.isInteger) || w < 1 || h < 1 || w*h*4 > buffer.length) return false;
    if (op === 'read') return raster.read(id,x,y,w,h,buffer);
    if (op === 'write') { raster.write(id,x,y,w,h,buffer,part ?? undefined); drew = true; show(); return true; }
    return false;
  };

  const failure = text=>{ tell('log',['error',String(text).slice(0,2000)]); if (/out of memory/i.test(text)) stop('This page ran out of memory, so its scripts were stopped.'); };
  function stop(reason) { if (over) return; over = true; tell('stopped',reason); setTimeout(()=>link.exit(),30); }
  // Every entry into the engine goes through here, with a clock running.
  function guarded(work,ms = limits.turnMs) {
    if (over) return;
    const began = performance.now();
    let out;
    try { out = work(ms); }
    catch (error) {
      if (error?.slow) tell('log',['error','A script ran for too long and was stopped.']);
      else {
        // Page errors come back as values. Anything thrown here is the engine
        // itself, and its memory can no longer be trusted.
        tell('log',['error',String(error?.stack ?? error).slice(0,1500)]);
        stop('This page crashed its script engine, so its scripts were stopped.');
      }
    }
    const took = performance.now()-began;
    spent += took;
    rest = Math.min(2000,took > 8 ? took : 0);
    if (spent > limits.totalMs) stop('This page used too much computer time, so its scripts were stopped.');
    return out;
  }
  const enter = (name,value)=>{
    const out = guarded(ms=>engine.enter(name,JSON.stringify(value ?? null),ms));
    return out === undefined ? undefined : JSON.parse(out);
  };

  let sending;
  const placed = new Set();
  function show(now) {
    if (sending) { if (!now) return; clearTimeout(sending); }
    const send = ()=>{
      sending = undefined;
      const s = enter('snapshot');
      if (s) {
        placed.clear();
        for (const id of s.canvases ?? []) placed.add(id);
        delete s.canvases;
        tell('page',s);
      }
      for (const v of after.splice(0)) tell('submit',v);
      if (drew) { drew = false; const list = enter('drawn'); if (list?.length) raster.run(list); drew = false; }
      for (const {bytes:data,...frame} of raster.frames(id=>placed.has(id))) tell('canvas',{...frame,bytes:data});
    };
    if (now) send(); else sending = setTimeout(send,limits.frameMs);
  }

  function resolveModule(base,name) {
    let url;
    if (/^(\.{0,2}\/|[a-z][a-z0-9+.-]*:)/i.test(name)) try { url = new URL(name,/^https?:/.test(base) ? base : boot.url).href; } catch { /* fall through */ }
    const table = [...Object.entries(maps.scopes).filter(([scope])=>base.startsWith(scope)).map(([,m])=>m),maps.imports];
    for (const map of table) for (const key of [name,url]) {
      if (key === undefined) continue;
      if (map[key]) return map[key];
      const prefix = Object.keys(map).filter(k=>k.endsWith('/') && key.startsWith(k)).sort((a,b)=>b.length-a.length)[0];
      if (prefix) return new URL(key.slice(prefix.length),map[prefix]).href;
    }
    if (!url) throw new Error('Cannot find module '+name);
    return url;
  }
  const meta = (code,url)=>code.includes('import.meta') ? code.replace(/\bimport\.meta\.url\b/g,()=>JSON.stringify(url)).replace(/\bimport\.meta\.resolve\b/g,'(s=>new URL(s,'+JSON.stringify(url)+').href)') : code;
  const module = (got,name)=>{
    if (!got || got.error) throw new Error('Could not load '+name);
    return /json/.test(got.type) ? 'export default '+got.code : meta(got.code,name);
  };

  guarded(()=>engine.boot({boot,host,bytes,onError:failure,resolve:resolveModule,poke:()=>turn('timer',-1),
    load:async name=>module(await link.ask('script',{url:name}),name),loadNow:link.askNow && (name=>module(link.askNow('script',{url:name}),name))}),10000);

  let opened = false, phase = 0, busy = false;
  const later = [];
  function turn(name,value) { const out = enter(name,value); if (opened) runScripts(); show(); return out; }
  async function evaluate(job,code) {
    const module = job.kind === 'module', where = job.url ?? (module ? job.base+(job.base.includes('#') ? '' : '#inline-'+job.id) : job.base);
    enter('begin',module ? 0 : job.id);
    let ok = false;
    if (module) ok = await engine.module(meta(code,job.url ?? job.base),where,limits.scriptMs,guarded); else ok = guarded(ms=>engine.script(code,where,ms),limits.scriptMs) === true;
    enter('end',{id:job.id,ok});
  }
  async function perform(job) {
    if (job.kind === 'importmap') {
      try { const m = JSON.parse(job.code), abs = (o = {})=>Object.fromEntries(Object.entries(o).filter(([,v])=>typeof v === 'string').map(([k,v])=>[/^\.{0,2}\//.test(k) ? new URL(k,job.base).href : k,new URL(v,job.base).href])); Object.assign(maps.imports,abs(m.imports)); for (const [k,v] of Object.entries(m.scopes ?? {})) maps.scopes[new URL(k,job.base).href] = abs(v); } catch (error) { failure('Import map: '+error.message); }
      return;
    }
    if (await link.ask('allow',{url:job.url,nonce:job.nonce,code:job.code,kind:job.kind}) !== true) { failure('The page\'s own security policy blocked a script'+(job.url ? ' from '+job.url : '')+'.'); if (job.url) enter('end',{id:job.id,ok:false}); return; }
    if (job.code !== undefined) return evaluate(job,job.code);
    const got = await link.ask('script',{url:job.url});
    if (!got || got.error) { failure('Could not load '+job.url); enter('end',{id:job.id,ok:false}); return; }
    return evaluate(job,got.code);
  }
  async function runScripts() {
    if (busy || over) return;
    busy = true;
    try { for (let n = 0, job; n < 400 && !over && (job = enter('next')); n++) if (job.defer && phase === 0) later.push(job); else { await perform(job); show(); } }
    finally { busy = false; }
  }

  link.onMessage(({name,value,ask})=>{
    if (over) return;
    if (name === 'cookies') { cookies = String(value); return; }
    const out = turn(name,value);
    if (name === 'line') tell('heard',value.id);
    if (ask) { show(true); tell('answer',{ask,value:out}); }
  });

  enter('open',{source});
  await runScripts();
  show(true);
  phase = 1;
  for (const job of later) { await perform(job); await runScripts(); }
  enter('phase','interactive');
  opened = true;
  await runScripts();
  show(true);
  setTimeout(()=>{ turn('phase','complete'); tell('ready'); },0);
}
