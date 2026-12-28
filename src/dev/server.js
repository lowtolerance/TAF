import { character } from '../session/character.js';
import { shiftable } from '../term/input.js';
import { normalizePointer } from '../session/mouse.js';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFileSync, watch as watchFiles } from 'node:fs';
import { isAbsolute, relative, sep } from 'node:path';
import { networkInterfaces } from 'node:os';
import { Worker } from 'node:worker_threads';
import { maxCols, maxRows } from './web/responsive.js';
import { examples, manifest } from './project.js';
import { samples } from './samples.js';

// A browser link can only select an installed example already in this
// preview. Never accept an import path or expose a local project binding.
function linkedViews(apps) {
  const links = new Map();
  for (const name of ['office','stepdeck','studio']) {
    const bundled = examples.find(app=>app.path==='examples/'+name+'/app.js');
    if (!bundled) continue;
    const index = apps.findIndex(app=>app.entry===bundled.entry && app.exportName==='default');
    if (index < 0) continue;
    const root = '/'+name;
    links.set(root,index);
    if (name==='office') {
      for (const kind of ['write','grid','deck','base']) links.set(root+'/'+kind,index);
    } else if (name==='stepdeck') {
      for (let i=1;i<=4;i++) links.set(root+'/pattern/'+i,index);
    } else {
      for (const path of [root,...samples.map(([,folder])=>root+'/project/'+folder)]) {
        links.set(path,index);
        for (const tab of ['files','preview','tree','trace','stats','tools']) links.set(path+'/'+tab,index);
      }
    }
  }
  return links;
}

const assets = new Map([
  ['/effects.js',['text/javascript','../../term/effects.js']], ['/effect-preview.js',['text/javascript','effect-preview.js']],
  ['/glyph.js',['text/javascript','glyph.js']], ['/cp437.js',['text/javascript','../../term/cp437.js']],
  ['/mark.svg',['image/svg+xml','mark.svg']],
  ['/', ['text/html','index.html']], ['/client.js',['text/javascript','client.js']],
  ['/style.css',['text/css','style.css']],
  ['/percussion.js',['text/javascript','percussion.js']],
  ['/gamepad.js',['text/javascript','gamepad.js']],
  ['/touch.js',['text/javascript','touch.js']],
  ['/responsive.js',['text/javascript','responsive.js']],
  ['/painter.js',['text/javascript','painter.js']],
]);
const keyNames = new Set(['enter','tab','backtab','escape','left','right','up','down','pageup',
  'pagedown','home','end','delete','insert','backspace', ...Array.from({length:12}, (_,i) => 'f'+(i+1))]);

function validSize(cols, rows) {
  return Number.isInteger(cols) && cols >= 20 && cols <= maxCols &&
    Number.isInteger(rows) && rows >= 8 && rows <= maxRows;
}

function cleanKey(key) {
  if (typeof key?.name !== 'string') return null;
  if (keyNames.has(key.name)) return key.shift === true && shiftable.has(key.name) ?
    {name:key.name,shift:true} : {name:key.name};
  if (key.ctrl === true && /^[a-z]$/.test(key.name)) return {name:key.name,ctrl:true};
  if (key.name === 'char' && typeof key.ch === 'string' && /^[^\x00-\x1f\x7f-\x9f\ud800-\udfff]$/u.test(key.ch))
    return character(key.ch,key);
  return null;
}

function cleanReport(key) {
  if (key?.phase===undefined) return cleanKey(key);
  const {phase,actionRevision}=key;
  if (!Number.isSafeInteger(actionRevision) || actionRevision<1) return null;
  if (phase==='cancel' && key.name==='cancel') return {name:'cancel',phase,actionRevision};
  if (phase!=='press' && phase!=='release') return null;
  const event=cleanKey(key);
  return event && {...event,phase,actionRevision};
}

export function cleanInput(data, drag = false) {
  if (data?.type === 'motion' && Number.isSafeInteger(data.token) && data.token > 0) {
    const {type,token,action,ms} = data;
    if (['play','pause','back','next'].includes(action)) return {type,token,action};
    if (action === 'seek' && Number.isInteger(ms) && ms >= 0 && ms <= 0x7fffffff)
      return {type,token,action,ms};
    return null;
  }
  if (data?.type === 'audio' && typeof data.enabled === 'boolean' &&
      Number.isSafeInteger(data.nonce) && data.nonce > 0)
    return {type:'audio',enabled:data.enabled,nonce:data.nonce};
  if (data?.type === 'export') return {type:'export'};
  if (data?.type === 'touch') {
    const {id,phase,col,row}=data.event ?? {};
    if ((id===0 || id===1) && ['down','move','up','cancel'].includes(phase) &&
        Number.isInteger(col) && col>=0 && col<maxCols && Number.isInteger(row) && row>=0 && row<maxRows)
      return {type:'touch',event:{id,phase,col,row}};
    return null;
  }
  if (data?.type === 'mouse') {
    const event = normalizePointer(data.event,maxCols,maxRows,drag);
    return event ? {type:'mouse',event} : null;
  }
  if (data?.type === 'pointer' && Number.isInteger(data.x) && Number.isInteger(data.y) &&
      data.x>=0 && data.x<maxCols && data.y>=0 && data.y<maxRows)
    return {type:'pointer',x:data.x,y:data.y,double:data.double===true};
  if (data?.type === 'paste' && typeof data.text==='string' && data.text.length>0 && data.text.length<=8192)
    return {type:'paste',text:data.text};
  if (data?.type === 'resize' && validSize(data.cols,data.rows))
    return {type:'resize',cols:data.cols,rows:data.rows};
  if (data?.type === 'keys' && Array.isArray(data.keys) && data.keys.length > 0 && data.keys.length <= 128) {
    const keys = data.keys.map(cleanReport);
    if (keys.every(Boolean)) return {type:'keys',keys};
  }
  return null;
}

function observe(project, changed, hot) {
  let timer;
  const watcher = watchFiles(project,{recursive:true},(_,name) => {
    if (name && (/(^|[\\/])(node_modules|vendor|dist|\.[^\\/]+)([\\/]|$)/.test(name) ||
        !/\.(?:[cm]?[jt]sx?|json)$/i.test(name))) return;
    if (hot) {
      const local = name?.split(sep).join('/');
      if (local && (local.endsWith('.trace.json') || !(local.startsWith('src/') ||
          ['src','tsconfig.json','package.json'].includes(local)))) return;
      return changed(); // Immediately invalidate stale builds. hotProject debounces compilation.
    }
    clearTimeout(timer);
    timer = setTimeout(changed,125);
  });
  watcher.on('error',err => console.error('File watcher stopped:',err.message));
  return () => { clearTimeout(timer); watcher.close(); };
}

// Browser requests can select a registered app by index, never a filename.
// Every stream gets an independent worker and one revocable input capability.
export async function startServer({apps, project, host='127.0.0.1', port=3000, watch=true, allowedHost, studioDirectory,
  debug=false, inspect=false, reader=false, locale, audio, size, hot=false}) {
  if (size !== undefined && (typeof size !== 'string' || !/^[1-9]\d{1,2}x[1-9]\d?$/.test(size) ||
      !validSize(...size.split('x').map(Number))))
    throw RangeError('Expected --size COLSxROWS between 20x8 and '+maxCols+'x'+maxRows);
  if (studioDirectory !== undefined && (host!=='127.0.0.1' || watch || apps.length!==1 ||
      typeof studioDirectory!=='string' || !isAbsolute(studioDirectory)))
    throw Error('Web Studio requires one trusted project on loopback without a watcher.');
  const modules = new Map(Object.entries(audio?.routes ?? {}));
  if (audio && host === '0.0.0.0') throw new Error('Keep --audio on the loopback interface.');
  if (!['127.0.0.1','localhost','0.0.0.0'].includes(host)) throw new Error('Invalid preview host');
  if (typeof debug !== 'boolean') throw TypeError('Expected a boolean debug option');
  if (debug && host === '0.0.0.0') throw new Error('Keep --debug on the loopback interface.');
  if (debug) inspect = true;
  if (inspect && host === '0.0.0.0') throw new Error('Keep --inspect on the loopback interface.');
  if (reader && host === '0.0.0.0') throw new Error('Keep --reader on the loopback interface.');
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new RangeError('Invalid port');
  if (typeof hot !== 'boolean') throw TypeError('Expected a boolean hot option');
  if (hot && (!watch || host==='0.0.0.0' || apps.length!==1 || apps[0].icon==='database' ||
      apps[0].exportName!=='default' || !/^src\/app\.[jt]sx?$/.test(relative(project,apps[0].entry).split(sep).join('/'))))
    throw Error('Use --hot on loopback with one watched default src/app entry and a project tsconfig.json.');
  const clients = new Map(), retiring = new Set();
  function retire(old) {
    if (old.threadId === -1) return;
    const done = new Promise(resolve=>{
      const timer = setTimeout(()=>old.terminate().then(resolve,resolve),hot ? 750 : 100);
      timer.unref();
      old.once('exit',()=>{ clearTimeout(timer); resolve(); });
      old.postMessage({type:'close'});
    });
    retiring.add(done);
    done.then(()=>retiring.delete(done));
  }
  const names = new Set(['localhost','127.0.0.1','[::1]']);
  if (host === '0.0.0.0') {
    if (allowedHost) names.add(allowedHost);
    for (const net of Object.values(networkInterfaces()).flat())
      if (net.family === 'IPv4') names.add(net.address);
  }
  const links = hot || studioDirectory || host==='0.0.0.0' ? new Map() : linkedViews(apps);
  const info = JSON.stringify({version:manifest.version,watch,size,...links.size && {links:Object.fromEntries(links)},...debug && {debug},...hot && {hot},...audio && {audio:audio.module ? true : 'unavailable'},apps:apps.map(({name,path,icon}) => ({name,path,icon}))});
  let revision = 1;

  function connect(res, app, cols, rows, reduced, destination) {
    const id = randomUUID();
    let worker, pulse, uploading, multiTouch, pointerRevision, pointerDrag, updating, generation = 0;
    const drains = new Map();
    let available = false, nonce = 0, enabled = false, serial = 0;
    const requests = new Map();
    function cancelFiles() {
      for (const finish of requests.values()) finish();
    }
    function sound(name,epoch,grant) {
      if (!worker || !available || !enabled || epoch !== generation || grant !== nonce ||
          requests.size >= 8 || !/^[a-z][a-z0-9.-]{0,63}$/.test(name ?? '')) return;
      // Ask the worker for one declared file. No byte arrays travel over
      // the input or frame stream or survive a changed grant.
      return new Promise(resolve => {
        const request = ++serial;
        const finish = bytes => { clearTimeout(timer); requests.delete(request); resolve(bytes); };
        const timer = setTimeout(finish,5000);
        requests.set(request,finish);
        worker.postMessage({type:'soundFile',name,request});
      });
    }
    res.writeHead(200,{'Content-Type':'text/event-stream','X-Accel-Buffering':'no'});
    const send = message => res.write('data: '+JSON.stringify(message)+'\n\n');
    // Acknowledge the two bounded worker streams independently. Unhook
    // both timers and pending HTTP drain listeners when live reload wins.
    function acknowledge(current,type,delay) {
      let timer;
      const schedule = () => {
        timer = setTimeout(() => {
          drains.delete(type);
          if (worker === current) current.postMessage({type});
        },delay);
      };
      drains.set(type,() => { clearTimeout(timer); res.off('drain',schedule); });
      if (res.writableNeedDrain) res.once('drain',schedule);
      else schedule();
    }
    function stop() {
      cancelFiles();
      available = enabled = false;
      nonce = 0;
      for (const cancel of drains.values()) cancel();
      drains.clear();
      const old = worker;
      worker = undefined;
      if (old) retire(old);
    }
    function spawn(files,restore) {
      return new Worker(new URL('./worker.js',import.meta.url),{
        workerData:{app,destination,studioDirectory,cols,rows,debug,generation:generation+1,inspect,reader,reduced,locale,audio:audio?.module,hot,files,restore}, execArgv:[],
      });
    }
    function start() { promote(spawn(),revision); }
    function promote(current,revision,frame,soundReady) {
      stop();
      worker = current;
      multiTouch = false;
      uploading = false;
      pointerRevision = undefined;
      send({type:'ready',id,revision,generation:++generation});
      const fail = message => {
        if (worker !== current) return;
        updating?.exited();
        send({type:'failure',message});
        stop();
      };
      current.on('error',error => fail(error.message));
      current.on('exit',code => fail('App worker exited ('+code+')'));
      function receive(data) {
        if (worker !== current) return;
        // Checkpoints are private to this worker pair. Never forward them
        // over SSE, including delayed replies after a cancelled attempt.
        if (data.type==='checkpoint') return updating?.checkpoint(data);
        if (app.icon==='database' && ['download','database'].includes(data.type)) {
          if (data.type==='database') uploading=false;
          send(data);
          return;
        }
        if (data.type === 'soundAvailable') {
          available = true;
          return send(data);
        }
        if (data.type === 'soundFile') return requests.get(data.request)?.(data.bytes);
        if (data.type === 'audioBatch') {
          if (audio && data.nonce === nonce && data.messages.some(m=>m.op==='revoked')) {
            enabled = false;
            cancelFiles();
          }
          for (const message of data.messages) send({type:'audio',nonce:data.nonce,...message});
          return acknowledge(current,'audioDrain',8);
        }
        if (!['frame','exit','failure'].includes(data.type)) return;
        send(data);
        if (data.type !== 'frame') { updating?.exited(); return stop(); }
        pointerRevision = data.cols === cols && data.rows === rows ? data.pointerRevision : undefined;
        multiTouch = data.multiTouch===true && data.cols===cols && data.rows===rows;
        pointerDrag = data.pointerDrag;
        acknowledge(current,'drain',16);
      }
      current.on('message',receive);
      if (soundReady) receive({type:'soundAvailable'});
      if (frame) receive(frame);
    }
    function disconnect() {
      updating?.close();
      clearInterval(pulse);
      stop();
      clients.delete(id);
    }
    clients.set(id,{
      start, sound,
      canOpen:epoch => app.icon==='database' && worker && !uploading && epoch===generation,
      input(data, epoch) {
        if (!worker || epoch !== generation) return false;
        if (data.type==='motion' && !inspect) return false;
        if (data.type==='audio' && app.icon==='database') return false;
        if (audio && data.type==='audio') {
          if (!available || data.nonce <= nonce) return false;
          cancelFiles();
          enabled = data.enabled;
          nonce = data.nonce;
        }
        if (data.type==='database') uploading=true;
        if (data.type==='export' && app.icon!=='database') return false;
        if (data.type==='pointer' && (app.icon!=='database' || data.x>=cols || data.y>=rows)) return false;
        if (data.type === 'mouse' && (data.event.revision !== pointerRevision ||
            (!pointerDrag && ['move','cancel'].includes(data.event.action)) ||
            data.event.col >= cols || data.event.row >= rows)) return false;
        if (data.type==='touch' && (!multiTouch || data.event.col>=cols || data.event.row>=rows)) return false;
        if (data.type === 'resize') {
          multiTouch = false;
          pointerRevision = undefined;
          ({cols,rows} = data);
        }
        updating?.input();
        worker.postMessage(data);
        return true;
      },
      // Invalidate worker callbacks synchronously. 'close' may arrive
      // after a final worker message or exit on a busy event loop.
      end() { disconnect(); res.end(); },
    });
    pulse = setInterval(() => res.write(': keepalive\n\n'),12000);
    res.once('close',disconnect);
    if (projectBuild) updating = projectBuild.attach({send,spawn,retire,promote,active:()=>worker});
    else start();
  }

  async function serve(req,res) {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    const done = (code,body='') => { res.statusCode=code; res.end(body); };
    const authority = req.headers.host;
    if (!authority || !names.has(authority.replace(/:[0-9]+$/,'')) ||
        (req.headers['sec-fetch-site'] === 'cross-site' && req.url !== '/')) return done(403);
    const origins = ['http://'+authority,'https://'+authority];
    if (!debug && !studioDirectory && allowedHost) origins.push('https://'+allowedHost);
    if (req.headers.origin && !origins.includes(req.headers.origin))
      return done(403);
    const {pathname,searchParams:q} = new URL(req.url,'http://localhost');
    if (req.method === 'GET' && (assets.has(pathname) || links.has(pathname))) {
      const [type,file] = assets.get(pathname) ?? assets.get('/');
      res.setHeader('Content-Type',type+'; charset=utf-8');
      return done(200,readFileSync(new URL('./web/'+file,import.meta.url)));
    }
    if (req.method === 'GET' && modules.has(pathname)) {
      res.setHeader('Content-Type','text/javascript; charset=utf-8');
      return done(200,readFileSync(new URL(modules.get(pathname))));
    }
    if (audio && req.method === 'GET' && pathname === '/sound') {
      const bytes = await clients.get(req.headers['x-taf-id'])?.sound(q.get('name'),
        Number(req.headers['x-taf-generation']),Number(req.headers['x-taf-nonce']));
      if (!bytes) return done(404);
      res.setHeader('Content-Type','application/octet-stream');
      return done(200,bytes);
    }
    if (req.method === 'GET' && pathname === '/config') {
      res.setHeader('Content-Type','application/json');
      return done(200,info);
    }
    if (req.method === 'GET' && pathname === '/events') {
      if (studioDirectory && [...q.keys()].some(k=>!['app','cols','rows','motion'].includes(k))) return done(400);
      const index = Number(q.get('app')), cols = Number(q.get('cols')), rows = Number(q.get('rows'));
      if (!Number.isInteger(index) || !apps[index] || !validSize(cols,rows)) return done(400);
      const targets = q.getAll('go');
      if (targets.length && (targets.length!==1 || q.getAll('app').length!==1 ||
          links.get(targets[0])!==index)) return done(400);
      if (clients.size >= 8) return done(503);
      return connect(res,apps[index],cols,rows,q.get('motion') === 'reduced',targets[0]);
    }
    // Never interpret a browser-supplied name as a path. Only the current
    // SQLite session can accept a byte snapshot, and only one at a time.
    if (req.method === 'POST' && pathname === '/database') {
      if (req.headers['content-type']!=='application/octet-stream') return done(415);
      const client=clients.get(req.headers['x-taf-id']);
      const epoch=Number(req.headers['x-taf-generation']);
      if (!client?.canOpen(epoch)) return done(409);
      const length=Number(req.headers['content-length']);
      if (!Number.isInteger(length) || length<100 || length>16*1024*1024) return done(413);
      const chunks=[];
      for await (const chunk of req) chunks.push(chunk);
      const bytes=Buffer.concat(chunks);
      if (bytes.length!==length || bytes.toString('latin1',0,16)!=='SQLite format 3\0') return done(400);
      const title=(q.get('title') || 'snapshot.sqlite').split(/[\\/]/).at(-1).slice(0,128);
      if (!client.canOpen(epoch)) return done(409);
      client.input({type:'database',bytes,title},epoch);
      return done(204);
    }
    if (req.method === 'POST' && pathname === '/input') {
      if (req.headers['content-type'] !== 'application/json') return done(415);
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 16384) return done(413);
        chunks.push(chunk);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const client = clients.get(body?.id);
      // Treat late moves after a resize or modal as stale input (409).
      // Only the current frame can grant motion, checked in client.input.
      const input = cleanInput(body,true);
      if (!input) return done(400);
      if (!client?.input(input,body.generation)) return done(409);
      return done(204);
    }
    done(404);
  }

  const server = createServer((req,res) => serve(req,res).catch(error => {
    if (res.headersSent) return res.destroy();
    res.writeHead(error instanceof SyntaxError ? 400 : 500).end();
  }));
  const projectBuild = hot ? (await import('./hot.js')).hotProject(project) : undefined;
  let unwatch;
  try {
    if (watch) unwatch = observe(project,projectBuild?.change ?? (() => {
      revision++;
      for (const client of clients.values()) client.start();
    }),hot);
    await new Promise((resolve,reject) => {
      server.once('error',reject);
      server.listen(port,host,resolve);
    });
  } catch (error) { unwatch?.(); await projectBuild?.close(); throw error; }
  return {
    url:'http://'+(host === '0.0.0.0' ? '127.0.0.1' : host)+':'+server.address().port,
    async close() {
      unwatch?.();
      for (const client of clients.values()) client.end();
      const stopped = new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
      await Promise.all([stopped,projectBuild?.close(),...retiring]);
    },
  };
}
