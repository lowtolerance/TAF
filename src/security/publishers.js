import {createPublicKey,sign,verify} from 'node:crypto';
import {isKeyObject,isProxy} from 'node:util/types';
import {check,digest,PackageError} from '../packages/files.js';
import {readSnapshot} from '../registry/snapshot.js';

const malformed = 'Invalid publisher trust policy';
const invalid = 'Invalid publisher signature';
const keyError = 'Expected an Ed25519 public key in SPKI PEM format';
const hex = v=>typeof v==='string' && /^[a-f0-9]{64}$/.test(v);
const time = v=>Number.isSafeInteger(v) && v>0;
const name = v=>typeof v==='string' && v.length<=128 &&
  /^[a-z][a-z0-9-]{0,47}(?:\.[a-z][a-z0-9-]{0,47})*$/.test(v);
const dotted = v=>name(v) && v.includes('.');
const fingerprint = key=>digest(key.export({type:'spki',format:'der'}));

// Only consume own enumerable data. Never rely on input key order, JSON
// coercion or an iterator supplied by an operator plugin.
function fields(input,required,optional=[],message=malformed) {
  check(input && typeof input==='object' && !isProxy(input) &&
    [Object.prototype,null].includes(Object.getPrototypeOf(input)),message);
  const out = Object.create(null);
  for (const key of Reflect.ownKeys(input)) {
    const field = Object.getOwnPropertyDescriptor(input,key);
    check((required.includes(key) || optional.includes(key)) &&
      field.enumerable && Object.hasOwn(field,'value'),message);
    out[key] = field.value;
  }
  check(required.every(key=>Object.hasOwn(out,key)),message);
  return out;
}

function list(input,max,convert,min=1) {
  check(!isProxy(input) && Array.isArray(input) && input.length>=min && input.length<=max &&
    Reflect.ownKeys(input).length===input.length+1,malformed);
  return Array.from({length:input.length},(_,i)=>{
    const field = Object.getOwnPropertyDescriptor(input,i);
    check(field?.enumerable && Object.hasOwn(field,'value'),malformed);
    return convert(field.value);
  });
}

function publicKey(input) {
  check(typeof input==='string' && input.length<=256 && input.startsWith('-----BEGIN PUBLIC KEY-----'),keyError);
  let key;
  try { key = createPublicKey(input); }
  catch { throw new PackageError(keyError); }
  check(key.asymmetricKeyType==='ed25519',keyError);
  // Refuse a PEM chain, ignored trailing data, and non-canonical encodings.
  const pem = key.export({type:'spki',format:'pem'});
  check(input.replaceAll('\r\n','\n').replace(/\n?$/,'\n')===pem,keyError);
  return {key,pem};
}

// Index only immutable, detached policies. Mutating the original operator
// config must never leave cached authorizations attached to it.
const compiled = new WeakMap();
export function normalizeTrust(input) {
  if (compiled.has(input)) return input;
  const data = fields(input,['schema','publishers'],['revoked']);
  check(data.schema===1,malformed);
  const owners = new Set(), sources = new Set(), keys = new Map(), publishers = new Set();
  const entries = list(data.publishers,64,value=>{
    const rule = fields(value,['id','namespaces','sources','keys']);
    check(dotted(rule.id) && !publishers.has(rule.id),'Expected unique dotted publisher IDs');
    publishers.add(rule.id);
    const namespaces = list(rule.namespaces,32,ns=>{
      check(name(ns) && !owners.has(ns),'Expected unique application namespaces');
      owners.add(ns);
      return ns;
    });
    const repositories = list(rule.sources,32,source=>{
      check(dotted(source) && !sources.has(source),'Expected unique dotted source IDs');
      sources.add(source);
      return source;
    });
    const allowed = list(rule.keys,8,text=>{
      const {key,pem} = publicKey(text), id = fingerprint(key);
      check(!keys.has(id),'Duplicate or shared publisher key');
      keys.set(id,{key,publisher:rule.id});
      return pem;
    });
    return Object.freeze({id:rule.id,namespaces:Object.freeze(namespaces.sort()),
      sources:Object.freeze(repositories.sort()),keys:Object.freeze(allowed.sort())});
  });
  for (const ns of owners) {
    for (let i=ns.indexOf('.');i!==-1;i=ns.indexOf('.',i+1))
      check(!owners.has(ns.slice(0,i)),'Overlapping application namespaces');
  }
  const revoked = list(Object.hasOwn(data,'revoked') ? data.revoked : [],1024,value=>{
    check(hex(value),'Expected revoked publisher key fingerprints');
    return value;
  },0);
  check(new Set(revoked).size===revoked.length,'Duplicate revoked publisher key');
  const policy = Object.freeze({schema:1,publishers:Object.freeze(entries.sort((a,b)=>a.id<b.id ? -1 : 1)),
    revoked:Object.freeze(revoked.sort())});
  compiled.set(policy,{keys,trustId:digest(JSON.stringify(policy))});
  return policy;
}

// The domain and field order are fixed by schema 1. Signing the digest
// covers the original file bytes including whitespace and release order.
function message({source,publisher,sha256,keyId,expiresAt}) {
  return Buffer.from(JSON.stringify(['taf-publisher-v1',source,publisher,sha256,keyId,expiresAt]));
}

export function signSnapshot(file,privateKey,options) {
  const {expiresAt} = fields(options,['expiresAt'],[],'Expected publisher signature expiry');
  check(time(expiresAt),'Expected a positive expiry in epoch milliseconds');
  const {snapshot,sha256} = readSnapshot(file);
  try {
    if (isProxy(privateKey) || !isKeyObject(privateKey) || privateKey.type!=='private' ||
        privateKey.asymmetricKeyType!=='ed25519') throw Error();
    const claims = {schema:1,source:snapshot.id,publisher:snapshot.publisher,sha256,
      keyId:fingerprint(createPublicKey(privateKey)),expiresAt};
    const signature = sign(null,message(claims),privateKey).toString('base64');
    return Object.freeze({...claims,signature});
  } catch { throw new PackageError('Signing requires an Ed25519 private KeyObject'); }
}

// Internal entry point for the registry. Use the exact readSnapshot result
// already pinned by the operator, without reopening the file.
export function verifyPublisher({snapshot,sha256},signature,trust,now) {
  const claims = fields(signature,['schema','source','publisher','sha256','keyId','expiresAt','signature'],[],invalid);
  const {keyId,expiresAt} = claims;
  check(claims.schema===1 && hex(keyId) && time(expiresAt) &&
    typeof claims.signature==='string' && claims.signature.length===88,invalid);
  const bytes = Buffer.from(claims.signature,'base64');
  check(bytes.length===64 && bytes.toString('base64')===claims.signature,invalid);
  check(claims.sha256===sha256 && claims.source===snapshot.id && claims.publisher===snapshot.publisher,
    'Publisher signature does not match this snapshot');
  const policy = normalizeTrust(trust);
  const {keys,trustId} = compiled.get(policy);
  check(!policy.revoked.includes(keyId),'Publisher signing key revoked');
  const signer = keys.get(keyId);
  check(signer && signer.publisher===claims.publisher,'Publisher or signing key is not trusted');
  const rule = policy.publishers.find(p=>p.id===signer.publisher);
  check(rule.sources.includes(claims.source),'Publisher is not authorized for this source');
  let valid;
  try { valid = verify(null,message(claims),signer.key,bytes); }
  catch { throw new PackageError(invalid); }
  check(valid,invalid);
  // Use the current time after file loading and signature verification.
  const at = now===undefined ? Date.now() : now;
  check(Number.isSafeInteger(at) && at>=0,'Invalid publisher verification time');
  check(at<expiresAt,'Publisher signature expired');
  for (const {manifest:{id}} of snapshot.releases)
    check(rule.namespaces.some(ns=>id===ns || id.startsWith(ns+'.')),
      'Publisher does not own every application namespace in this snapshot');
  return Object.freeze({keyId,expiresAt,trustId});
}

export function verifySnapshot(file,signature,trust,options={}) {
  const {now} = fields(options,[],['now'],'Invalid publisher verification options');
  return verifyPublisher(readSnapshot(file),signature,trust,now);
}
