import {encodeJSON,parseUniqueJSON} from './json.js';

const maxLink=4096, maxData=2048;
function encode(value) {
  const json=encodeJSON(value,maxData);
  return btoa(String.fromCharCode(...new TextEncoder().encode(json)))
    .replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}

// Public data only. The caller supplies a trusted page address separately
// from every incoming link. A fragment can be moved between offline copies.
export function createShareLinks({app,baseURL,version=1}) {
  if (typeof app!=='string'||app.length>128||
      !app.split('.').every(s=>/^[a-z][a-z0-9-]{0,47}$/.test(s))||
      !Number.isSafeInteger(version)||version<1) throw TypeError('Invalid share namespace');
  let base='';
  if (baseURL!==undefined) {
    const url=new URL(baseURL);
    if (url.username||url.password||url.protocol!=='https:'&&
        !(url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)))
      throw TypeError('Expected a public HTTPS page or a loopback preview');
    base=url.origin+url.pathname;
  }
  const prefix='#taf/'+app+'/'+version+'/';
  function href(state) {
    const link=base+prefix+encode(state);
    if (link.length>maxLink) throw RangeError('Share link too long');
    return link;
  }
  function read(link,validate) {
    if (typeof link!=='string'||link.length>maxLink||typeof validate!=='function') return;
    const fragment=link.startsWith('#')?link:base&&link.startsWith(base+prefix)?link.slice(base.length):'';
    if (!fragment.startsWith(prefix)) return;
    const data=fragment.slice(prefix.length);
    if (!/^[A-Za-z0-9_-]+$/.test(data)) return;
    try {
      const raw=atob(data.replaceAll('-','+').replaceAll('_','/'));
      if (raw.length>maxData) return;
      const json=new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(raw,c=>c.charCodeAt(0)));
      const state=parseUniqueJSON(json,'Duplicate share field');
      if (encode(state)!==data) return;
      // Validators cannot rewrite the value handed to the caller.
      if (validate(JSON.parse(json))===true) return state;
    } catch { /* Invalid or incompatible public input never launches an action. */ }
  }
  return Object.freeze({href,read});
}
