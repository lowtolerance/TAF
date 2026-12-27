import {isProxy} from 'node:util/types';
import {fields} from '../security/resources.js';
import {validMediaType} from './exchange.js';

const contracts = new WeakSet();
const ports = new WeakMap();

export function list(input,limit) {
  if (!Array.isArray(input) || isProxy(input) || input.length>limit ||
      Reflect.ownKeys(input).length!==input.length+1) throw TypeError('Invalid intent list');
  return Array.from({length:input.length},(_,i)=>{
    const field = Object.getOwnPropertyDescriptor(input,i);
    if (!field?.enumerable || !Object.hasOwn(field,'value')) throw TypeError('Expected a dense list');
    return field.value;
  });
}

export function defineIntent(options) {
  const {app,action,version,input,output,accepts=[],requiresDocument=false} =
    fields(options,['app','action','version','input','output','accepts','requiresDocument']);
  const types = list(accepts,16);
  if (typeof app!=='string' || app.length>128 || !/^[a-z][a-z0-9-]{0,47}(?:\.[a-z][a-z0-9-]{0,47})+$/.test(app) ||
      typeof action!=='string' || !/^[a-z][a-z0-9-]{0,47}$/.test(action) ||
      !Number.isInteger(version) || version<1 || version>65535 ||
      typeof input!=='function' || typeof output!=='function' ||
      typeof requiresDocument!=='boolean' || (requiresDocument && !types.length) ||
      !types.every(validMediaType) || new Set(types).size!==types.length)
    throw TypeError('Invalid intent contract');
  const contract = Object.freeze({app,action,version,input,output,requiresDocument,accepts:Object.freeze(types)});
  contracts.add(contract);
  return contract;
}

export function key(contract) {
  if (!contracts.has(contract)) throw TypeError('Expected an intent contract');
  return contract.app+'/'+contract.action+'@'+contract.version;
}

// Only the actual view entered by a signed host can acquire a port. Passing
// services to an ordinary child or copying a view cannot mint a new identity.
export function intentsFor(ui) {
  const port = ports.get(ui);
  if (!port) throw Error('Intent service unavailable');
  return port;
}
export async function withPort(ui,port,fn) {
  if (ports.has(ui)) throw Error('Intent service already bound');
  ports.set(ui,port);
  try { return await fn(ui); }
  finally { ports.delete(ui); }
}

// Standard actions use a small status reply. Document references are
// capabilities held by the host, never path components or payload fields.
const status = value=>value==='opened' || value==='cancelled';
export function openItem(app) {
  return defineIntent({app,action:'open',version:1,output:status,
    input:value=>typeof value==='string' && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(value)});
}
function exchange(app,action,accepts,version) {
  return defineIntent({app,action,version,input:value=>value===null,
    output:status,accepts,requiresDocument:true});
}
export function viewDocument(app,accepts,version=1) {
  return exchange(app,'view-document',accepts,version);
}
export function pasteClipboard(app,accepts,version=1) {
  return exchange(app,'paste-clipboard',accepts,version);
}
