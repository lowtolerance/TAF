// Inlined in generated desktop modules. Keep the origin under host control.
export async function fetchInt(path,signal,port=8787) {
  const response=await fetch('http://127.0.0.1:'+port+path,{
    signal,redirect:'manual',headers:{'Accept-Encoding':'identity'}
  });
  const size=response.headers.get('content-length');
  if (response.status!==200||! /^[1-4]$/.test(size)||response.headers.has('content-encoding')) {
    await response.body?.cancel();
    throw response.status===200?0:response.status;
  }
  const body=await response.text();
  if (body.length!==Number(size)||!/^[0-9]+$/.test(body)) throw 0;
  return Number(body);
}

// Generated calls carry a validated, literal HTTPS endpoint and selector.
export async function fetchJSON(spec,signal) {
  const [url,selector]=spec.split('|');
  const response=await fetch(url,{signal,redirect:'manual',credentials:'omit',
    headers:{Accept:'application/json','Accept-Encoding':'identity','User-Agent':'TAF-Embedded/14'}});
  try {
    if (response.status!==200) throw response.status;
    if (!/^application\/(?:[\w.+-]+\+)?json(?:\s*;|$)/i.test(response.headers.get('content-type')??'')||
        response.headers.has('content-encoding')||Number(response.headers.get('content-length'))>16384) throw 0;
    const bytes=new Uint8Array(16384);
    let length=0;
    for await (const chunk of response.body) {
      if (chunk.length>bytes.length-length) throw 0;
      bytes.set(chunk,length);
      length+=chunk.length;
    }
    const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes.subarray(0,length));
    let depth=0,quoted=false;
    for (let i=0;i<text.length;i++) {
      const c=text[i];
      if (quoted&&c==='\\') i++;
      else if (c==='"') quoted=!quoted;
      else if (!quoted&&(c==='{'||c==='[')) { if (++depth>12) throw 0; }
      else if (!quoted&&(c==='}'||c===']')) depth--;
    }
    let value=JSON.parse(text);
    if (selector.startsWith('@')) {
      const fields=[];
      for (const item of selector.slice(1).split(';')) {
        const [format,path]=item.split(':');
        const [kind,width,guard,row]=format.split(',');
        if (+guard>=0 && +fields[+guard]<=+row) { fields.push(''); continue; }
        let part=value;
        for (const key of path?path.split('.'):[]) {
          if (!part||typeof part!=='object'||!Object.hasOwn(part,key)||
              (Array.isArray(part)&&!/^\d+$/.test(key))) throw 0;
          part=part[key];
        }
        if (kind==='a'&&Array.isArray(part)) fields.push(String(Math.min(+width,part.length)));
        else if (kind==='t'&&typeof part==='string') {
          if (!part.isWellFormed()) throw 0;
          let text='',used=0,count=0;
          for (const ch of part.replace(/[\p{Cc}\u2028-\u202e\u2066-\u2069]/gu,'?')) {
            const c=ch.codePointAt(0);
            used+=c<128?1:c<2048?2:c<65536?3:4;
            if (++count>+width||used>160) break;
            text+=ch;
          }
          fields.push(text);
        } else if (kind==='d'&&Number.isFinite(part)) {
          const scale=10**width,units=Math.round(Math.abs(part)*scale);
          if (units>=10000*scale) throw 0;
          const fraction=+width?'.'+String(units%scale).padStart(+width,'0'):'';
          fields.push((part<0&&units?'-':'')+Math.floor(units/scale)+fraction);
        } else throw 0;
      }
      return fields;
    }
    for (const key of selector.split('.')) {
      if (!value||typeof value!=='object'||!Object.hasOwn(value,key)||
          (Array.isArray(value)&&!/^\d+$/.test(key))) throw 0;
      value=value[key];
    }
    if (typeof value==='boolean') return Number(value);
    if (!Number.isInteger(value)||value<0||value>9999) throw 0;
    return value;
  } finally {
    if (!response.bodyUsed) await response.body?.cancel();
  }
}
