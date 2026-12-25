// One page, one thread, one sealed engine. Page code runs inside WebAssembly with
// its own memory and can only call the few operations below. Node's own objects
// never cross over: every value goes in and out as JSON text.
import {readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {parentPort as port,receiveMessageOnPort,workerData} from 'node:worker_threads';
import {loadQuickJS} from '../vendor/quickjs.mjs';

const {bell,line,boot,source,limits} = workerData;
const read = name=>readFileSync(new URL(name,import.meta.url),'utf8');
// The parsers are ordinary modules here and plain scripts in there.
const plain = (code,names)=>'(()=>{'+code.replace(/^import .*$/gm,'').replace(/^export \{.*\};?$/gm,'').replace(/^export (?=function|const|class)/gm,'')+'\nreturn {'+names+'}})()';

// Ask the browser and wait. Used for modules and synchronous requests, where a
// script expects to be stopped until the answer is there.
let asked = 0;
function ask(op,value,ms = 20000) {
  const turn = Atomics.load(bell,0);
  port.postMessage({op,value,ask:++asked});
  const end = Date.now()+ms;
  for (;;) {
    const got = receiveMessageOnPort(line)?.message;
    if (got?.ask === asked) return got.value;
    if (got) continue;
    const left = end-Date.now();
    if (left <= 0) return {error:'No answer'};
    Atomics.wait(bell,0,turn,left > 500 ? 500 : left);
  }
}
const tell = (op,value)=>port.postMessage({op,value});

const quick = await loadQuickJS(), runtime = quick.newRuntime();
runtime.setMemoryLimit(limits.memory);
runtime.setMaxStackSize(800*1024);
let deadline = Infinity, spent = 0, crashed = false;
runtime.setInterruptHandler(()=>performance.now() > deadline);
const vm = runtime.newContext();

const maps = {imports:{},scopes:{}};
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
runtime.setModuleLoader(name=>{
  const got = ask('script',{url:name});
  if (got.error) return {error:new Error('Could not load '+name)};
  return /json/.test(got.type) ? 'export default '+got.code : meta(got.code,name);
},(base,name)=>{ try { return resolveModule(base,name); } catch (error) { return {error}; } });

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
const KINDS = new Set(['NumberFormat','DateTimeFormat','RelativeTimeFormat','ListFormat','PluralRules','Collator','DisplayNames']), METHODS = new Set(['format','formatToParts','select','compare','of','resolvedOptions']);
const timers = new Map();
const parts = u=>({href:u.href,protocol:u.protocol,host:u.host,hostname:u.hostname,port:u.port,pathname:u.pathname,search:u.search,hash:u.hash,username:u.username,password:u.password,origin:u.origin});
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
    const t = setTimeout(()=>{ timers.delete(id); turn('timer',id); },Math.min(2**31-1,Math.max(ms,rest)));
    timers.set(id,t);
  },
  cookie:v=>v === null ? ask('cookie',null) : void tell('cookie',v),
  fetchNow:v=>ask('fetchNow',v),
};
// A form is sent with the values on screen, so those go out first.
const after = [];
ops.submit = v=>{ after.push(v); show(); };
for (const op of ['fetch','cancel','storage','go','here','move','say','log','scroll']) ops[op] = v=>void tell(op,v);
let rest = 0;

const host = vm.newFunction('host',(name,value)=>{
  const op = vm.getString(name);
  if (!Object.hasOwn(ops,op)) return vm.undefined;
  const out = ops[op](JSON.parse(vm.getString(value)));
  return out === undefined ? vm.undefined : vm.newString(JSON.stringify(out));
});

function message(error) {
  try { const e = vm.dump(error); return typeof e === 'object' && e ? (e.name ?? 'Error')+': '+(e.message ?? '')+(e.stack ? '\n'+e.stack : '') : String(e); } catch { return 'Unknown error'; }
}
// Every entry into the engine goes through here, with a clock running.
function guarded(work,ms = limits.turnMs) {
  if (crashed) return true;
  const began = performance.now();
  deadline = began+ms;
  try {
    const failed = work();
    const jobs = runtime.executePendingJobs(20000);
    if (jobs.error) { failure(message(jobs.error)); jobs.error.dispose(); }
    return failed;
  } catch (error) {
    // Page errors come back as values. Anything thrown here is the engine itself,
    // and its memory can no longer be trusted.
    tell('log',['error',String(error?.stack ?? error).slice(0,1500)]);
    tell('stopped','This page crashed its script engine, so its scripts were stopped.');
    setTimeout(()=>process.exit(),50);
    crashed = true;
    return true;
  }
  finally {
    const took = performance.now()-began;
    if (took >= ms) tell('log',['error','A script ran for too long and was stopped.']);
    spent += took;
    rest = Math.min(2000,took > 8 ? took : 0);
    deadline = Infinity;
    if (spent > limits.totalMs) { tell('stopped','This page used too much computer time, so its scripts were stopped.'); process.exit(); }
  }
}
const failure = text=>{ tell('log',['error',text.slice(0,2000)]); if (/out of memory/i.test(text)) { tell('stopped','This page ran out of memory, so its scripts were stopped.'); process.exit(); } };

let entry, watchPromise;
guarded(()=>{
  const code = '('+read('./dom.js').replace(/^(\/\/.*\n)+/,'').trim()+')';
  const make = vm.unwrapResult(vm.evalCode(code,'carrier:dom')), json = vm.newString(JSON.stringify(boot));
  const parse = vm.unwrapResult(vm.evalCode('JSON.parse')), settings = vm.unwrapResult(vm.callFunction(parse,vm.undefined,json));
  const html = vm.unwrapResult(vm.evalCode(plain(read('../html.js'),'parseHTML'),'carrier:html'));
  const css = vm.unwrapResult(vm.evalCode(plain(read('../css.js'),'split,compileSelector,matches,mediaMatches,parseDeclarations'),'carrier:css'));
  watchPromise = vm.unwrapResult(vm.evalCode('(then=>p=>{ then.call(p,undefined,e=>console.error(e instanceof Error ? e.name+": "+e.message+"\\n"+e.stack : String(e))); })(Promise.prototype.then)'));
  entry = vm.unwrapResult(vm.callFunction(make,vm.undefined,html,css,host,settings));
},10000);

function enter(name,value) {
  if (crashed) return;
  const a = vm.newString(name), b = vm.newString(JSON.stringify(value ?? null));
  let out;
  guarded(()=>{
    const result = vm.callFunction(entry,vm.undefined,a,b);
    if (result.error) { failure(message(result.error)); result.error.dispose(); return true; }
    if (vm.typeof(result.value) === 'string') out = JSON.parse(vm.getString(result.value));
    result.value.dispose();
  });
  a.dispose(); b.dispose();
  return out;
}

let sending;
function show(now) {
  if (sending) { if (!now) return; clearTimeout(sending); }
  const send = ()=>{ sending = undefined; const s = enter('snapshot'); if (s) tell('page',s); for (const v of after.splice(0)) tell('submit',v); };
  if (now) send(); else sending = setTimeout(send,limits.frameMs);
}
let busy = false;
const later = [];
function turn(name,value) { const out = enter(name,value); if (opened) runScripts(); show(); return out; }

function evaluate(job,code) {
  if (crashed) return;
  const kind = job.kind === 'module' ? 'module' : 'global', where = job.url ?? (kind === 'module' ? job.base+(job.base.includes('#') ? '' : '#inline-'+job.id) : job.base);
  enter('begin',job.kind === 'module' ? 0 : job.id);
  let ok = true;
  guarded(()=>{
    const result = vm.evalCode(kind === 'module' ? meta(code,job.url ?? job.base) : code,where,{type:kind});
    if (result.error) { ok = false; failure(message(result.error)); result.error.dispose(); return true; }
    // A module answers with a promise. Say so if it fails.
    if (kind === 'module') {
      vm.callFunction(watchPromise,vm.undefined,result.value).dispose();
    }
    result.value.dispose();
  },limits.scriptMs);
  enter('end',{id:job.id,ok});
}
function perform(job) {
  if (job.kind === 'importmap') {
    try { const m = JSON.parse(job.code), abs = (o = {})=>Object.fromEntries(Object.entries(o).filter(([,v])=>typeof v === 'string').map(([k,v])=>[/^\.{0,2}\//.test(k) ? new URL(k,job.base).href : k,new URL(v,job.base).href])); Object.assign(maps.imports,abs(m.imports)); for (const [k,v] of Object.entries(m.scopes ?? {})) maps.scopes[new URL(k,job.base).href] = abs(v); } catch (error) { failure('Import map: '+error.message); }
    return;
  }
  const allowed = ask('allow',{url:job.url,nonce:job.nonce,code:job.code,kind:job.kind});
  if (allowed !== true) { failure('The page\'s own security policy blocked a script'+(job.url ? ' from '+job.url : '')+'.'); if (job.url) enter('end',{id:job.id,ok:false}); return; }
  if (job.code !== undefined) { evaluate(job,job.code); return; }
  const got = ask('script',{url:job.url});
  if (got.error) { failure('Could not load '+job.url); enter('end',{id:job.id,ok:false}); return; }
  evaluate(job,got.code);
}
let opened = false, phase = 0;
function runScripts() {
  if (busy) return;
  busy = true;
  try { for (let n = 0, job; n < 400 && (job = enter('next')); n++) if (job.defer && phase === 0) later.push(job); else perform(job); }
  finally { busy = false; }
}

port.on('message',({name,value,ask:id})=>{
  const out = turn(name,value);
  if (id) { show(true); tell('answer',{ask:id,value:out}); }
});

enter('open',{source});
runScripts();
show(true);
phase = 1;
for (const job of later) { perform(job); runScripts(); }
enter('phase','interactive');
opened = true;
runScripts();
show(true);
setTimeout(()=>{ turn('phase','complete'); tell('ready'); },0);
