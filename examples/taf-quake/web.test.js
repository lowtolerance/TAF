import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {WebSocket} from 'ws';
import {serve} from './web.js';
import {createDisplay} from './display.js';
import {createInput,openInput} from './input.js';

test('loopback page serves only its client, scopes input and streams opted-in audio and Kitty', {timeout:10000}, async t=>{
  const ids=[], inputs=[], sessions=new Set();
  const host=await serve({
    async run(session,caller) {
      ids.push(caller.id);
      sessions.add(session);
      const display=createDisplay(session,{...caller,id:1791});
      const input=createInput({press:(...event)=>inputs.push(event),look:(...event)=>inputs.push(event),action(){}});
      const reader=openInput(session,input);
      try {
        session.screen.put(0,0,'Quake test');
        session.flush();
        while(!session.closed) {
          const event=await reader.read();
          input.handle(event);
          input.tick();
          if (event?.ch==='f') {
            display.audio(Buffer.from([1,2,3,4]));
            display.present({width:8,height:8,rgba:Buffer.alloc(256,255)});
          }
          if (event?.ch==='q') break;
        }
      } finally {
        reader.close();
        display.release();
        sessions.delete(session);
      }
    },
    async close(){},
  });
  t.after(()=>host.close());
  for(const path of ['/','/client.js','/worklet.js','/pixel-worker.js']) {
    const response=await fetch(host.url+path);
    assert.equal(response.status,200);
    assert.ok((await response.text()).length>600);
  }
  assert.equal((await fetch(host.url+'/index.js')).status,404);
  const url=host.url.replace('http','ws')+'/ws';
  const wrong=new WebSocket(url,'tafquake-'+'a'.repeat(32),{origin:'https://invalid.example'});
  const [error]=await once(wrong,'error');
  assert.match(error.message,/401/);

  for (const char of ['a','b','a']) {
    const client=new WebSocket(url,'tafquake-'+char.repeat(32),{origin:host.url});
    const outputs=[];
    client.on('message',data=>outputs.push(data));
    await once(client,'open');
    client.send(JSON.stringify({t:'hello',cols:80,rows:25}));
    await once(client,'message');
    const send=d=>client.send(JSON.stringify({t:'x',d}));
    send({name:'char',ch:'invalid',phase:'press'});
    send({name:'sound',enabled:char==='b'});
    send({name:'mouse',dx:20,dy:-2,buttons:0});
    send({name:'char',ch:'f',phase:'press'});
    send({name:'char',ch:'q',phase:'press'});
    await once(client,'close');
    assert.equal(outputs.some(b=>b.includes('Quake')),true);
    assert.equal(outputs.some(b=>b.includes('\x1b_Ga=T')),true);
    assert.equal(outputs.some(b=>b.equals(Buffer.of(0,1,2,3,4))),char==='b');
    assert.deepEqual(inputs.splice(0),[[20,-2],[200,true],[200,false]]);
    assert.equal(sessions.size,0);
  }
  assert.equal(ids[0],ids[2]);
  assert.notEqual(ids[0],ids[1]);
});

test('proxied admission enforces separate HTTPS origins, Host and a single-use socket',async t=>{
  const {createServer}=await import('node:net');
  const {get}=await import('node:http');
  const probe=createServer().listen(0,'127.0.0.1');
  await once(probe,'listening');
  const listenPort=probe.address().port;
  await new Promise(r=>probe.close(r));
  const boardOrigin='https://board.example', publicOrigin='https://game.example';
  const game={async close(){},async run(){}};
  await assert.rejects(serve(game,{boardOrigin,publicOrigin:boardOrigin,listenPort}),/separate/);
  await assert.rejects(serve(game,{boardOrigin,publicOrigin:'http://game.example',listenPort}),/separate/);
  await assert.rejects(serve(game,{publicOrigin,listenPort}),/requires/);
  const host=await serve(game,{boardOrigin,publicOrigin,listenPort});
  t.after(()=>host.close());
  const base='http://127.0.0.1:'+listenPort;
  assert.equal((await fetch(base)).status,404);
  const headers={Host:'game.example'};
  const res=await new Promise((ok,fail)=>get(base,{headers},ok).on('error',fail));
  assert.equal(res.statusCode,200);
  res.resume();
  const policy=res.headers['content-security-policy'];
  assert.ok(policy.includes('frame-ancestors '+boardOrigin) && policy.includes('wss://game.example'));
  const visit=host.admit({id:'example',name:'Demo'});
  assert.equal(new URL(visit.url).origin,publicOrigin);
  const connect=origin=>new WebSocket(base.replace('http','ws')+'/ws',visit.url.split('#')[1],{origin,headers});
  assert.match((await once(connect(boardOrigin),'error'))[0].message,/401/);
  const first=connect(publicOrigin);
  await once(first,'open');
  assert.match((await once(connect(publicOrigin),'error'))[0].message,/401/);
  first.terminate();
  await visit.done;
});
