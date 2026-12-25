import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {createNet} from '../../examples/browser/engine/net.js';
import {runPage,scriptPolicy} from '../../examples/browser/engine/page/host.js';
import {createBrowser} from '../../examples/browser/browser.js';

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
const words = n=>n.text ?? n.children.map(words).join('');

// Run markup as a page and collect what its scripts print.
async function run(t,source,{url = 'http://127.0.0.1:9/',net = createNet({allowPrivate:true}),until = l=>l.includes('done'),limits,policy = [],...more} = {}) {
  const log = [], events = [], gone = [];
  let page;
  const finished = Promise.withResolvers(), timer = setTimeout(()=>finished.resolve('timeout'),15000);
  const handle = runPage({net,page:{url},source,policy:scriptPolicy(policy,url),viewport:{width:640,height:384},agent:'test',limits,...more,
    onPage(p) { page = p; },onGo:v=>gone.push(v),
    onEvent(name,v) { if (name === 'log') { log.push(v[1]); if (until(log)) finished.resolve(); } else { events.push([name,v]); if (name === 'stopped') finished.resolve('stopped'); } }});
  t.after(()=>{ handle.stop(); net.close(); });
  const how = await finished.promise;
  clearTimeout(timer);
  await new Promise(r=>setTimeout(r,120));
  return {log,events,gone,handle,how,get page() { return page; }};
}

test('a script can build and change a page',async t=>{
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
    console.log('done');</script>`);
  assert.match(r.log[0],/^one\|<div id="x" class="one" style="color: red;"><ul><li data-n="1">item 1<\/li><li data-n="3">item 3<\/li><\/ul><b>hi<\/b><\/div>\|true\|1$/);
  assert.equal(r.log[1],'item 1,item 3');
  assert.equal(r.log[2],'http://h.example/a/b?x=1#y a=1+2 hey 1.234,5');
  assert.match(r.log[3],/undefined undefined undefined$/);
  assert.equal(r.page.title,'b');
  assert.match(words(r.page.body),/item 1item 3hi/);
});

test('scripts run in document order, with modules and import maps last',async t=>{
  const {base} = await serve(t,{'/a.js':'console.log("a")','/d.js':'console.log("defer",document.readyState)','/m.js':'import {v} from "lib"; import j from "./n.js"; console.log("module",v,j,import.meta.url.endsWith("/m.js"))','/lib.js':'export const v = 7','/n.js':'export default (await Promise.resolve(8))'});
  const r = await run(t,`<script type=importmap>{"imports":{"lib":"./lib.js"}}</script><script defer src=/d.js></script><script type=module src=/m.js></script><script src=/a.js></script><script>console.log('b',document.readyState,document.currentScript !== null);
    document.addEventListener('DOMContentLoaded',()=>console.log('ready')); addEventListener('load',()=>{ const s = document.createElement('script'); s.src = '/a.js'; s.onload = ()=>console.log('done'); document.head.append(s); })</script>`,{url:base+'/'});
  assert.deepEqual(r.log,['a','b loading true','defer loading','module 7 8 true','ready','a','done']);
});

test('events travel, cancel and reach shadow trees and custom elements',async t=>{
  const r = await run(t,`<div id=o><button id=b>go</button></div><x-tag name=Ann><i>slotted</i></x-tag><script>
    const seen = [];
    o.addEventListener('click',e=>seen.push('capture'),true); o.addEventListener('click',e=>seen.push('bubble '+e.target.id)); b.addEventListener('click',e=>{ seen.push('target'); },{once:true}); b.onclick = ()=>false;
    b.click(); b.click(); console.log(seen.join());
    customElements.define('x-tag',class extends HTMLElement { static observedAttributes = ['name']; #n = 0; constructor() { super(); this.attachShadow({mode:'open'}).innerHTML = '<p>Hello <slot></slot><span></span></p>'; } attributeChangedCallback(k,a,v) { this.shadowRoot.querySelector('span').textContent = v+(++this.#n); } connectedCallback() { console.log('connected'); } });
    document.querySelector('x-tag').setAttribute('name','Bo');
    new MutationObserver(l=>{ console.log(l.length,l[0].type); console.log('done'); }).observe(o,{childList:true}); o.append('x','y');</script>`);
  assert.equal(r.log[0],'capture,target,bubble b,capture,bubble b');
  assert.deepEqual(r.log.slice(1),['connected','2 childList','done']);
  assert.match(words(r.page.body),/Hello slottedBo2/);
});

test('the engine holds nothing of Node, however a page digs',async t=>{
  const r = await run(t,`<script>
    const tries = [()=>process.env,()=>require('fs'),()=>console.log.constructor('return process')(),()=>fetch.constructor('return globalThis.process.mainModule')(),()=>(async()=>{}).constructor('return import("node:fs")')(),()=>globalThis.constructor.constructor('return process')(),()=>Error.prepareStackTrace((a,b)=>b)];
    for (const f of tries) { let out; try { out = f(); } catch (e) { out = 'threw'; } console.log(out === 'threw' || out === undefined || out instanceof Promise ? 'safe' : 'LEAK '+out); }
    import('node:fs').then(()=>console.log('LEAK'),()=>console.log('safe')).then(()=>import('file:///etc/passwd')).then(()=>console.log('LEAK'),()=>console.log('safe')).then(()=>console.log('done'))</script>`);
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
