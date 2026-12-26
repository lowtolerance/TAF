import {createHash} from 'node:crypto';
import {closeSync,constants,fstatSync,fsyncSync,lstatSync,openSync,unlinkSync,writeFileSync} from 'node:fs';
import {dirname} from 'node:path';
import {isProxy} from 'node:util/types';
import {check,digest,PackageError,regular} from '../packages/files.js';
import {checkDirectory,snapshotPath} from '../registry/paths.js';
import {version} from '../services/versions.js';

const invalid = 'Invalid permission audit event';
const damaged = 'Permission audit changed or damaged. Check the retained checkpoint';
const busy = 'Permission audit locked by another writer';
const first = '0'.repeat(64);
const principal = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/;
const dotted = /^[a-z][a-z0-9-]{0,47}(?:\.[a-z][a-z0-9-]{0,47})+$/;
const hex = /^[a-f0-9]{64}$/;
const service = /^[a-z][a-z0-9-]{0,47}$/;
const fields = {
  action:/^(review|apply|launch|service|close|revoke)$/,
  outcome:/^(allowed|denied|failed|committed)$/,
  actor:principal, tenant:principal, app:dotted, version, sha256:hex, reviewId:hex,
  publisher:dotted, keyId:hex, source:dotted, snapshot:hex, trustId:hex, storeId:hex,
  service, operation:service, grants:null, previousGrants:null,
  peer:dotted, intent:service, intentVersion:/^[1-9][0-9]{0,4}$/,
  reason:/^[A-Z][A-Z0-9_]{0,63}$/,
};

function plain(input,allowed) {
  check(input && typeof input==='object' && !isProxy(input) &&
    [Object.prototype,null].includes(Object.getPrototypeOf(input)) &&
    Reflect.ownKeys(input).every(k=>Object.hasOwn(allowed,k)),invalid);
  for (const key of Object.keys(allowed)) {
    const field = Object.getOwnPropertyDescriptor(input,key);
    if (field) check(field.enumerable && Object.hasOwn(field,'value'),invalid);
  }
}

function grants(input) {
  check(!isProxy(input) && Array.isArray(input) && input.length<=32 &&
    Reflect.ownKeys(input).length===input.length+1,invalid);
  const names = new Set();
  for (let i=0;i<input.length;i++) {
    const field = Object.getOwnPropertyDescriptor(input,i);
    const name = field?.value;
    check(field?.enumerable && typeof name==='string' && service.test(name) && !names.has(name),invalid);
    names.add(name);
  }
  return Object.freeze([...names].sort());
}

// Only bounded host-selected identifiers enter the file. Never serialize
// a request, service value, exception or unreviewed application object.
function normalize(input) {
  plain(input,fields);
  check(['action','outcome','actor','app'].every(k=>Object.hasOwn(input,k)),invalid);
  const event = {};
  for (const [key,rule] of Object.entries(fields)) {
    if (!Object.hasOwn(input,key)) continue;
    const value = input[key];
    if (rule===null) event[key] = grants(value);
    else {
      check(typeof value==='string' && value.length<=128 && rule.test(value),invalid);
      event[key] = value;
    }
  }
  return Object.freeze(event);
}

function entry(seq,timestamp,previous,event) {
  check(Number.isSafeInteger(timestamp) && timestamp>=0,invalid);
  const data = {seq,timestamp,previous,event};
  const hash = digest('taf-permission-audit-v1\n'+JSON.stringify(data));
  return Object.freeze({...data,hash});
}

function local(work) {
  try { return work(); }
  catch (error) {
    if (error instanceof PackageError) throw error;
    throw new PackageError('Unable to access local permission audit');
  }
}

// A cooperating writer fsyncs each decision before returning. Preserve the
// last verified prefix in this handle. Keep a checkpoint outside the log to
// detect truncation or a complete rewrite after the host has restarted.
export function openPermissionAudit(file,options={}) {
  plain(options,{maxBytes:true});
  const maxBytes = Object.hasOwn(options,'maxBytes') ? options.maxBytes : 4*1024*1024;
  check(Number.isSafeInteger(maxBytes) && maxBytes>0 && maxBytes<=16*1024*1024,'Invalid permission audit byte limit');
  const path = snapshotPath(file), lock = path+'.lock', dir = dirname(path);
  const entries = [];
  let size = 0, snapshot;
  const prefix = createHash('sha256');

  // Hash the known prefix instead of parsing old JSON for every append.
  // Parse other writers' entries before accepting their new chain head.
  function load() {
    const info = lstatSync(path,{throwIfNoEntry:false});
    if (!info) {
      check(size===0,damaged);
      return;
    }
    check(info.nlink===1 && info.size>=size,damaged);
    const bytes = regular(path,maxBytes);
    check(bytes.length>=size && digest(bytes.subarray(0,size))===prefix.copy().digest('hex'),damaged);
    if (bytes.length===size) return info;
    const added = [];
    let last = entries.at(-1)?.hash ?? first;
    for (let offset=size;offset<bytes.length;) {
      const end = bytes.indexOf(10,offset);
      check(end>offset && end-offset<=8192,damaged);
      // Canonical ASCII and LF only, including on Windows. Exact equality
      // also rejects duplicate or unexpected keys, invalid UTF-8 and BOMs.
      const raw = bytes.toString('latin1',offset,end);
      let next;
      try {
        const data = JSON.parse(raw);
        next = entry(entries.length+added.length+1,data.timestamp,last,normalize(data.event));
      } catch { throw new PackageError(damaged); }
      check(JSON.stringify(next)===raw,damaged);
      added.push(next);
      last = next.hash;
      offset = end+1;
    }
    prefix.update(bytes.subarray(size));
    size = bytes.length;
    for (const item of added) entries.push(item);
    snapshot = undefined;
    return info;
  }

  function append(event) {
    const before = load();
    const next = entry(entries.length+1,Date.now(),entries.at(-1)?.hash ?? first,event);
    const line = Buffer.from(JSON.stringify(next)+'\n');
    check(size+line.length<=maxBytes,'Permission audit full. Archive and rotate under operator control');
    const fd = openSync(path,before ? constants.O_WRONLY|constants.O_APPEND : 'ax',0o600);
    try {
      const stat = fstatSync(fd);
      check(stat.isFile() && stat.nlink===1 && stat.size===size &&
        (!before || (before.ino===stat.ino && before.dev===stat.dev)),damaged);
      writeFileSync(fd,line);
      fsyncSync(fd);
      const after = lstatSync(path);
      check(after.nlink===1 && after.ino===stat.ino && after.dev===stat.dev && after.size===size+line.length,damaged);
    } finally { closeSync(fd); }
    if (!before && process.platform!=='win32') {
      const parent = openSync(dir,'r');
      try { fsyncSync(parent); } finally { closeSync(parent); }
    }
    prefix.update(line);
    size += line.length;
    entries.push(next);
    snapshot = undefined;
    return next;
  }

  function observe() {
    checkDirectory(dir);
    check(!lstatSync(lock,{throwIfNoEntry:false}),busy);
    load();
  }
  local(()=>observe());
  return Object.freeze({
    read:()=>local(()=>{
      observe();
      return snapshot ??= Object.freeze(entries.slice());
    }),
    record:input=>local(()=>{
      const event = normalize(input);
      checkDirectory(dir);
      let fd;
      try { fd = openSync(lock,'wx',0o600); }
      catch (error) {
        if (error.code==='EEXIST') throw new PackageError(busy);
        throw error;
      }
      try { return append(event); }
      finally {
        try { closeSync(fd); } finally { unlinkSync(lock); }
      }
    }),
  });
}
