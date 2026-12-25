import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import {once} from 'node:events';
import {gzipSync} from 'node:zlib';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {runApp} from '@lowtolerance/taf/runtime';
import {createSettings} from '@lowtolerance/taf/settings';
import carrier from '../../examples/browser/app.js';
import {readAddress} from '../../examples/browser/browser.js';
import {createNet,createCookies,isPublicAddress,decodeText} from '../../examples/browser/engine/net.js';

async function site(t,routes) {
  const seen = [];
  const server = http.createServer((q,r)=>{
    let body = '';
    q.on('data',d=>body += d).on('end',()=>{
      seen.push({method:q.method,url:q.url,headers:q.headers,body});
      const route = routes[q.url.split('?')[0]];
      if (!route) { r.statusCode = 404; r.end(); return; }
      if (typeof route === 'function') route(q,r,body); else { r.setHeader('content-type','text/html'); r.end(route); }
    });
  }).listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{ server.closeAllConnections(); server.close(); });
  return {seen,base:'http://127.0.0.1:'+server.address().port};
}

function open(t,web,{cols = 80,rows = 24,preferences} = {}) {
  const terminal = new MemoryTransport({cells:true,cols,rows}), session = new TerminalSession(terminal,{mouse:true});
  const done = runApp(session,carrier,{web,preferences});
  let frame;
  const take = ()=>frame = terminal.take().at(-1) ?? frame;
  const lines = ()=>Array.from({length:frame.rows},(_,y)=>frame.ch.slice(y*frame.cols,(y+1)*frame.cols).join(''));
  t.after(async ()=>{ session.close(); await done.catch(()=>{}); });
  return {
    terminal,done,lines,get frame() { return frame; },
    async see(what) {
      const end = Date.now()+5000;
      for (;;) {
        take();
        if (frame && (typeof what === 'function' ? what(lines().join('\n')) : what.test(lines().join('\n')))) return lines();
        if (Date.now() > end) assert.fail('Never saw '+what+'\n'+(frame ? lines().join('\n') : 'nothing'));
        await new Promise(r=>setTimeout(r,10));
      }
    },
    key(...names) { for (const n of names) terminal.send([...n].length === 1 ? {name:'char',ch:n} : {name:n}); },
    type(text) { for (const ch of text) terminal.send({name:'char',ch}); },
    async click(text) {
      await this.see(s=>s.slice(s.indexOf('\n')).includes(text));
      // A report belongs to one frame, so wait until the screen settles.
      for (let still = 0; still < 8; still++) { await new Promise(r=>setTimeout(r,10)); const was = frame; if (take() !== was) still = 0; }
      const row = lines().findIndex((l,i)=>i && l.includes(text)), col = lines()[row].indexOf(text);
      const at = action=>terminal.send({kind:'pointer',action,button:0,col,row,deltaRows:0,shift:false,alt:false,ctrl:false,revision:frame.pointerRevision});
      at('press'); at('release');
    },
  };
}

test('addresses: web names, searches and schemes',()=>{
  const search = q=>'s:'+q, url = s=>readAddress(s,search,['board'])?.url;
  assert.equal(url('example.com/a b'),'s:example.com/a b');
  assert.equal(url('example.com/a'),'https://example.com/a');
  assert.equal(url('localhost:3000'),'http://localhost:3000/');
  assert.equal(url('gopher.floodgap.com'),'gopher://gopher.floodgap.com');
  assert.equal(url('what is taf'),'s:what is taf');
  assert.equal(url('3.14'),'s:3.14');
  assert.equal(url('board:news'),'board:news');
  assert.equal(url('javascript:alert(1)'),'s:javascript:alert(1)');
  assert.equal(url('  '),undefined);
});

test('network: private addresses stay unreachable however they are spelled',async t=>{
  for (const a of ['127.0.0.1','10.1.2.3','172.31.0.1','192.168.1.1','169.254.169.254','100.64.0.1','0.0.0.0','224.0.0.1','::1','::','::ffff:127.0.0.1','fe80::1','fd00::1','64:ff9b::7f00:1','2002:7f00:1::','junk']) assert.equal(isPublicAddress(a),false,a);
  for (const a of ['1.1.1.1','93.184.216.34','172.32.0.1','2606:4700::1111']) assert.equal(isPublicAddress(a),true,a);
  const {base,seen} = await site(t,{'/':'secret'}), port = new URL(base).port, guarded = createNet();
  t.after(()=>guarded.close());
  for (const host of ['127.0.0.1','2130706433','0x7f.1','localhost','[::1]','[::ffff:7f00:1]'])
    await assert.rejects(guarded.load('http://'+host+':'+port+'/'),/Address not allowed|Could not|refused|No such/,host);
  for (const scheme of ['gopher','gemini','finger']) await assert.rejects(guarded.load(scheme+'://127.0.0.1:'+port+'/'),/Address not allowed/);
  await assert.rejects(guarded.load('file:///etc/passwd'),/Cannot open file/);
  await assert.rejects(createNet({allowPrivate:true}).load('http://127.0.0.1:22/'),/Port not allowed/);
  assert.equal(seen.length,0);
});

test('network: redirects, compression, limits and cookies',async t=>{
  const {base,seen} = await site(t,{
    '/go':(q,r)=>{ r.writeHead(302,{location:'/zip','set-cookie':['a=1; Path=/','bad=1; Domain=com']}); r.end(); },
    '/zip':(q,r)=>{ r.writeHead(200,{'content-encoding':'gzip','content-type':'text/plain'}); r.end(gzipSync('unpacked')); },
    '/loop':(q,r)=>{ r.writeHead(302,{location:'/loop'}); r.end(); },
    '/out':(q,r)=>{ r.writeHead(302,{location:'file:///etc/passwd'}); r.end(); },
    '/big':(q,r)=>r.end('x'.repeat(200000)),
    '/bomb':(q,r)=>{ r.writeHead(200,{'content-encoding':'gzip'}); r.end(gzipSync(Buffer.alloc(3e6))); },
  });
  const n = createNet({allowPrivate:true});
  t.after(()=>n.close());
  const r = await n.load(base+'/go');
  assert.equal(r.data.toString(),'unpacked');
  assert.equal(seen[1].headers.cookie,'a=1');
  await assert.rejects(n.load(base+'/loop'),/Too many redirects/);
  await assert.rejects(n.load(base+'/out'),/Redirect not followed/);
  const cut = await n.load(base+'/big',{limit:1000});
  assert.ok(cut.truncated);
  await assert.rejects(n.load(base+'/bomb',{limit:100000}),/Damaged response/);
  // Pictures and styles on another site never carry this site's cookies.
  await n.load(base+'/big',{from:new URL('http://other.example/')});
  assert.equal(seen.at(-1).headers.cookie,undefined);
  const jar = createCookies();
  jar.store(new URL('https://a.co.uk/'),['x=1; Domain=co.uk','y=2; Domain=a.co.uk; Secure']);
  assert.equal(jar.header(new URL('https://b.co.uk/')),'');
  assert.equal(jar.header(new URL('https://w.a.co.uk/')),'y=2');
  assert.equal(jar.header(new URL('http://w.a.co.uk/')),'');
});

test('text encodings',()=>{
  assert.equal(decodeText(Buffer.from([0xe9]),''),'é');
  assert.equal(decodeText(Buffer.from('é'),''),'é');
  assert.equal(decodeText(Buffer.from('<meta charset=shift_jis>\x82\xa0','latin1'),'',{html:true}).at(-1),'あ');
});

test('browse with keys: links, back, find, tabs and bookmarks',async t=>{
  const {base} = await site(t,{'/':'<title>Front</title><p><a href=/two>Second page</a> and <a href="#low">down</a>'+'<p>filler'.repeat(60)+'<p id=low>needle','/two':'<title>Two</title><p>You made it'});
  const preferences = createSettings().open({tenant:'t',app:'carrier',user:'u'});
  const b = open(t,{url:base+'/',allowPrivate:true},{preferences});
  await b.see(/Second page/);
  b.key('tab');
  await b.see(/two/);
  b.key('enter');
  await b.see(/You made it/);
  b.key('d');
  await b.see(/Bookmarked/);
  assert.equal(preferences.read().data.bookmarks[0].url,base+'/two');
  b.key('backspace');
  await b.see(/Second page/);
  b.key('/'); b.type('needle'); b.key('enter');
  await b.see(/Match 1 of 1/);
  b.key('home','f');
  await b.see(/Type a label/);
  b.key('s');
  await b.see(s=>/needle/.test(s) && !/Second page/.test(s));
  b.key('backspace');
  await b.see(/Second page/);
  b.key('t');
  await b.see(/A web browser made of text/);
  await b.see(/two|Two/);
  b.key('w');
  await b.see(/Second page/);
  b.key('q');
  await b.done;
});

test('fill in and send a form with the mouse and keyboard',async t=>{
  const {base,seen} = await site(t,{
    '/':'<form action=/send method=post><input name=who value=x> <input type=checkbox name=ok> <select name=c><option>red<option value=g>green</select> <textarea name=t>hi</textarea><input type=hidden name=h value=9><button name=go value=1>Send</button></form>',
    '/send':(q,r)=>{ r.setHeader('content-type','text/html'); r.end('<p>Thanks'); },
  });
  const b = open(t,{url:base+'/',allowPrivate:true});
  await b.click(' x ');
  b.key('end','backspace'); b.type('Rob & co');
  await b.see(/Rob & co/);
  b.key('escape');
  await b.click('[ ]');
  await b.see(/\[x\]/);
  await b.click('red');
  await b.see(/green/);
  b.key('down','enter');
  await b.see(s=>/green/.test(s) && !/red/.test(s));
  await b.see(/\? keys/);
  await b.click('[ Send ]');
  await b.see(/Thanks/);
  assert.equal(seen.at(-1).body,'who=Rob+%26+co&ok=on&c=g&t=hi&h=9&go=1');
});

test('a page cannot act on the browser or the host',async t=>{
  const called = [];
  const {base} = await site(t,{'/':'<img src="board:erase"><link rel=stylesheet href="board:erase"><a href="about:bookmarks?remove=0">trap</a><br><a href="irc://x/y">chat</a><br><form action="board:erase"><button>push</button></form><p>loaded'});
  const b = open(t,{url:base+'/',allowPrivate:true,schemes:{async board(url) { called.push(url.href); return {body:'<p>Board page<img src="'+base+'/none.png">'}; }},external:url=>{ called.push(url); return true; }});
  await b.see(/loaded/);
  await b.click('trap');
  await b.see(/does not lead anywhere/);
  await b.click('[ push ]');
  await b.see(/does not lead anywhere this/);
  assert.deepEqual(called,[]);
  await b.click('chat');
  await b.see(()=>called.length === 1);
  assert.equal(called[0],'irc://x/y');
  b.key('g'); b.type('board:news'); b.key('enter');
  await b.see(/Board page/);
});

test('failures and small screens stay usable',async t=>{
  const {base} = await site(t,{'/':'<title>\x1b[31mRed</title><p>fine','/hang':()=>{}});
  const b = open(t,{url:base+'/missing',allowPrivate:true},{cols:40,rows:12});
  await b.see(/answered with error\s+404/);
  b.key('g'); b.type(base+'/hang'); b.key('enter');
  await b.see(/Opening/);
  b.key('escape');
  await b.see(/Stopped/);
  b.key('g'); b.type(base+'/'); b.key('enter');
  await b.see(/fine/);
  assert.ok(b.frame.ch.every(c=>!/[\x00-\x1f]/.test(c)));
  b.terminal.resize(20,5);
  await b.see(/Make the window/);
  b.terminal.resize(60,16);
  await b.see(/fine/);
});

test('Gopher menus become pages',async t=>{
  const server = net.createServer(s=>s.once('data',d=>s.end(d.toString() === '\r\n' ? 'iWelcome <b>\t\t\t\r\n0Read me\t/a file\t127.0.0.1\t'+server.address().port+'\r\nhSite\tURL:http://x.example/\t\t\r\n.\r\n' : 'plain & simple'))).listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const b = open(t,{url:'gopher://127.0.0.1:'+server.address().port+'/',allowPrivate:true});
  await b.see(/Welcome <b>/);
  await b.click('Read me');
  await b.see(/plain & simple/);
});
