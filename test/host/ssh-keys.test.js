import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { setImmediate as settle } from 'node:timers/promises';
import { sshTransport } from '@lowtolerance/taf/transport/ssh';

// The mock provider supplies already decoded requests. No network, private
// keys or live accounts are involved. Real ssh2 coverage is in check-clients.
const username = 'reader', remote = '127.0.0.1';
const principal = Object.freeze({user:'opaque-17'});
const algo = 'ssh-ed25519';
const data = Buffer.concat([Buffer.from([0,0,0,11]),Buffer.from(algo),Buffer.from([0,0,0,32]),Buffer.alloc(32,42)]);
const probe = {method:'publickey',username,key:{algo,data}};
const signed = {...probe,blob:Buffer.from('session-bound request'),signature:Buffer.alloc(64,1)};
const trusted = {
  type:algo, isPrivateKey:()=>false, getPublicSSH:()=>Buffer.from(data), verify:()=>true,
};
const grant = {key:trusted,principal};

function fixture(t, options) {
  const socket = new EventEmitter(), client = new EventEmitter(), shells = [];
  socket.end = socket.destroy = () => {
    if (socket.destroyed) return;
    socket.destroyed = true;
    socket.emit('close');
  };
  client.end = () => client.emit('close');
  class Server extends EventEmitter {
    injectSocket() { this.emit('connection',client,{ip:remote}); }
  }
  sshTransport(socket,{Server,hostKeys:[],...options},(transport,user)=>shells.push({transport,user}));
  t.after(() => { socket.destroy(); client.end(); });

  function request(fields) {
    const replies = [];
    const ctx = Object.assign(new EventEmitter(),fields,{
      accept() {
        if (this.method === 'publickey' && !this.signature) return replies.push('offer');
        replies.push('authenticated');
        // ssh2 emits ready synchronously from a successful final accept.
        const channel = new EventEmitter();
        client.emit('ready');
        client.emit('session',()=>channel);
        channel.emit('shell',()=>new EventEmitter());
      },
      reject(methods) { replies.push([...methods].sort()); },
    });
    client.emit('authentication',ctx);
    return {ctx,replies};
  }
  async function send(fields) {
    const {replies} = request(fields);
    await settle();
    return replies;
  }
  return {socket,client,shells,request,send};
}

test('SSH public keys are opt-in and never enter the password callback', async t=>{
  const requests = [];
  const {send,shells} = fixture(t,{authenticate(req) { requests.push(req); return true; }});
  assert.deepEqual(await send(signed),[['keyboard-interactive','password']]);
  assert.equal(requests.length,0);
  assert.deepEqual(await send({method:'password',username,password:'test'}),['authenticated']);
  assert.equal(requests[0].method,'password');
  assert.equal(shells.length,1);
});

test('SSH probes check policy without authenticating and signed requests use a fresh principal', async t=>{
  const requests = [], verified = [];
  const key = {...trusted,verify(...args) { verified.push(args); return true; }};
  const {send,shells} = fixture(t,{async authorizePublicKey(req) {
    requests.push(req);
    return {key,principal:req.signed ? principal : {user:'probe-only'}};
  }});
  assert.deepEqual(await send({method:'none',username}),[['publickey']]);
  assert.deepEqual(await send(probe),['offer']);
  assert.equal(shells.length,0);
  assert.equal(verified.length,0);
  assert.deepEqual(await send(signed),['authenticated']);
  assert.deepEqual(requests.map(req=>req.signed),[false,true]);
  for (const req of requests) {
    assert.equal(req.username,username);
    assert.equal(req.remote,remote);
    assert.equal(req.algorithm,algo);
    assert.equal(req.fingerprint,'SHA256:MEjmwEjhe7DdddheJNxcOO60UoGHV/KpzOXKjRzz+vs');
    assert.ok(req.signal instanceof AbortSignal);
    for (const name of ['password','blob','signature','key']) assert.equal(name in req,false);
  }
  assert.equal(verified.length,1);
  assert.deepEqual(verified[0].slice(0,2),[signed.blob,signed.signature]);
  assert.equal(shells.length,1);
  assert.equal(shells[0].user,principal);
  assert.equal('principal' in shells[0].transport,false);
});

test('SSH revocation after a probe leaves the password policy in control', async t=>{
  const fallback = {user:'password-only'};
  const {send,shells} = fixture(t,{
    authorizePublicKey:req=>req.signed ? undefined : grant,
    authenticate:req=>({allow:req.method==='password',principal:fallback}),
  });
  assert.deepEqual(await send(probe),['offer']);
  assert.deepEqual(await send(signed),[['keyboard-interactive','password','publickey']]);
  assert.equal(shells.length,0);
  assert.deepEqual(await send({method:'password',username,password:'test'}),['authenticated']);
  assert.equal(shells[0].user,fallback);
});

test('SSH refuses a provider ready event after only an unsigned offer', async t=>{
  const {send,client,socket,shells} = fixture(t,{authorizePublicKey:()=>grant});
  assert.deepEqual(await send(probe),['offer']);
  client.emit('ready');
  assert.equal(socket.destroyed,true);
  assert.equal(client.listenerCount('session'),0);
  assert.equal(shells.length,0);
});

test('SSH denies missing principals, mismatched keys and ambiguous provider results', async t=>{
  const policies = [
    ()=>true, ()=>({key:trusted}), ()=>({...grant,principal:null}),
    ()=>({...grant,allow:false}), ()=>({...grant,allow:'yes'}),
    async ()=>{ throw Error('lookup failed'); },
    ...[
      {getPublicSSH:()=>Buffer.alloc(data.length)}, {type:'ssh-rsa'}, {isPrivateKey:()=>true},
      {verify:()=>false}, {verify:()=>new Error('verification failed')}, {verify:()=>1},
      {verify() { throw Error('provider failed'); }},
    ].map(overrides=>()=>({key:{...trusted,...overrides},principal})),
  ];
  for (const authorizePublicKey of policies) {
    const {send,shells} = fixture(t,{authorizePublicKey});
    assert.deepEqual(await send(signed),[['publickey']]);
    assert.equal(shells.length,0);
  }
});

test('SSH closes the link if a provider cannot send its response',async t=>{
  for (const response of ['accept','reject']) {
    const {request,socket,shells} = fixture(t,{authorizePublicKey:()=>response==='accept' && grant});
    const {ctx} = request(signed);
    ctx[response] = () => { throw Error('provider disconnected'); };
    await settle();
    assert.equal(socket.destroyed,true);
    assert.equal(shells.length,0);
  }
});

test('SSH rejects malformed and oversized requests before consulting host policy', async t=>{
  const invalid = [
    {username:'x'.repeat(257)}, {username:''}, {username:'name\n'}, {key:null},
    {key:{algo,data:Buffer.alloc(0)}}, {key:{algo,data:Buffer.alloc(16385)}},
    {key:{algo:'ssh-dss',data}}, {key:{algo:'ssh-rsa',data}}, {hashAlgo:'sha1'},
    {key:{algo:'ssh-rsa',data},hashAlgo:'sha1'},
    {signature:undefined}, {blob:undefined}, {signature:Buffer.alloc(0)},
    {blob:'wrong type'}, {blob:Buffer.alloc(65537)}, {signature:Buffer.alloc(16385)},
  ];
  let lookups = 0;
  for (const fields of invalid) {
    const {send,shells} = fixture(t,{authorizePublicKey() { ++lookups; return grant; }});
    assert.deepEqual(await send({...signed,...fields}),[['publickey']]);
    assert.equal(shells.length,0);
  }
  assert.equal(lookups,0);
});

test('SSH verifies direct signed requests with the hash supplied for the selected key type', async t=>{
  for (const [type,hashAlgo] of [
    ['ssh-rsa','sha256'],['ssh-rsa','sha512'],['ecdsa-sha2-nistp256'],['ecdsa-sha2-nistp384'],['ecdsa-sha2-nistp521'],
  ]) {
    const hashes = [];
    const bytes = Buffer.from('mock provider key '+type);
    const key = {...trusted,type,getPublicSSH:()=>bytes,verify(_blob,_signature,hash) { hashes.push(hash); return true; }};
    const {send} = fixture(t,{authorizePublicKey:()=>({key,principal})});
    assert.deepEqual(await send({...signed,key:{algo:type,data:bytes},hashAlgo}),['authenticated']);
    assert.deepEqual(hashes,[hashAlgo]);
  }
});

test('SSH counts unsigned probes and failed signatures against the same six-request limit', async t=>{
  let lookups = 0;
  const {send,socket,shells} = fixture(t,{authorizePublicKey() {
    ++lookups;
    return {key:{...trusted,verify:()=>false},principal};
  }});
  for (let i=0;i<3;i++) {
    assert.deepEqual(await send(probe),['offer']);
    assert.deepEqual(await send(signed),[['publickey']]);
  }
  assert.deepEqual(await send(probe),[]);
  assert.equal(lookups,6);
  assert.equal(socket.destroyed,true);
  assert.equal(shells.length,0);
});

test('SSH ignores a superseded key lookup even when its provider later approves', async t=>{
  const gate = Promise.withResolvers();
  let signal;
  const {request,send,shells} = fixture(t,{
    authorizePublicKey(req) { signal = req.signal; return gate.promise; },
    authenticate:()=>true,
  });
  const {replies} = request(signed);
  await settle();
  assert.deepEqual(await send({method:'password',username,password:'test'}),['authenticated']);
  assert.equal(signal.aborted,true);
  gate.resolve(grant);
  await settle();
  assert.deepEqual(replies,[]);
  assert.equal(shells.length,1);
  assert.equal(shells[0].user,undefined);
});

test('SSH abort, disconnect and setup timeout discard late key approvals', async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  for (const reason of ['abort','client','socket','timeout']) {
    const gate = Promise.withResolvers();
    let signal;
    const {request,client,socket,shells} = fixture(t,{
      setupMs:200,authorizePublicKey(req) { signal = req.signal; return gate.promise; },
    });
    const {ctx,replies} = request(signed);
    await settle();
    assert.equal(signal.aborted,false);
    if (reason==='abort') ctx.emit('abort');
    if (reason==='client') client.emit('close');
    if (reason==='socket') socket.destroy();
    if (reason==='timeout') t.mock.timers.tick(201);
    assert.equal(signal.aborted,true,reason);
    gate.resolve(grant);
    await settle();
    assert.equal(ctx.listenerCount('abort'),0);
    assert.deepEqual(replies,[]);
    assert.equal(shells.length,0);
  }
});

test('interactive challenges are hidden, sequential and confined to one attempt', async t=>{
  const fields = [], answers = ['first','second'];
  let stale;
  const {send,shells} = fixture(t,{async authenticate({method,prompt,password}) {
    assert.equal(method,'keyboard-interactive');
    assert.equal(password,undefined);
    stale = prompt;
    const ok = await prompt('Password: ') === 'first' && await prompt('Code: ') === 'second';
    return {allow:ok,principal};
  }});
  const replies = await send({method:'keyboard-interactive',username,prompt(q,cb) {
    fields.push(...q);
    cb([answers.shift()]);
  }});
  assert.deepEqual(fields,[{prompt:'Password: ',echo:false},{prompt:'Code: ',echo:false}]);
  assert.deepEqual(replies,['authenticated']);
  assert.equal(shells[0].user,principal);
  await assert.rejects(stale('Again?'));
});

test('malformed interactive replies fail closed even if the host catches the error', async t=>{
  for (const response of [[],['a','b'],[42],['x'.repeat(4097)],new Error('provider')]) {
    const {send,shells} = fixture(t,{async authenticate({prompt}) {
      await prompt('Password: ').catch(()=>{});
      return true;
    }});
    assert.deepEqual(await send({username,method:'keyboard-interactive',prompt(q,cb){cb(response);}}),
      [['keyboard-interactive','password']]);
    assert.equal(shells.length,0);
  }
});

test('superseding a challenge cancels it and ignores late replies', async t=>{
  let answer, cancelled = false;
  const {request,send,shells} = fixture(t,{async authenticate({prompt}) {
    if (prompt) await prompt('Password: ').catch(()=>{cancelled = true;});
    return true;
  }});
  const {replies} = request({username,method:'keyboard-interactive',prompt(q,cb){answer=cb;}});
  assert.deepEqual(await send({username,method:'password',password:'test'}),['authenticated']);
  assert.ok(cancelled);
  answer(['late']);
  await settle();
  assert.deepEqual(replies,[]);
  assert.equal(shells.length,1);
});

test('an outstanding interactive question prevents early approval', async t=>{
  const {send,shells} = fixture(t,{authenticate({prompt}) {
    void prompt('Password: ');
    return true;
  }});
  assert.deepEqual(await send({username,method:'keyboard-interactive',prompt(){}}),
    [['keyboard-interactive','password']]);
  assert.equal(shells.length,0);
});
