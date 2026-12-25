// Gopher, Gemini and Finger. Three small protocols from outside the web, each a
// single question and answer over one socket. Menus become ordinary pages.
import net from 'node:net';
import tls from 'node:tls';
import {createHash} from 'node:crypto';
import {escapeHTML as e} from './html.js';

function ask(url,port,question,{signal,limit,lookup},secure) {
  return new Promise((resolve,reject)=>{
    const host = url.hostname.replace(/^\[|\]$/g,''), options = {host,port,lookup,signal};
    let certificate, size = 0;
    const chunks = [];
    const socket = secure ? tls.connect({...options,servername:net.isIP(host) ? undefined : host,rejectUnauthorized:false,minVersion:'TLSv1.2'},()=>{
      certificate = socket.getPeerCertificate();
      const wrong = secure(certificate);
      if (wrong) { socket.destroy(); reject(wrong); return; }
      socket.write(question);
    }) : net.connect(options,()=>socket.write(question));
    const done = truncated=>resolve({data:Buffer.concat(chunks),truncated});
    socket.on('data',chunk=>{
      chunks.push(chunk);
      size += chunk.length;
      if (size > limit) { done(true); socket.destroy(); }
    });
    socket.on('end',()=>done(false));
    socket.on('close',()=>done(false));
    socket.on('error',error=>size ? done(true) : reject(error));
    signal.addEventListener('abort',()=>socket.destroy(),{once:true});
  });
}
const page = (title,body)=>Buffer.from('<!doctype html><title>'+e(title)+'</title><meta name=taf-page content=terminal>'+body);
const answer = (url,data,type,truncated = false)=>({url,status:200,type,disposition:'',data,truncated});
const line = s=>s.replace(/[\r\n\0\t]/g,' ');

const KINDS = {0:'TXT',1:'DIR',2:'CSO',3:'ERR',4:'HQX',5:'ZIP',6:'UUE',7:'ASK',8:'TEL',9:'BIN',g:'GIF',I:'IMG',h:'WEB',s:'SND',d:'DOC',p:'PNG',';':'MOV'};

export async function gopher(url,context) {
  const port = +(url.port || 70);
  let path;
  try { path = decodeURIComponent(url.pathname.slice(1)); } catch { path = url.pathname.slice(1); }
  const kind = path[0] ?? '1';
  let selector = path.slice(1);
  // A search arrives either as %09terms or as an ordinary query from our form.
  const query = url.searchParams.get('q');
  if (kind === '7' && query === null && !selector.includes('\t'))
    return answer(url,page('Search '+url.host,'<h1>Search '+e(url.host)+'</h1><form action="'+e(url.href)+'"><input name=q size=40 autofocus> <button>Search</button></form>'),'text/html; charset=utf-8');
  if (port === 70 || port > 1023 || port === 7070) { /* the usual places */ } else throw new context.NetError('Port not allowed','Gopher runs on port 70 or above 1023.');
  if (query !== null && kind === '7') selector += '\t'+query;
  else selector += kind === '7' ? '' : url.search;
  const {data,truncated} = await ask(url,port,selector.replace(/[\r\n\0]/g,'')+'\r\n',context);
  if ('045679s;d'.includes(kind) && kind !== '7')
    return answer(url,data,kind === '0' ? 'text/plain' : 'application/octet-stream',truncated);
  if ('gIp'.includes(kind)) return answer(url,data,kind === 'g' ? 'image/gif' : 'image/x-unknown',truncated);
  if (kind === 'h') return answer(url,data,'text/html',truncated);
  let out = '', text;
  try { text = new TextDecoder('utf-8',{fatal:true}).decode(data); } catch { text = data.toString('latin1'); }
  for (const row of text.split(/\r?\n/)) {
    if (row === '.' || !row) continue;
    const t = row[0], [label = '',target = '',host = '',where = '70'] = row.slice(1).split('\t');
    if (t === 'i' || t === '3' || !host) { out += '      '+e(label)+'\n'; continue; }
    const web = /^\/?URL:(.+)$/i.exec(target);
    const href = web ? web[1] : t === '8' || t === 'T' ? 'telnet://'+host+':'+(parseInt(where) || 23)
      : 'gopher://'+host+(parseInt(where) === 70 ? '' : ':'+parseInt(where))+'/'+t+target.split('').map(c=>/[\w./~-]/.test(c) ? c : encodeURIComponent(c)).join('');
    out += '<b>'+(KINDS[t] ?? ' ? ')+'</b>   <a href="'+e(href)+'">'+e(label || target)+'</a>\n';
  }
  return answer(url,page(url.host+(selector ? ' '+line(selector) : ''),'<pre>'+out+'</pre>'),'text/html; charset=utf-8',truncated);
}

export async function finger(url,context) {
  const port = +(url.port || 79);
  if (port !== 79 && port < 1024) throw new context.NetError('Port not allowed','Finger runs on port 79.');
  const user = decodeURIComponent(url.username || url.pathname.slice(1));
  const {data,truncated} = await ask(url,port,line(user)+'\r\n',context);
  return answer(url,data,'text/plain',truncated);
}

export function gemtext(source) {
  let out = '', pre = false, list = false, title = '';
  for (const raw of source.split(/\r?\n/)) {
    if (raw.startsWith('```')) { if (list) { out += '</ul>'; list = false; } out += pre ? '</pre>' : '<pre>'; pre = !pre; continue; }
    if (pre) { out += e(raw)+'\n'; continue; }
    const item = raw.startsWith('* ');
    if (list && !item) { out += '</ul>'; list = false; }
    const link = /^=>\s*(\S+)\s*(.*)$/.exec(raw), head = /^(#{1,3})\s*(.+)$/.exec(raw);
    if (link) out += '<div>→ <a href="'+e(link[1])+'">'+e(link[2] || link[1])+'</a></div>';
    else if (head) { title ||= head[2]; out += '<h'+head[1].length+'>'+e(head[2])+'</h'+head[1].length+'>'; }
    else if (item) { if (!list) { out += '<ul>'; list = true; } out += '<li>'+e(raw.slice(2)); }
    else if (raw[0] === '>') out += '<blockquote>'+e(raw.slice(1).trim())+'</blockquote>';
    else out += raw.trim() ? '<div>'+e(raw)+'</div>' : '<br>';
  }
  return page(title || 'Gemini page',out+(pre ? '</pre>' : '')+(list ? '</ul>' : ''));
}

// Gemini servers sign their own certificates. Trust the first one seen for this
// session and stop if it changes.
export async function gemini(first,context) {
  let url = first;
  for (let hop = 0; hop < 6; hop++) {
    context.checkHost(url);
    const port = +(url.port || 1965);
    if (port < 1024) throw new context.NetError('Port not allowed','Gemini runs on port 1965.');
    const {data,truncated} = await ask(url,port,url.href.replace(/#.*$/,'')+'\r\n',context,certificate=>{
      const print = certificate?.raw && createHash('sha256').update(certificate.raw).digest('hex'), known = context.certificates.get(url.host);
      if (!print) return new context.NetError('Connection not secure',url.host+' did not show a certificate.');
      if (known && known !== print) return new context.NetError('Certificate changed',url.host+' showed a different certificate than earlier in this session, so the page was not loaded.');
      if (context.certificates.size < 2000) context.certificates.set(url.host,print);
    });
    const end = data.indexOf('\n'), [,status,meta = ''] = /^(\d\d)\s?(.*?)\r?$/.exec(data.toString('utf8',0,Math.max(0,Math.min(end,1100)))) ?? [];
    if (!status) throw new context.NetError('Not a Gemini page',url.host+' gave an answer this browser cannot read.');
    if (status[0] === '1') return answer(url,page('Question','<h1>'+e(url.host)+' asks</h1><p>'+e(meta)+'<form action="'+e(url.href.split('?')[0])+'" data-gemini><input name=q size=40 autofocus'+(status === '11' ? ' type=password' : '')+'> <button>Send</button></form>'),'text/html; charset=utf-8');
    if (status[0] === '2') {
      const body = data.subarray(end+1), type = meta || 'text/gemini';
      return type.startsWith('text/gemini') ? answer(url,gemtext(new TextDecoder(/charset=([\w-]+)/i.exec(type)?.[1] === 'us-ascii' ? 'utf-8' : 'utf-8').decode(body)),'text/html; charset=utf-8',truncated) : answer(url,body,type,truncated);
    }
    if (status[0] === '3') {
      const next = new URL(meta,url);
      if (next.protocol !== 'gemini:') throw new context.NetError('Redirect not followed',url.host+' tried to open '+next.href);
      url = next;
      continue;
    }
    throw new context.NetError(status[0] === '6' ? 'Certificate needed' : 'Page not available',url.host+' answered '+status+(meta ? ': '+meta.slice(0,200) : ''));
  }
  throw new context.NetError('Too many redirects',first.host+' keeps sending the browser in circles.');
}
