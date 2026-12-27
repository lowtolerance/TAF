import {createHash} from 'node:crypto';
import {parseUniqueJSON} from '../../src/services/json.js';
import {parseManifest} from '../../src/services/manifest.js';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const invalid=()=>{ throw Error('Invalid Studio project submission.'); };
const decode=value=>{
  if (typeof value!=='string') invalid();
  const bytes=Buffer.from(value,'base64');
  if (bytes.toString('base64')!==value) invalid();
  return bytes;
};
const portable=part=>/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,63}$/.test(part) &&
  !part.endsWith('.') && !/^(?:con|prn|aux|nul|com\d|lpt\d|node_modules)(?:\.|$)/i.test(part);

// Only opaque transport bytes enter. Neither paths on disk nor live JS
// objects supplied by the project are accepted by the privileged process.
export function snapshot(input,app) {
  if (!Buffer.isBuffer(input) || input.length>3*1024*1024) invalid();
  const raw=Buffer.from(input);
  const {schema,files,archive,...extra}=parseUniqueJSON(new TextDecoder('utf-8',{fatal:true}).decode(raw));
  if (schema!==1 || Object.keys(extra).length || !Array.isArray(files) || files.length>128) invalid();
  const bytes=decode(archive);
  if (!bytes.length || bytes.length>1024*1024) invalid();
  const seen=new Map();
  let total=0,manifest,entry=0,test=false;
  for (const pair of files) {
    if (!Array.isArray(pair) || pair.length!==2) invalid();
    const [name,value]=pair;
    if (typeof name!=='string' || name.length>160) invalid();
    const parts=name.split('/');
    if (parts.length>8 || !parts.every(portable)) invalid();
    const path=name.toLowerCase();
    for (let i=1;i<=parts.length;i++) {
      const key=parts.slice(0,i).join('/'), prior=seen.get(key.toLowerCase());
      const leaf=i===parts.length;
      if (prior && (prior.leaf || leaf || prior.key!==key)) invalid();
      seen.set(key.toLowerCase(),{key,leaf});
    }
    const data=decode(value);
    total+=data.length;
    if (total>1024*1024 || data.length>256*1024) invalid();
    if (name==='taf.json') {
      manifest=parseManifest(new TextDecoder('utf-8',{fatal:true}).decode(data),{target:'1.4.0'});
    } else if (name.startsWith('assets/')) continue;
    else if (name==='src/check.mjs' || /^test\/.+\.test\.js$/.test(name)) test=true;
    else if (!/^src\/.+\.[jt]sx?$/.test(name) || /\.d\.ts$/i.test(name)) invalid();
    if (/^src\/app\.[jt]sx?$/.test(path)) entry++;
  }
  if (!manifest || manifest.id!==app || entry!==1 || !test) invalid();
  return {raw,bytes,manifest,sha256:hash(bytes),submission:hash(raw)};
}

import {createAdmission} from '../../examples/studio/admission.js';
import {exercise} from './session.mjs';

// Bound all third-party intake on this supervisor. A revoked or interrupted
// guest retains its slot through OS teardown and can never stage a release.
const admission=createAdmission({concurrency:2,maxQueued:4,timeoutMs:360000,refreshMs:1000,queueTimeoutMs:120000});
export function verify(item,signal,guard,owner) {
  return admission.run(owner,'intake',signal,guard,async (_signal,check)=>{
    for (const phase of ['rebuild','qualify']) {
      check();
      try { await exercise(item.raw,phase); }
      catch { throw Error('Isolated Studio '+phase+' failed.'); }
      check();
    }
  });
}
