import {pixelEncoder} from './video-codec.js';
import {capabilitiesFor} from '@lowtolerance/taf/term/client';
import {catalog,workspace} from './storage.js';
import {launch} from './engine.js';
import {createDisplay} from './display.js';
import {createInput,openInput} from './input.js';

export const rules=['dm','coop','team'];

function identity({id,name}) {
  if(typeof id!=='string'||!id.length||id.length>256) throw Error('Expected a stable caller ID');
  return String(name??'').replace(/[^A-Za-z0-9_-]/g,'').slice(0,15)||'Player';
}

function checkInt(n,min,max) {
  if(!Number.isInteger(n)||n<min||n>max) throw RangeError('Invalid engine limits');
}

// Absorb short bursts from the engine pipe without adding a playback delay.
// On overflow discard the backlog and retain the newest frame.
// A stalled terminal must not delay engine input, sound or another viewer.
function video(session,options) {
  const output=createDisplay(session,options);
  const pending=[];
  // Cap burst storage at 16 frames or 1 MiB of indexed payload.
  const capacity=frame=>options.deltaPixels
    ? Math.max(1,Math.min(16,Math.floor(1048576/frame.indexed.byteLength))) : 1;
  let scheduled,closed=false,encoding=false,pixels=false,last=-Infinity,sixelDue=0;
  const encoder=pixelEncoder(options);
  function clearPixels() {
    encoder.reset();
    if(pixels) options.pixelSink(Buffer.of(1));
    pixels=false;
  }
  const stop=new AbortController();
  const stats={received:0,shed:0,shown:0,pcmBytes:0,modes:{}};
  function paint() {
    scheduled=undefined;
    if(closed || session.closed || !pending.length) return;
    const frame=pending.shift();
    try {
      const area=options.region?.(session);
      const caps=capabilitiesFor(session);
      if(session.transferring) return;
      if(!area && options.request!=='text' && options.pixelSink && !caps.plain && !caps.cells && frame.indexed) {
        const now=performance.now();
        const fps=options.reducedMotion||caps.reducedMotion ? Math.min(3,caps.maxFPS) : caps.maxFPS;
        if(!fps || (fps<60 && now-last<1000/fps)) return;
        last=now;
        encoding=true;
        encoder.send(frame,packet=>{
          if(closed || session.closed || session.transferring || options.region?.(session)) return false;
          if(options.pixelSink(packet)===false) return false;
          pixels=true;
          stats.shown++;
          stats.modes.indexed=(stats.modes.indexed??0)+1;
          return true;
        }).catch(error=>stop.abort(error)).finally(()=>{
          encoding=false;
          schedule();
        });
        return;
      }
      clearPixels();
      if(performance.now()<sixelDue) return;
      const before=performance.now();
      const mode=area ? output.presentRegion(frame,area) : output.present(frame);
      // Sixel can spend most of a tick quantizing and writing a large image.
      // Limit it to 15 Hz or one eighth of a JS thread, whichever is lower.
      if(mode==='sixel') sixelDue=before+Math.max(1000/15,8*(performance.now()-before));
      if(mode!=='skipped') {
        stats.shown++;
        stats.modes[mode]=(stats.modes[mode]??0)+1;
      }
    } catch(error) { stop.abort(error); }
    finally {schedule();}
  }
  function schedule() {
    if(!closed && !encoding && pending.length && !stop.signal.aborted)
      scheduled??=setImmediate(paint);
  }
  return {
    stats, signal:stop.signal,
    frame(frame) {
      if(closed) return;
      stats.received++;
      if(pending.length>=capacity(frame)) {
        stats.shed+=pending.length;
        pending.length=0;
      }
      pending.push(frame);
      schedule();
    },
    audio(bytes) {
      if(!closed && output.audio(bytes)) stats.pcmBytes+=bytes.length;
    },
    release() {
      closed=true;
      clearImmediate(scheduled);
      pending.length=0;
      try {clearPixels();} finally {output.release();}
      if(!session.closed) session.flush();
    }
  };
}

// One service per BBS process. Only host code controls directories, map,
// capacity, binary and port range. Public listings contain no stable IDs.
export async function createService({engine,dataDir,saveDir,game='id1',map='start',
  port=26000,maxPlayers=4,maxSpectators=8,fps=30,width=320,height=200,log,
  maps={},canWatch=()=>true}={}) {
  if(!engine||!saveDir||!dataDir) throw Error('Missing engine, dataDir or saveDir');
  checkInt(port,1024,65533);
  checkInt(maxPlayers,2,16);
  checkInt(maxSpectators,0,64);
  checkInt(fps,10,60);
  checkInt(width,320,640);
  checkInt(height,200,480);
  if(width%8) throw Error('Width must be a multiple of 8');
  for(const name of [map,...Object.values(maps)]) {
    if(typeof name!=='string'||!/^[a-zA-Z0-9_]{1,24}$/.test(name)) throw Error('Invalid map');
  }
  const data=await catalog(dataDir,game);
  const players=new Map(),servers=new Map(),jobs=new Set();
  const lifetime=new AbortController();
  let serial=0, viewers=0;
  function track(job) {
    jobs.add(job);
    const drop=()=>jobs.delete(job);
    job.then(drop,drop);
    return job;
  }
  function options(mode,rule,name,team=1) {
    return {mode,width,height,game,fps,map:maps[rule]??map,players:maxPlayers,
      port:port+Math.max(0,rules.indexOf(rule)),rules:rule==='solo'?'dm':rule,name,team};
  }
  function arena(rule) {
    if(!servers.has(rule)) {
      const starting=(async()=>{
        const disk=await workspace(data,saveDir,'server');
        let server;
        try {
          lifetime.signal.throwIfAborted();
          server=launch(engine,disk.cwd,options('dedicated',rule,'Server'),{log});
          server.signal.addEventListener('abort',()=>{
            if(servers.get(rule)===starting) servers.delete(rule);
          },{once:true});
          await server.started;
          return {server,disk};
        } catch(error) {
          await server?.stop();
          await disk.remove();
          throw error;
        }
      })();
      servers.set(rule,starting);
      starting.then(({server,disk})=>{
        track(server.closed.then(disk.remove));
      },()=>{if(servers.get(rule)===starting) servers.delete(rule);});
    }
    return servers.get(rule);
  }
  function list(caller) {
    identity(caller);
    return [...players.values()].filter(p=>p.live && p.share &&
      canWatch(caller.id,p.id)===true).map(({slot,name,rule,team})=>({slot,name,rule,team}));
  }

  async function play(session,caller,{rule='solo',team=1,share=false,resume=false}={}) {
    const name=identity(caller);
    const {id}=caller;
    if(rule!=='solo'&&!rules.includes(rule)) throw Error('Invalid mode');
    if(resume&&rule!=='solo') throw Error('Campaign only');
    checkInt(team,1,2);
    lifetime.signal.throwIfAborted();
    session.signal.throwIfAborted();
    if(players.has(id)) throw Error('Already playing');
    if(players.size>=maxPlayers) throw Error('All seats occupied');
    const stop=new AbortController();
    const p={id,name,rule,team,slot:++serial,share:rule!=='solo'&&share===true,
      live:false,watchers:new Set(),stop};
    players.set(id,p);
    let disk,client,view,reader,timer,busy,server;
    let result='Left game';
    try {
      if(rule!=='solo') ({server}=await arena(rule));
      disk=await workspace(data,saveDir,id);
      if(resume && !await disk.restore()) return {message:'No valid checkpoint'};
      lifetime.signal.throwIfAborted();
      session.signal.throwIfAborted();
      view=video(session,caller);
      client=launch(engine,disk.cwd,options(server?'client':'solo',rule,name,team),{
        log,observe:caller.observe,audio:view.audio,
        frame(frame) {
          view.frame(frame);
          for(const watcher of p.watchers) watcher.frame(frame);
        }
      });
      const signal=AbortSignal.any([stop.signal,session.signal,lifetime.signal,client.signal,
        view.signal,...(server?[server.signal]:[])]);
      const interrupt=()=>{if(!p.live) void client.stop();};
      signal.addEventListener('abort',interrupt,{once:true});
      signal.throwIfAborted();
      await client.started;
      if(resume && !await client.checkpoint('L')) throw Error('Could not resume');
      signal.throwIfAborted();
      p.live=true;
      async function checkpoint(save) {
        if(save) {
          if(!await client.checkpoint('S')) return 'Cannot save here';
          await disk.save();
          return 'Checkpoint saved';
        }
        if(!await disk.restore()) return 'No valid checkpoint';
        return await client.checkpoint('L')?'Checkpoint loaded':'Could not load';
      }
      function action(command) {
        if(command==='leave') return stop.abort();
        if(server||busy||signal.aborted) return;
        busy=checkpoint(command==='save').then(message=>{
          result=message;
          caller.notice?.(message);
        }).catch(()=>{result='Checkpoint failed';}).finally(()=>{busy=undefined;});
      }
      const input=createInput({press:client.press,look:client.look,action});
      reader=openInput(session,input,caller);
      timer=setInterval(input.tick,1000/fps);
      caller.ready?.({pid:client.pid,slot:p.slot,fps,stats:view.stats});
      while(!signal.aborted) {
        try {input.handle(await reader.read(undefined,signal));}
        catch(error) {if(!signal.aborted) throw error;}
      }
      if(!stop.signal.aborted && !session.closed && !lifetime.signal.aborted) throw signal.reason;
      await busy;
      return {message:result,stats:view.stats};
    } finally {
      p.live=false;
      stop.abort();
      clearInterval(timer);
      try {
        try {reader?.close();} finally {view?.release();}
      } finally {
        await busy;
        await client?.stop();
        try {await disk?.remove();} finally {players.delete(id);}
      }
    }
  }
  async function watch(session,caller,slot) {
    lifetime.signal.throwIfAborted();
    if(viewers>=maxSpectators) throw Error('Viewer limit reached');
    if(!list(caller).some(p=>p.slot===slot)) throw Error('View unavailable');
    const p=[...players.values()].find(p=>p.slot===slot);
    let pip=false;
    function dashboard() {
      const {screen,cols,rows}=session;
      screen.clear();
      if(pip) {
        screen.put(0,0,'Watching '+p.name+'    F Full    Q Leave',{fg:14});
        if(cols>=20 && rows>=8) {
          const width=cols-Math.min(40,Math.floor(cols/2))-1;
          const put=(y,line,fg)=>screen.put(0,y,line.slice(0,width),{fg});
          put(2,'ARENA   '+players.size+'/'+maxPlayers,6);
          const views=list(caller);
          for(const [i,item] of views.slice(0,rows-5).entries())
            put(i+3,(item.slot===slot?'> ':'  ')+item.name+' / '+item.rule,item.slot===slot?15:7);
          put(rows-1,'F Full    Q Lobby',14);
        }
      }
      session.flush();
    }
    const checkAccess=()=>canWatch(caller.id,p.id)===true;
    const view=video(session,{...caller,audioSink:undefined,audioService:undefined,
      region:s=>{
        if(!pip || s.cols<20 || s.rows<8) return;
        const w=Math.min(40,Math.floor(s.cols/2)),h=Math.min(12,s.rows-3);
        return {x:s.cols-w,y:1,w,h};
      }});
    const signal=AbortSignal.any([lifetime.signal,p.stop.signal,session.signal,view.signal]);
    p.watchers.add(view);
    viewers++;
    try {
      caller.ready?.({slot,fps,stats:view.stats});
      while(!signal.aborted) {
        const key=await session.key(1000,signal);
        if(!checkAccess()) break;
        if(!key || key.name==='resize') {
          if(pip && (key || session.cols>=20 && session.rows>=8)) dashboard();
          continue;
        }
        const ch=key.ch?.toLowerCase();
        if(key.phase==='release') continue;
        if(ch==='q'||key.name==='escape') break;
        if(ch==='p'||ch==='f') {
          pip=ch==='p';
          dashboard();
        }
      }
    } catch(error) {if(!signal.aborted) throw error;}
    finally {p.watchers.delete(view);viewers--;view.release();}
    return {message:'View ended',stats:view.stats};
  }
  async function close() {
    lifetime.abort();
    await Promise.allSettled([...servers.values()].map(async item=>(await item).server.stop()));
    await Promise.allSettled([...jobs]);
  }
  return {play:(...args)=>track(play(...args)),watch:(...args)=>track(watch(...args)),
    list,close,signal:lifetime.signal,capacity:maxPlayers,occupied:()=>players.size};
}
