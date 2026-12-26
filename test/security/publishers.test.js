import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign,verify} from 'node:crypto';
import {appendFileSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PackageError} from '@lowtolerance/taf/packages';
import {readSnapshot,writeSnapshot} from '@lowtolerance/taf/registry';
import {normalizeTrust,signSnapshot,verifyPublisher,verifySnapshot} from '../../src/security/publishers.js';
import {archive,entry} from '../../scripts/fixtures/tar.mjs';

const publisher = 'example.studio', source = 'example.preview';
const now = 1900000000000, expiresAt = now+60000;
const digest = data=>createHash('sha256').update(data).digest('hex');
function keys() {
  const {publicKey,privateKey} = generateKeyPairSync('ed25519');
  return {publicKey,privateKey,keyId:digest(publicKey.export({type:'spki',format:'der'})),
    pem:publicKey.export({type:'spki',format:'pem'})};
}

function setup(t,ids=['office.write']) {
  const dir = mkdtempSync(join(tmpdir(),'taf publisher '));
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:4}));
  const file = join(dir,'club.json');
  const archives = ids.map((id,index)=>{
    const manifest = {schema:1,id,label:'Example',entry:'app',version:'1.0.0',taf:'^1.3.0'};
    const name = 'demo'+index+'.tgz';
    writeFileSync(join(dir,name),archive(entry('pkg/taf.json',JSON.stringify(manifest)),
      entry('pkg/app.js','throw Error("never execute")')));
    return name;
  });
  const snapshot = writeSnapshot(file,{id:source,publisher,archives,visibility:'private'});
  const pair = keys();
  const rule = {id:publisher,keys:[pair.pem],sources:[source],namespaces:['office']};
  const trust = {schema:1,publishers:[rule]};
  const signature = signSnapshot(file,pair.privateKey,{expiresAt});
  const check = (proof=signature,policy=trust,at=now)=>verifySnapshot(file,proof,policy,{now:at});
  return {file,snapshot,pair,rule,signature,trust,check};
}

test('detached Ed25519 proof covers exact snapshot bytes and domain-separated claims',t=>{
  const {file,snapshot,pair,signature,trust,check} = setup(t);
  assert.equal(signature.keyId,pair.keyId);
  assert.equal(signature.sha256,digest(readFileSync(file)));
  assert.equal(signature.source,source);
  assert.equal(signature.publisher,publisher);
  assert.equal(signature.expiresAt,expiresAt);
  assert.ok(Object.isFrozen(signature));
  const payload = Buffer.from(JSON.stringify(['taf-publisher-v1',source,publisher,
    snapshot.sha256,pair.keyId,expiresAt]));
  assert.ok(verify(null,payload,pair.publicKey,Buffer.from(signature.signature,'base64')));
  const proof = check(JSON.parse(JSON.stringify(signature)));
  assert.ok(Object.isFrozen(proof));
  assert.deepEqual(proof,{expiresAt,keyId:pair.keyId,trustId:digest(JSON.stringify(normalizeTrust(trust)))});
  assert.deepEqual(verifyPublisher(snapshot,signature,trust,now),proof);
  const otherDomain = Buffer.from(payload.toString().replace('-v1','-v2'));
  assert.throws(()=>check({...signature,signature:sign(null,otherDomain,pair.privateKey).toString('base64')}),/Invalid/);
  appendFileSync(file,' ');
  assert.deepEqual(readSnapshot(file).snapshot,snapshot.snapshot);
  assert.throws(()=>check(),/does not match/);
});

test('signer, origin and expiration cannot be replaced or extended',t=>{
  const {file,signature,trust,check} = setup(t);
  const foreign = keys();
  assert.ok(check(signature,trust,expiresAt-1));
  assert.throws(()=>check(signature,trust,expiresAt),/expired/);
  assert.throws(()=>check(signSnapshot(file,foreign.privateKey,{expiresAt})),/not trusted/);
  for (const patch of [
    {schema:2},{publisher:'other.studio'},{source:'example.main'},{sha256:'0'.repeat(64)},
    {expiresAt:expiresAt+1},{expiresAt:-1},{expiresAt:0.5},{keyId:foreign.keyId},
    {keyId:null},{unknown:true},{signature:'A'.repeat(88)},{signature:signature.signature.trimEnd()+' '},
    {signature:Buffer.alloc(64).toString('base64')},{signature:signature.signature.slice(0,85)+'B=='},
  ]) assert.throws(()=>check({...signature,...patch}),PackageError);
  for (const value of [-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,'1',null])
    assert.throws(()=>check(signature,trust,value),PackageError);
});

test('only the designated publisher can sign every app in an authorized source',t=>{
  const {check,signature,rule} = setup(t,['office.write','office.write.plugin','office.deck']);
  const authorize = change=>check(signature,{schema:1,publishers:[{...rule,...change}]});
  assert.ok(authorize({namespaces:['office.write','office.deck']}));
  assert.throws(()=>authorize({namespaces:['office.write']}),/namespace/);
  assert.throws(()=>authorize({namespaces:['off']}),/namespace/);
  assert.throws(()=>authorize({sources:['example.other']}),/source/);
  assert.throws(()=>authorize({id:'example.other'}),/not trusted/);
  const wrong = setup(t,['office.write','office-extra.deck']);
  assert.throws(()=>wrong.check(),/namespace/);
});

test('rotation supports two independent keys and immediate fingerprint revocation',t=>{
  const {file,signature,pair,rule,check} = setup(t);
  const next = keys(), replacement = signSnapshot(file,next.privateKey,{expiresAt});
  const both = {schema:1,publishers:[{...rule,keys:[next.pem,pair.pem]}]};
  const old = check(signature,both);
  assert.equal(check(replacement,both).trustId,old.trustId);
  const revoked = {...both,revoked:[pair.keyId]};
  assert.throws(()=>check(signature,revoked),/revoked/);
  assert.notEqual(check(replacement,revoked).trustId,old.trustId);
  const current = {schema:1,publishers:[{...rule,keys:[next.pem]}],revoked:[pair.keyId]};
  assert.throws(()=>check(signature,current),/revoked/);
  assert.equal(check(replacement,current).keyId,next.keyId);
});

test('trust policy canonicalizes order and line endings, detaches data and rejects ambiguous ownership',t=>{
  const {rule,signature,check} = setup(t);
  const other = {id:'example.second',namespaces:['office-else'],sources:['team.main'],keys:[keys().pem]};
  const input = {schema:1,publishers:[rule,other]};
  const normalized = normalizeTrust(input);
  const proof = check(signature,normalized);
  const crlf = rule.keys[0].replaceAll('\n','\r\n');
  assert.deepEqual(normalizeTrust({schema:1,publishers:[other,{...rule,keys:[crlf]}]}),normalized);
  assert.deepEqual(normalizeTrust({schema:1,publishers:[other,{...rule,keys:[crlf.trimEnd()]}]}),normalized);
  assert.throws(()=>normalized.publishers[0].keys.push('other'));
  assert.throws(()=>normalized.revoked.push('other'));
  for (const change of [
    {id:rule.id},{namespaces:['office']},{namespaces:['office.write']},{namespaces:['team','team.docs']},
    {sources:rule.sources},{keys:[crlf]},{sources:['bad']},{namespaces:['a.b.']},{id:'Invalid'},
    {namespaces:[]},{namespaces:Array(33).fill('a')},{keys:[]},{keys:Array(9).fill('')},
  ]) assert.throws(()=>normalizeTrust({schema:1,publishers:[rule,{...other,...change}]}),PackageError);
  rule.namespaces[0] = 'foreign';
  assert.deepEqual(check(signature,normalized),proof);
  assert.throws(()=>check(signature,input),/namespace/);
});

test('invalid keys, unsafe records and getters fail without disclosing secrets or invoking app data',t=>{
  const {file,pair,rule,signature,trust,check} = setup(t);
  let touched = false;
  const access = {enumerable:true,get(){touched=true;throw Error('private-sentinel');}};
  const list = [];
  Object.defineProperty(list,'0',access);
  const bad = value=>Object.defineProperty(value,'signature',access);
  const badTrust = value=>assert.throws(()=>normalizeTrust(value),
    error=>error instanceof PackageError && !/private-sentinel|BEGIN|EVP|openssl|taf publisher/i.test(error.message));
  const foreign = generateKeyPairSync('x25519');
  const privatePem = pair.privateKey.export({type:'pkcs8',format:'pem'});
  for (const key of [privatePem,pair.pem+'private-sentinel',pair.pem+pair.pem,'private-sentinel',
    '-----BEGIN PUBLIC KEY-----\nprivate-sentinel\n-----END PUBLIC KEY-----',
    foreign.publicKey.export({type:'spki',format:'pem'}),{},null])
    badTrust({schema:1,publishers:[{...rule,keys:[key]}]});
  for (const change of [{publishers:list},{publishers:[{...rule,keys:list}]},{publishers:[]},
    {publishers:new Proxy([],{get:access.get})},{unknown:true},{schema:2},{revoked:null},
    {revoked:[pair.keyId,pair.keyId]},{revoked:['bad']},{revoked:Array(1025).fill(pair.keyId)}])
    badTrust({...trust,...change});
  badTrust(Object.defineProperty({...trust},'publishers',access));
  for (const key of [privatePem,pair.publicKey,foreign.privateKey,'private-sentinel',null])
    assert.throws(()=>signSnapshot(file,key,{expiresAt}),/private KeyObject/);
  assert.throws(()=>signSnapshot(file,pair.privateKey,Object.defineProperty({},'expiresAt',access)),PackageError);
  assert.throws(()=>signSnapshot(file,pair.privateKey,{expiresAt:0}),PackageError);
  assert.throws(()=>verifySnapshot(file,signature,trust,Object.defineProperty({},'now',access)),PackageError);
  assert.throws(()=>check(bad({...signature})),PackageError);
  assert.throws(()=>check(new Proxy(signature,{get:access.get})),PackageError);
  assert.equal(touched,false);
});
