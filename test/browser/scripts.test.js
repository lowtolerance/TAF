import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {crc32,deflateSync} from 'node:zlib';
import {createNet} from '../../examples/browser/engine/net.js';
import {runPage,scriptPolicy} from '../../examples/browser/engine/page/host.js';
import {createEngines,fastAvailable} from '../../examples/browser/engine/page/engines.js';
import {createBrowser} from '../../examples/browser/browser.js';

// A 3 by 3 picture of one color.
const dot = (()=>{ const chunk = (type,data)=>{ const b = Buffer.alloc(12+data.length); b.writeUInt32BE(data.length); b.write(type,4,'latin1'); data.copy(b,8); b.writeUInt32BE(crc32(b.subarray(4,8+data.length)),8+data.length); return b; }, head = Buffer.from([0,0,0,3,0,0,0,3,8,2,0,0,0]), row = [0,10,20,30,10,20,30,10,20,30]; return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',head),chunk('IDAT',deflateSync(Buffer.from([...row,...row,...row]))),chunk('IEND',Buffer.alloc(0))]); })();

async function serve(t,routes) {
  const seen = [];
  const server = http.createServer((q,r)=>{
    let body = '';
    q.on('data',d=>body += d).on('end',()=>{
      seen.push({method:q.method,url:q.url,headers:q.headers,body});
      const route = routes[q.url.split('?')[0]];
      if (route === undefined) { r.statusCode = 404; r.end(); return; }
      if (typeof route === 'function') return route(q,r,body);
      r.setHeader('content-type',q.url.endsWith('.js') ? 'text/javascript' : 'text/html');
      r.end(route);
    });
  }).listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{ server.closeAllConnections(); server.close(); });
  return {seen,base:'http://127.0.0.1:'+server.address().port};
}
const ENGINES = fastAvailable() ? ['sealed','fast'] : ['sealed'];
const words = n=>n.text ?? n.children.map(words).join('');

// Run markup as a page and collect what its scripts print.
async function run(t,source,{url = 'http://127.0.0.1:9/',net = createNet({allowPrivate:true}),until = l=>l.includes('done'),limits,policy = [],kind,...more} = {}) {
  const engines = kind === 'fast' ? createEngines({kind,memory:limits?.memory}) : undefined;
  if (engines) t.after(()=>engines.close());
  const log = [], events = [], gone = [];
  let page;
  const finished = Promise.withResolvers(), timer = setTimeout(()=>finished.resolve('timeout'),15000);
  const handle = runPage({net,page:{url},source,policy:scriptPolicy(policy,url),viewport:{width:640,height:384},agent:'test',limits,engines,...more,
    onPage(p) { page = p; },onGo:v=>gone.push(v),
    onEvent(name,v) { if (name === 'log') { log.push(v[1]); if (until(log)) finished.resolve(); } else { events.push([name,v]); if (name === 'stopped') finished.resolve('stopped'); } }});
  t.after(()=>{ handle.stop(); net.close(); });
  const how = await finished.promise;
  clearTimeout(timer);
  await new Promise(r=>setTimeout(r,120));
  return {log,events,gone,handle,how,get page() { return page; }};
}

for (const kind of ENGINES) test('a script can build and change a page ('+kind+')',async t=>{
  const r = await run(t,`<title>a</title><div id=x class="one two"><p>old</p></div><template id=t><b>hi</b></template><script>
    const x = document.getElementById('x');
    x.innerHTML = '<ul>'+[1,2,3].map(n=>'<li data-n="'+n+'">item '+n+'</li>').join('')+'</ul>';
    x.querySelector('li:nth-child(2)').remove();
    x.append(document.querySelector('#t').content.cloneNode(true));
    x.classList.toggle('two'); x.style.color = 'red'; document.title = 'b';
    console.log([x.className,x.outerHTML,x.closest('body') === document.body,x.querySelector('li').dataset.n].join('|'));
    console.log([...document.querySelectorAll('li')].map(e=>e.textContent).join());
    console.log(new URL('../b?x=1#y','http://h.example/a/c/').href,new URLSearchParams({a:'1 2'}).toString(),atob(btoa('hey')),(1234.5).toLocaleString('de-DE'));
    console.log(JSON.stringify(structuredClone({a:[1,new Date(0)]})),typeof process,typeof require,typeof globalThis.host);
    console.log('done');</script>`,{kind});
  assert.match(r.log[0],/^one\|<div id="x" class="one" style="color: red;"><ul><li data-n="1">item 1<\/li><li data-n="3">item 3<\/li><\/ul><b>hi<\/b><\/div>\|true\|1$/);
  assert.equal(r.log[1],'item 1,item 3');
  assert.equal(r.log[2],'http://h.example/a/b?x=1#y a=1+2 hey 1.234,5');
  assert.match(r.log[3],/undefined undefined undefined$/);
  assert.equal(r.page.title,'b');
  assert.match(words(r.page.body),/item 1item 3hi/);
});

for (const kind of ENGINES) test('scripts run in document order, with modules and import maps last ('+kind+')',async t=>{
  const {base} = await serve(t,{'/a.js':'console.log("a")','/d.js':'console.log("defer",document.readyState)','/m.js':'import {v} from "lib"; import j from "./n.js"; console.log("module",v,j,import.meta.url.endsWith("/m.js"))','/lib.js':'export const v = 7','/n.js':'export default (await Promise.resolve(8))'});
  const r = await run(t,`<script type=importmap>{"imports":{"lib":"./lib.js"}}</script><script defer src=/d.js></script><script type=module src=/m.js></script><script src=/a.js></script><script>console.log('b',document.readyState,document.currentScript !== null);
    document.addEventListener('DOMContentLoaded',()=>console.log('ready')); addEventListener('load',()=>{ const s = document.createElement('script'); s.src = '/a.js'; s.onload = ()=>console.log('done'); document.head.append(s); })</script>`,{kind,url:base+'/'});
  assert.deepEqual(r.log,['a','b loading true','defer loading','module 7 8 true','ready','a','done']);
});

for (const kind of ENGINES) test('events travel, cancel and reach shadow trees and custom elements ('+kind+')',async t=>{
  const r = await run(t,`<div id=o><button id=b>go</button></div><x-tag name=Ann><i>slotted</i></x-tag><script>
    const seen = [];
    o.addEventListener('click',e=>seen.push('capture'),true); o.addEventListener('click',e=>seen.push('bubble '+e.target.id)); b.addEventListener('click',e=>{ seen.push('target'); },{once:true}); b.onclick = ()=>false;
    b.click(); b.click(); console.log(seen.join());
    customElements.define('x-tag',class extends HTMLElement { static observedAttributes = ['name']; #n = 0; constructor() { super(); this.attachShadow({mode:'open'}).innerHTML = '<p>Hello <slot></slot><span></span></p>'; } attributeChangedCallback(k,a,v) { this.shadowRoot.querySelector('span').textContent = v+(++this.#n); } connectedCallback() { console.log('connected'); } });
    document.querySelector('x-tag').setAttribute('name','Bo');
    new MutationObserver(l=>{ console.log(l.length,l[0].type); console.log('done'); }).observe(o,{childList:true}); o.append('x','y');</script>`,{kind});
  assert.equal(r.log[0],'capture,target,bubble b,capture,bubble b');
  assert.deepEqual(r.log.slice(1),['connected','2 childList','done']);
  assert.match(words(r.page.body),/Hello slottedBo2/);
});

for (const kind of ENGINES) test('the engine holds nothing of Node, however a page digs ('+kind+')',async t=>{
  const r = await run(t,`<script>
    const tries = [()=>process.env,()=>require('fs'),()=>console.log.constructor('return process')(),()=>fetch.constructor('return globalThis.process.mainModule')(),()=>(async()=>{}).constructor('return import("node:fs")')(),()=>globalThis.constructor.constructor('return process')(),()=>Error.prepareStackTrace((a,b)=>b)];
    for (const f of tries) { let out; try { out = f(); } catch (e) { out = 'threw'; } console.log(out === 'threw' || out === undefined || out instanceof Promise ? 'safe' : 'LEAK '+out); }
    import('node:fs').then(()=>console.log('LEAK'),()=>console.log('safe')).then(()=>import('file:///etc/passwd')).then(()=>console.log('LEAK'),()=>console.log('safe')).then(()=>console.log('done'))</script>`,{kind});
  assert.equal(r.log.at(-1),'done');
  assert.ok(r.log.filter(l=>l === 'safe').length === 9 && !r.log.some(l=>l.includes('LEAK')),r.log.join('\n'));
});

test('runaway pages are stopped and leave the browser responsive',async t=>{
  let ticks = 0;
  const pulse = setInterval(()=>ticks++,10);
  t.after(()=>clearInterval(pulse));
  const loop = await run(t,'<script>for(;;);</script><script>console.log("done")</script>',{limits:{scriptMs:300}});
  assert.equal(loop.log.at(-1),'done');
  assert.ok(ticks > 5);
  const heap = await run(t,'<script>const a=[];for(;;)a.push(new Array(1e5).fill(a.length+.5))</script>',{limits:{memory:32*1024*1024}});
  assert.equal(heap.how,'stopped');
  const busy = await run(t,'<script>setInterval(()=>{const e=Date.now()+80;while(Date.now()<e);},0)</script>',{limits:{totalMs:800}});
  assert.match(busy.events.find(e=>e[0] === 'stopped')[1],/too much computer time/);
  const deep = await run(t,'<script>function f(){return f()+1}try{f()}catch(e){console.log(e.message)}try{JSON.parse("[".repeat(1e5))}catch(e){}try{eval("(".repeat(1e5))}catch{}console.log("done")</script>');
  assert.equal(deep.log.at(-1),'done');
});

test('requests follow the rules between sites',async t=>{
  const other = await serve(t,{
    '/open':(q,r)=>{ r.writeHead(200,{'access-control-allow-origin':'*','content-type':'text/plain','x-hidden':'1'}); r.end('shared'); },
    '/shut':(q,r)=>r.end('private'),
    '/pre':(q,r)=>{ r.writeHead(q.method === 'OPTIONS' ? 204 : 200,{'access-control-allow-origin':q.headers.origin,'access-control-allow-headers':'x-a','access-control-allow-methods':'PUT'}); r.end('put'); }});
  const mine = await serve(t,{'/api':(q,r,body)=>{ r.writeHead(200,{'content-type':'application/json'}); r.end(JSON.stringify({got:body,type:q.headers['content-type'],cookie:q.headers.cookie,host:q.headers.host})); }});
  const net = createNet({allowPrivate:true});
  net.cookies.store(new URL(mine.base),['seen=1; Path=/','secret=2; HttpOnly; Path=/']);
  const r = await run(t,`<script>(async()=>{
    const j = await (await fetch('/api',{method:'POST',body:JSON.stringify({a:1}),headers:{'content-type':'application/json',Host:'evil',Cookie:'x=y'}})).json(); console.log(JSON.stringify(j));
    document.cookie = 'mine=3'; document.cookie = 'secret=9'; console.log(document.cookie);
    const get = async(u,o)=>{ try { const r = await fetch(u,o); return r.type+' '+r.headers.get('x-hidden')+' '+await r.text(); } catch (e) { return e.name; } };
    console.log(await get('${other.base}/open')); console.log(await get('${other.base}/shut')); console.log(await get('${other.base}/shut',{mode:'no-cors'}));
    console.log(await get('${other.base}/pre',{method:'PUT',headers:{'x-a':'1'}})); console.log(await get('${other.base}/pre',{method:'PUT',headers:{'x-b':'1'}})); console.log(await get('file:///etc/passwd'));
    const x = new XMLHttpRequest(); x.open('GET','/api',false); x.send(); console.log(x.status,JSON.parse(x.responseText).cookie);
    console.log('done'); })()</script>`,{url:mine.base+'/',net});
  const api = JSON.parse(r.log[0]);
  assert.equal(api.got,'{"a":1}');
  assert.equal(api.cookie,'seen=1; secret=2');
  assert.notEqual(api.host,'evil');
  assert.equal(r.log[1],'seen=1; mine=3');
  assert.deepEqual(r.log.slice(2,8),['basic null shared','TypeError','opaque null ','basic null put','TypeError','TypeError']);
  assert.equal(r.log[8],'200 seen=1; secret=2; mine=3');
});

test('a page\'s own security policy is respected',async t=>{
  const allow = (csp,job)=>scriptPolicy([csp],'https://a.example/').allows(job);
  assert.ok(allow(undefined,{code:'x'}));
  assert.ok(!allow("default-src 'self'",{code:'x'}));
  assert.ok(allow("script-src 'nonce-q'",{code:'x',nonce:'q'}));
  assert.ok(!allow("script-src 'nonce-q' 'unsafe-inline'",{code:'x'}));
  assert.ok(allow("script-src 'sha256-LXEWQrcmsEQBYnyp+6wy9chTD7GQPMTbAiWHF5IaSIE='",{code:'x'}));
  assert.ok(allow("script-src *.cdn.example/lib/",{url:'https://x.cdn.example/lib/a.js'}));
  assert.ok(!allow("script-src *.cdn.example/lib/",{url:'https://x.cdn.example/other.js'}));
  assert.ok(!allow("script-src 'self'",{url:'https://evil.example/a.js'}));
  assert.ok(!allow("sandbox",{code:'x'}));
  const r = await run(t,'<b onclick="console.log(1)">x</b><script>console.log("inline")</script><script nonce=k>document.querySelector("b").click();console.log("done")</script>',{policy:["script-src 'nonce-k'"]});
  assert.ok(!r.log.includes('inline') && !r.log.includes('1'));
});

async function browse(t,url,options = {}) {
  const b = createBrowser({allowPrivate:true,...options});
  t.after(()=>b.close());
  await b.newTab(url);
  const see = async(what,ms = 6000)=>{
    const end = Date.now()+ms;
    for (;;) {
      const l = b.layout(80,24), s = l ? l.rows.map(r=>r.ch.join('')).join('\n') : '';
      if (what.test(s)) return s;
      if (Date.now() > end) assert.fail('Never saw '+what+'\n'+s.trim()+'\n'+b.notice+'\n'+JSON.stringify(b.page?.console));
      await new Promise(r=>setTimeout(r,15));
    }
  };
  // Wait for the page's own scripts to make it clickable.
  const find = async(test,what = 'a target')=>{
    for (let n = 0; n < 400; n++) {
      const hit = b.layout(80,24)?.targets.find(t=>typeof test === 'string' ? words(t.node).includes(test) : test(t));
      if (hit && b.running) return hit;
      await new Promise(r=>setTimeout(r,15));
    }
    assert.fail('Never found '+(typeof test === 'string' ? test : what));
  };
  return {b,see,find};
}

test('clicks, typing, history and storage in a running page',async t=>{
  const {base,seen} = await serve(t,{'/':`<title>App</title><style>.off{display:none}</style><p id=out>start</p><span id=s>press me</span><div class=off>secret</div><form action=/go><input id=i name=q><button>Send</button></form><a href=/next>next</a>
    <script>const show = v=>{ out.textContent = v; }; s.onclick = ()=>{ localStorage.n = +(localStorage.n ?? 0)+1; show('pressed '+localStorage.n+' '+getComputedStyle(document.querySelector('.off')).display); };
    i.addEventListener('input',()=>show('typed '+i.value)); document.querySelector('form').onsubmit = e=>{ if (i.value === 'stop') { e.preventDefault(); show('held'); i.value = ''; } };
    document.querySelector('a').onclick = e=>{ e.preventDefault(); history.pushState({p:1},'','/inside'); show('inside '+location.pathname); }; onpopstate = ()=>show('popped '+location.pathname);</script>`,'/go':'<p>sent','/inside':'<p>server'});
  const {b,see,find} = await browse(t,base+'/');
  await see(/press me/);
  await see(/start/);
  assert.equal((await find('press me')).kind,'act');
  await b.press((await find('press me')).node);
  await see(/pressed 1 none/);
  const field = (await find(t=>t.type === 'text')).node;
  b.type(field,'stop');
  await see(/typed stop/);
  await b.enter(field);
  await see(/held/);
  await b.press((await find('next')).node);
  await see(/inside \/inside/);
  assert.equal(b.page.url,base+'/inside');
  b.move(-1);
  await see(/popped \//);
  assert.ok(!seen.some(s=>s.url === '/inside' || s.url === '/next'));
  b.type(field,'fine');
  await see(/typed fine/);
  await b.enter(field);
  await see(/sent/);
  assert.equal(seen.at(-1).url,'/go?q=fine');
  await b.move(-1);
  await see(/press me/);
  await b.press((await find('press me')).node);
  await see(/pressed 2/);
});

test('a running page cannot take over the browser',async t=>{
  const {base,seen} = await serve(t,{
    '/':'<p>trap<script>history.pushState(0,"","/ok");let n=0;try{history.pushState(0,"","http://evil.example/")}catch(e){n=e.name}document.title=n;open("/popup");location="about:bookmarks?remove=0";location="board:erase";location="javascript:1"</script>',
    '/spin':(q,r)=>{ r.setHeader('content-type','text/html'); r.end('<p>spin<script>location.href="/spin?"+Math.random()</script>'); }});
  const called = [];
  const {b,see} = await browse(t,base+'/',{schemes:{async board(u) { called.push(u.href); return {body:'x'}; }}});
  await see(/trap/);
  await new Promise(r=>setTimeout(r,400));
  assert.equal(b.tabs.length,1);
  assert.equal(b.page.title,'SecurityError');
  assert.ok(!seen.some(s=>s.url === '/popup'));
  assert.equal(b.page.url,base+'/ok');
  assert.deepEqual(called,[]);
  b.open(base+'/spin');
  const end = Date.now()+8000;
  while (!/keeps sending/.test(b.notice) && Date.now() < end) { b.layout(80,24); await new Promise(r=>setTimeout(r,20)); }
  assert.match(b.notice,/keeps sending/);
  assert.ok(seen.filter(s=>s.url.startsWith('/spin')).length < 15);
});

test('scripts can be turned off',async t=>{
  const {base} = await serve(t,{'/':'<p id=p>plain</p><noscript>fallback</noscript><script>p.textContent="changed"</script>'});
  const off = await browse(t,base+'/',{scripts:false});
  await off.see(/plain[^]*fallback/);
  const on = await browse(t,base+'/');
  assert.doesNotMatch(await on.see(/changed/),/fallback/);
  await on.b.toggleScripts();
  await on.see(/plain/);
});

test('the fast engine is a dead end for a page that gets out of its context',{skip:!fastAvailable()},async t=>{
  const {base,seen} = await serve(t,{'/':'x','/leak':'x'});
  const r = await run(t,`<script>(async()=>{
    // Known ways out of a Node context: borrow a constructor from the other side.
    const outside = [];
    try { outside.push(import('nope:x').constructor.constructor); } catch {}
    try { const p = import('nope:y'); p.catch(()=>{}); outside.push(Object.getPrototypeOf(Object.getPrototypeOf(p)).constructor,p.then.constructor); } catch {}
    try { await import('nope:z'); } catch (e) { outside.push(e.constructor.constructor); }
    try { Error.prepareStackTrace = (e,frames)=>frames; const f = new Error().stack; for (const x of f) { outside.push(x.getThis?.()?.constructor?.constructor,x.getFunction?.()?.constructor); } } catch {}
    let broke = 0;
    for (const F of new Set(outside.filter(f=>typeof f === 'function'))) for (const code of ['return process','return globalThis.process','return import("node:fs")','return fetch']) { try { const v = await F(code)(); if (v && v !== globalThis.fetch) broke++; } catch {} }
    console.log('broke '+broke); console.log('done');
  })()</script>`,{kind:'fast',url:base+'/'});
  assert.deepEqual(r.log.slice(-2),['broke 0','done']);
  assert.ok(!seen.some(s=>s.url === '/leak'));
  const loop = await run(t,'<script>for(;;);</script><script>console.log("done")</script>',{kind:'fast',limits:{scriptMs:300}});
  assert.equal(loop.log.at(-1),'done');
  const heap = await run(t,'<script>const a=[];for(;;)a.push(new Array(1e5).fill(a.length+.5))</script>',{kind:'fast',limits:{memory:96*1024*1024,scriptMs:15000}});
  assert.equal(heap.how,'stopped');
});

for (const kind of ENGINES) test('sockets and event streams ('+kind+')',async t=>{
  const {WebSocketServer} = await import('ws');
  const {base,seen} = await serve(t,{'/feed':(q,r)=>{ r.writeHead(200,{'content-type':'text/event-stream'}); r.write('retry: 500\nid: 7\ndata: one\n'); setTimeout(()=>r.write('data: two\n\nevent: tick\ndata: three\n\n'),20); }});
  const server = new WebSocketServer({host:'127.0.0.1',port:0,handleProtocols:s=>[...s][1] ?? [...s][0] ?? false});
  await once(server,'listening');
  t.after(()=>{ for (const c of server.clients) c.terminate(); server.close(); });
  let origin;
  server.on('connection',(s,q)=>{ origin = q.headers.origin; s.on('message',(d,binary)=>{ if (String(d) === 'bye') s.close(4001,'later'); else s.send(d,{binary}); }); s.ping(); });
  const r = await run(t,`<script>const s = new WebSocket('ws://127.0.0.1:${server.address().port}/chat',['a','b']); s.binaryType = 'arraybuffer';
    s.onopen = ()=>{ console.log('open',s.readyState,s.protocol); s.send('héllo'); };
    s.onmessage = e=>{ if (typeof e.data === 'string') { console.log(e.data.length > 100 ? e.data.length : e.data); if (e.data.length < 100) s.send('x'.repeat(200000)); else s.send(new Uint8Array([1,0,255])); } else { console.log([...new Uint8Array(e.data)].join()); s.send('bye'); } };
    s.onclose = e=>{ console.log('close',e.code,e.reason,e.wasClean);
      const f = new EventSource('/feed'); f.onmessage = e=>console.log(e.data.replace('\\n','+'),e.lastEventId); f.addEventListener('tick',e=>{ console.log('tick',e.data); f.close();
        const bad = new WebSocket('ws://127.0.0.1:22/'); bad.onclose = e=>{ console.log('refused',e.code); console.log('done'); }; }); };</script>`,{url:base+'/',kind});
  assert.deepEqual(r.log,['open 1 b','héllo','200000','1,0,255','close 4001 later true','one+two 7','tick three','refused 1006','done']);
  assert.equal(origin,base);
  // The same rule that guards pages guards sockets.
  const guarded = createNet(), shut = Promise.withResolvers();
  t.after(()=>guarded.close());
  guarded.socket('ws://127.0.0.1:'+server.address().port,{origin:'http://a.example',from:new URL('http://a.example'),onOpen:()=>shut.resolve('open'),onMessage() {},onClose:v=>shut.resolve(v.code)});
  assert.equal(await shut.promise,1006);
  assert.ok(seen.some(s=>s.url === '/feed'));
});

for (const kind of ENGINES) test('canvas drawing reaches the page and pixels can be read back ('+kind+')',async t=>{
  const other = await serve(t,{'/p.png':(q,r)=>{ r.setHeader('content-type','image/png'); r.end(dot); }}), mine = await serve(t,{'/p.png':(q,r)=>{ r.setHeader('content-type','image/png'); r.end(dot); }});
  const frames = [], {createDecoder} = await import('../../examples/browser/engine/decoder.js'), decoder = createDecoder();
  t.after(()=>decoder.close());
  const r = await run(t,`<canvas id=c width=40 height=20></canvas><script>(async()=>{
    const x = c.getContext('2d'), at = (a,b)=>[...x.getImageData(a,b,1,1).data].join();
    x.fillStyle = 'red'; x.fillRect(0,0,20,20); x.fillStyle = 'rgba(0,0,255,.5)'; x.fillRect(10,0,20,20); console.log(at(5,5),at(15,5),at(25,5),at(35,5));
    x.save(); x.translate(30,0); x.beginPath(); x.moveTo(0,0); x.lineTo(10,0); x.lineTo(10,20); x.lineTo(0,20); x.closePath(); x.restore(); x.fillStyle = '#0f0'; x.fill(); console.log(at(35,10),x.isPointInPath(35,10));
    x.clearRect(0,0,40,20); const g = x.createLinearGradient(0,0,40,0); g.addColorStop(0,'#000'); g.addColorStop(1,'#fff'); x.fillStyle = g; x.fillRect(0,0,40,20); const v = +at(20,10).split(',')[0]; console.log(v > 118 && v < 138);
    const d = x.createImageData(2,2); d.data.fill(200); x.putImageData(d,3,3); console.log(at(4,4),at(3,3) === at(4,4));
    x.globalCompositeOperation = 'destination-out'; x.beginPath(); x.arc(20,10,5,0,Math.PI*2); x.fillStyle = '#000'; x.fill(); console.log(at(20,10)); x.globalCompositeOperation = 'source-over';
    const load = (u,cors)=>new Promise((y,n)=>{ const i = new Image(); if (cors) i.crossOrigin = ''; i.onload = ()=>y(i); i.onerror = ()=>n(new Error('no picture')); i.src = u; });
    const i = await load('/p.png'); x.drawImage(i,0,0,10,10); console.log(i.width,at(5,5),c.toDataURL().slice(0,22)); x.fillStyle = '#fff'; x.fillText('Hi there',20,12);
    await load('${other.base}/p.png',true).catch(e=>console.log(e.message)); const o = await load('${other.base}/p.png'); const k = document.createElement('canvas').getContext('2d'); k.drawImage(o,0,0); try { k.getImageData(0,0,1,1); console.log('LEAK'); } catch (e) { console.log(e.name); } x.drawImage(k.canvas,0,0,1,1); try { c.toDataURL(); console.log('LEAK'); } catch (e) { console.log(e.name); }
    console.log('done'); })()</script>`,{url:mine.base+'/',kind,decode:(b,w)=>decoder.decode(b,w),onCanvas:(id,f)=>frames.push(f)});
  assert.deepEqual(r.log.slice(0,5),['255,0,0,255 127,0,128,255 0,0,255,127 0,0,0,0','0,255,0,255 true','true','200,200,200,200 true','0,0,0,0'].map((v,i)=>i ? v : r.log[0]));
  assert.match(r.log[0],/^255,0,0,255 12[678],0,12[789],255 0,0,255,12[678] 0,0,0,0$/);
  assert.match(r.log[5],/^3 10,20,30,255 data:image\/png;base64,$/);
  assert.deepEqual(r.log.slice(6),['no picture','SecurityError','SecurityError','done']);
  const last = frames.at(-1);
  assert.deepEqual([last.width,last.height,last.words.map(w=>w.text)],[40,20,['Hi there']]);
});

test('a canvas game animates on screen and takes the keyboard',async t=>{
  const {base} = await serve(t,{'/':`<canvas id=c width=320 height=160></canvas><script>const x = c.getContext('2d'); let n = 0, held = '';
    addEventListener('keydown',e=>{ held = e.code+e.keyCode; }); addEventListener('keyup',e=>{ held = 'up'+e.key; }); c.addEventListener('click',e=>{ held = 'at'+e.offsetX+','+e.offsetY; });
    (function f() { x.fillStyle = '#003'; x.fillRect(0,0,320,160); x.fillStyle = '#fff'; x.fillText('frame '+(n++ > 5 ? 'many' : 'few')+' '+held,10,20); requestAnimationFrame(f); })()</script>`});
  const {b,see,find} = await browse(t,base+'/');
  await see(/frame many/);
  const target = await find(t=>t.kind === 'canvas');
  assert.ok(target.rects[0].w >= 38);
  const layout = b.page.laid;
  b.hold(target.node,{name:'left'});
  await see(/ArrowLeft37/);
  await see(/upArrowLeft/);
  await b.press(target.node,{at:{fx:.5,fy:.25}});
  await see(/at160,40/);
  // Frames repaint in place. The page around them is not laid out again.
  assert.equal(b.page.laid,layout);
});
