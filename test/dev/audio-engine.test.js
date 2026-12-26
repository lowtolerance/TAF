import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createInterface} from 'node:readline';
import {Readable} from 'node:stream';
import {fileURLToPath} from 'node:url';
import {browserAudio,localTerminal} from '../../src/dev/audio.js';
import {startServer} from '../../src/dev/server.js';
import {channelProbe} from '../../packages/audio/examples/soundcheck/probe.js';

const entry = fileURLToPath(new URL('../../packages/audio/examples/soundcheck/app.js',import.meta.url));
const app = {entry,path:'soundcheck/app.js',name:'Soundcheck',icon:'code',exportName:'default'};

test('speaker eligibility requires local interactive input and output',()=>{
  const tty = {isTTY:true};
  assert.equal(localTerminal(tty,tty,{}),true);
  assert.equal(localTerminal({},tty,{}),false);
  assert.equal(localTerminal(tty,{},{}),false);
  for (const name of ['SSH_CONNECTION','SSH_CLIENT','SSH_TTY'])
    assert.equal(localTerminal(tty,tty,{[name]:'caller'}),false);
});

test('optional browser engine serves approved files only within the current grant',async t=>{
  const audio = await browserAudio(entry);
  assert.ok(audio.module);
  await assert.rejects(startServer({apps:[app],audio,host:'0.0.0.0',port:0,watch:false}),/loopback/);
  const server = await startServer({apps:[app],audio,port:0,watch:false,reader:true});
  const controller = new AbortController(), signal = controller.signal;
  const timer = setTimeout(()=>controller.abort(),15000);
  t.after(async()=>{ clearTimeout(timer); controller.abort(); await server.close(); });

  async function connect() {
    const response = await fetch(server.url+'/events?app=0&cols=40&rows=14',{signal});
    const lines = createInterface({input:Readable.fromWeb(response.body)})[Symbol.asyncIterator]();
    async function next() {
      for (;;) {
        const {done,value} = await lines.next();
        assert.equal(done,false);
        if (value.startsWith('data: ')) return JSON.parse(value.slice(6));
      }
    }
    const {id,generation} = await next();
    assert.equal((await next()).type,'soundAvailable');
    const frame = await next();
    assert.match(frame.reader.text,/stopped .*Silent/);
    assert.doesNotMatch(JSON.stringify(frame),/audioFile|soundFile|module:|TAF channel check/);
    const input = async (message,status=204)=>{
      const response = await fetch(server.url+'/input',{signal,method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({id,generation,...message})});
      assert.equal(response.status,status);
    };
    const file = (name='probe',nonce=1,epoch=generation)=>fetch(server.url+'/sound?name='+encodeURIComponent(name),
      {signal,headers:{'x-taf-id':id,'x-taf-generation':epoch,'x-taf-nonce':nonce}});
    async function handshake() {
      for (;;) {
        const event = await next();
        if (event.type!=='frame') return event;
      }
    }
    return {next,input,file,handshake};
  }
  const a = await connect(), b = await connect();
  const grant = {type:'audio',enabled:true,nonce:1};
  assert.equal((await a.file()).status,404);
  await a.input(grant);
  const ready = await a.handshake();
  assert.equal(ready.op,'ready');
  assert.deepEqual(ready.sounds.map(s=>s.id),['probe','test']);
  assert.ok(ready.sounds.every(s=>!('data' in s)));
  assert.deepEqual(new Uint8Array(await (await a.file()).arrayBuffer()),channelProbe());
  for (const name of ['test','unknown','../probe','constructor','file:///test','https://example.org'])
    assert.equal((await a.file(name)).status,404);
  assert.equal((await b.file()).status,404);
  assert.equal((await a.file('probe',1,0)).status,404);
  await a.input({...grant,enabled:false,nonce:2});
  assert.equal((await a.file()).status,404);
  await a.input(grant,409);
  await a.input({...grant,nonce:3});
  assert.equal((await a.handshake()).op,'ready');
  assert.equal((await a.file()).status,404);
  assert.equal((await a.file('probe',3)).status,200);
  await a.input({type:'keys',keys:[{name:'escape'}]});
  while ((await a.next()).type!=='exit') { /* Drain any final view. */ }
  assert.equal((await a.file('probe',3)).status,404);
});
