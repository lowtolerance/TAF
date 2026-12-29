import {startupAssets,representation} from './startup-assets.js';
import {compressors} from './compression.js';
import {admissions} from './admission.js';
import {StreamServer,attachStream} from './stream-socket.js';
import {encodePCM} from './pcm-codec.js';
// Disposable browser host. Keep it on loopback and use real account IDs in a BBS.
import {createServer} from 'node:http';
import {createServer as createTLS} from 'node:https';
import {createHash, randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {attachWebTransport} from '@lowtolerance/taf/transport/web';
import {TerminalSession} from '@lowtolerance/taf/session';
import {validPCM} from './web-audio.js';

const path=name=>fileURLToPath(new URL(name,import.meta.url));
const integer=(x,min,max)=>Number.isInteger(x) && x>=min && x<=max;

// Use the transport's bounded input channel. No arbitrary JSON object is
// posted into the host queue, and no event carries a file, account or command.
function normalize({name,ch,id,phase,col,row,dx,dy,buttons}) {
  if (name==='blur') return {name};
  if (name==='mouse' && integer(dx,-2048,2048) && integer(dy,-2048,2048) && integer(buttons,0,31))
    return {name,dx,dy,buttons};
  if (name==='touch' && integer(id,0,1) && ['down','move','up','cancel'].includes(phase) &&
      integer(col,0,299) && integer(row,0,119)) return {name,id,phase,col,row};
  if (!['press','release','tap'].includes(phase)) return;
  if (name==='char' && typeof ch==='string' && /^[a-z1-8 ]$/.test(ch)) return {name,ch,phase};
  if (['tab','enter','escape','up','down','left','right','pageup','pagedown','f5','f9'].includes(name))
    return {name,phase};
}

export async function serve(game,{boardOrigin,publicOrigin,mount='/',listenPort=0,stream=process.platform==='win32' || process.env.TAF_TEST_STREAM==='1',benchmark}={}) {
  if(publicOrigin!==undefined && (!boardOrigin || benchmark || !integer(listenPort,1024,65535)))
    throw Error('A proxied game requires a board and a dedicated loopback port');
  if(mount!=='/' && mount!=='/taf-quake/')throw Error('Invalid game mount');
  const access=boardOrigin===undefined?null:admissions(boardOrigin,publicOrigin);
  const [{outputFiles},html]=await Promise.all([
    build({entryPoints:{'pixel-worker':path('pixel-worker.js'),client:path('client.js'),worklet:path('../../packages/audio/src/web/worklet.js')},
      define:{TAF_STREAM:JSON.stringify(stream)},outdir:'.',bundle:true,minify:true,write:false,format:'esm',platform:'browser',
      alias:{'@lowtolerance/taf/audio':path('../../src/services/audio.js')}}),
    readFile(path('client.html')),
  ]);
  const assets=startupAssets(outputFiles,html);
  let url,authority;
  const allowed=req=>req.headers.host===authority && (!benchmark || benchmark.authorize(req));
  const server=benchmark?.tls?createTLS(benchmark.tls):createServer();
  server.on('request',(req,res)=>{
    if(!allowed(req))return res.writeHead(404).end();
    if(benchmark?.occupied && req.method==='GET' && req.url==='/benchmark-running')
      return res.writeHead(200,{'Cache-Control':'no-store','Content-Type':'application/json'}).end(JSON.stringify(benchmark.occupied()));
    if(benchmark && req.method==='GET' && req.url==='/benchmark-ping')
      return res.writeHead(204,{'Cache-Control':'no-store'}).end();
    if(stream && req.url==='/output')return attachStream(req,res,url,peers);
    if (req.method!=='GET' || !assets.has(req.url))
      return res.writeHead(404).end();
    const {headers,body}=representation(assets.get(req.url),req.headers['accept-encoding']);
    res.writeHead(200,{
      ...headers,
      'Content-Security-Policy':"default-src 'none'; script-src 'self'; worker-src 'self'; media-src blob:; style-src 'unsafe-inline'; connect-src 'self' "+url.replace(/^http/,'ws')+"; frame-ancestors "+(boardOrigin??"'none'"),
      'Content-Type':req.url==='/' ? 'text/html; charset=utf-8' : 'text/javascript',
      'X-Content-Type-Options':'nosniff',
    });
    res.end(body);
  });

  let pool;
  const peers=new Map(), jobs=new Set();
  const wss=attachWebTransport({
    server,WebSocketServer:StreamServer,allowEvents:true,
    verifyClient:({origin,req})=>origin===url && allowed(req) &&
      /^tafquake-[a-f0-9]{32}$/.test(req.headers['sec-websocket-protocol']??'') && (!access || access.has(req.headers['sec-websocket-protocol'])) && peers.size<16,
    resolvePeer:req=>req.peer,
  },transport=>{
    const {socket,id}=peers.get(transport.remote);
    const peer=peers.get(transport.remote);
    peer.started=true;
    peer.account?.started();
    peer.offered=false;
    transport.caps.kittyGraphics=true;
    const session=new TerminalSession(transport);
    const sample=benchmark?.measure?.();
    let consent=false, revision=0;
    transport.on('event',event=>{
      if (event.name==='refresh') { revision++; return; }
      if (event.name==='sound') { consent=event.enabled===true; return; }
      const item=normalize(event);
      if (item) {
        session.post(item);
        if(benchmark && event.phase==='press' && integer(event.probe,1,1000000) && socket.readyState===1 && socket.bufferedAmount<65536)
          socket.send(JSON.stringify({probe:event.probe,host:sample?.read()}));
      }
    });
    if(benchmark)socket.once('close',()=>benchmark.disconnected(id));
    function audioSink(pcm) {
      if (!consent || !validPCM(pcm) || socket.readyState!==1 || socket.bufferedAmount>65536) {
        sample?.rejectAudio();
        return false;
      }
      socket.send(encodePCM(pcm));
      return true;
    }
    function pixelSink(bytes) {
      if(bytes.length>1)sample?.frame(socket.bufferedAmount);
      if (socket.readyState!==1 || (bytes.length>1 && socket.bufferedAmount>131072)) {
        sample?.rejectVideo();
        return false;
      }
      socket.send(bytes);
      return true;
    }
    function announce(message,mode,fps,elapsedMs) {
      if (socket.readyState===1 && socket.bufferedAmount<262144)
        socket.send(JSON.stringify({message,mode,fps,elapsedMs}));
    }
    const job=Promise.resolve().then(()=>game.run(session,{
      compressDelta:access && process.platform==='linux' ? (pool??=compressors()).encode : undefined,
      id,name:peer.account?.name??'P'+id.slice(0,7),audioSink,pixelSink,webRegion:true,deltaPixels:true,refresh:()=>revision,
      progress:(message,ms)=>announce(message,'loading',undefined,ms),
      notice:message=>announce(message),
      lobby:()=>announce('Connected','lobby'),
      ready:({pid,fps})=>{peer.account?.ready({pid,fps});return pid ? announce('Playing','playing',fps) : announce('Watching','watching',fps);},
    }))
      .catch(error=>{if(!session.closed) console.error('TAF-Quake session failed',error);})
      .finally(()=>{jobs.delete(job); session.close();});
    jobs.add(job);
    return job;
  });
  // The random browser secret belongs to one tab. Only a derived ID reaches
  // the save store. A request-local key distinguishes simultaneous sockets.
  wss.prependListener('connection',(socket,req)=>{
    const account=access?.claim(socket.protocol,socket);
    if(access && !account)throw Error('Unadmitted visitor');
    const id=account?.id??createHash('sha256').update(socket.protocol).digest('hex');
    req.peer=randomUUID();
    const peer={socket,id,account,offered:false};
    peers.set(req.peer,peer);
    if(stream)socket.once('message',data=>{
      // This listener precedes the transport's hello handling.
      let hello;
      try {hello=JSON.parse(data.toString());}catch{return;}
      if(!peer.started && hello?.t==='output'){
        peer.offered=true;
        socket.send(JSON.stringify({offer:req.peer}));
        socket.prependOnceListener('message',next=>{
          let ack;
          try {ack=JSON.parse(next.toString());}catch{return;}
          if(!peer.started && peer.offered===false && peer.response && ack?.t==='hello' && ack.stream===true)
            socket.output=peer.response;
          else peer.response?.end();
        });
      }
    });
    socket.once('close',()=>peers.delete(req.peer));
  });
  await new Promise((ok,fail)=>{
    server.once('error',fail);
    server.listen(benchmark?32123:listenPort,benchmark?.tls && !benchmark.localPeer?'10.189.91.1':'127.0.0.1',()=>{server.off('error',fail);ok();});
  });
  url=publicOrigin??benchmark?.origin??'http://127.0.0.1:'+server.address().port;
  authority=new URL(url).host;
  return {
    url,
    admit:access && (account=>{
      const {key,...visit}=access.issue(account);
      return {...visit,url:url+mount+'#'+key};
    }),
    async close() {
      access?.close();
      const stopped=new Promise(resolve=>server.close(resolve));
      wss.close();
      for(const {socket} of peers.values()) socket.terminate();
      await Promise.allSettled(jobs);
      await pool?.close();
      await game.close();
      await stopped;
    },
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const [engine,dataDir,saveDir,map,port]=process.argv.slice(2);
  if (!saveDir) throw Error('Usage: node examples/taf-quake/web.js ENGINE DATADIR SAVEDIR [MAP] [PORT]');
  const {createQuake}=await import('./index.js');
  const game=await createQuake({engine,dataDir,saveDir,map,port:port ? Number(port) : undefined});
  try {
    const host=await serve(game);
    console.log('TAF-Quake listening on '+host.url);
    let closing;
    const stop=()=>closing ??= host.close();
    process.once('SIGINT',stop);
    process.once('SIGTERM',stop);
  } catch(error) {await game.close(); throw error;}
}
