// Trusted host only. Each process gets a fresh working directory and a
// length-delimited stdout pipe. No terminal strings cross into the console.
import {spawn} from 'node:child_process';
import {resolve} from 'node:path';

export function parser(frameBytes, receive) {
  const header=Buffer.alloc(5);
  let used=0, type, payload;
  return chunk=>{
    let pos=0;
    while(pos<chunk.length) {
      if(!payload) {
        const n=chunk.copy(header,used,pos,pos+5-used);
        used+=n; pos+=n;
        if(used<5) return;
        used=0;
        type=String.fromCharCode(header[0]);
        const size=header.readUInt32LE(1);
        if(type==='A' ? size===0 || size>44100 || size%4 :
            !(type==="T" && (size===32 || size===60)) && size!==({R:0,C:0,T:24,F:4,N:25,I:frameBytes,S:1,L:1})[type])
          throw Error('Malformed engine packet');
        payload=Buffer.allocUnsafe(size);
      }
      const n=chunk.copy(payload,used,pos,pos+payload.length-used);
      used+=n; pos+=n;
      if(used===payload.length) {
        receive(type,payload);
        payload=undefined;
        used=0;
      }
    }
  };
}

export function launch(executable, cwd, options, {frame,audio,log,observe,score,level,onReady}={}) {
  const {width,height,mode}=options;
  const args=Object.entries(options).flatMap(([key,value])=>['--'+key,String(value)]);
  const child=spawn(resolve(executable),args,{cwd,windowsHide:true,
    stdio:['pipe','pipe','pipe'],env:process.platform==='win32'?{SystemRoot:process.env.SystemRoot}:{}});
  const ended=new AbortController();
  const {signal}=ended;
  let pending, ready=false, playing=false, stopping=false, last=performance.now(), connected=false;
  let startOK,startFail;
  const started=new Promise((ok,fail)=>{startOK=ok;startFail=fail;});
  const closed=new Promise(done=>child.once('close',(code,reason)=>{
    fail(Error('Engine stopped ('+(reason??code)+')'));
    done();
  }));
  function fail(error) {
    if(signal.aborted) return;
    ended.abort(error);
    startFail(error);
    pending?.reject(error);
    if(!stopping) child.kill('SIGKILL');
  }
  const watchdog=setInterval(()=>{
    if(mode!=='dedicated') {
      if(performance.now()-last>15000) fail(Error('Engine stalled'));
    }
  },1000);
  const startup=setTimeout(()=>fail(Error('Engine could not enter game')),20000);
  signal.addEventListener('abort',()=>{clearInterval(watchdog);clearTimeout(startup);},{once:true});
  child.on('error',fail);
  child.stdin.on('error',fail);
  child.stdout.on('error',fail);
  child.stderr.on('error',fail);
  child.stderr.on('data',chunk=>{
    try {log?.(chunk.toString('utf8'));} catch(error) {fail(error);}
  });
  const decode=parser(width*height+768,(type,data)=>{
    last=performance.now();
    if(type==='R' && !ready){ready=true;onReady?.();}
    if(type==='C') playing=true;
    if(!connected && ready && (mode==='dedicated'||playing)) {
      connected=true;
      clearTimeout(startup);
      startOK();
    }
    if(type==='F') score?.(data.readInt32LE());
    if(type==='N') level?.(data.toString('ascii').split('\0')[0]);
    if(type==='T' && observe) {
      const [x,y,z,yaw,pitch]=[0,4,8,12,16].map(i=>data.readInt32LE(i)/100);
      observe({x,y,z,yaw,pitch,ammo:data.readInt32LE(20),...(data.length>=32?{health:data.readInt32LE(24),armor:data.readInt32LE(28)}:{}),
        ...(data.length===60?{weapon:data.readInt32LE(32),items:data.readUInt32LE(36),
          shells:data.readInt32LE(40),nails:data.readInt32LE(44),rockets:data.readInt32LE(48),
          cells:data.readInt32LE(52),intermission:data.readInt32LE(56)}:{})});
    }
    if(type==='I' && playing) frame?.({width,height,indexed:data});
    if(type==='A' && playing) audio?.(data);
    if(type==='S'||type==='L') {
      if(type!==pending?.type) throw Error('Unexpected checkpoint acknowledgement');
      pending.resolve(data[0]===1);
      pending=undefined;
    }
  });
  child.stdout.on('data',chunk=>{
    if(signal.aborted) return;
    try {decode(chunk);} catch(error) {fail(error);}
  });
  function write(line) {
    if(stopping || signal.aborted) return;
    if(child.stdin.writableLength>8192) return fail(Error('Engine input backlog'));
    child.stdin.write(line+'\n');
  }
  return {
    pid:child.pid,started,closed,signal,
    changeLevel(map) {
      if(mode!=='dedicated'||typeof map!=='string'||!/^[a-zA-Z0-9_]{1,24}$/.test(map))
        throw Error('Invalid arena map');
      write('N '+map);
    },
    textHUD(enabled) { write(enabled ? "H 1" : "H 0"); },
    press(key,down) {
      if(Number.isInteger(key) && key>=0 && key<=255) write('K '+key+' '+Number(!!down));
    },
    look(dx,dy) {
      if(Number.isInteger(dx)&&Number.isInteger(dy)) write('M '+dx+' '+dy);
    },
    async checkpoint(type) {
      if(mode!=='solo'||!playing||pending||stopping||signal.aborted||!['S','L'].includes(type))
        return false;
      const timer=setTimeout(()=>fail(Error('Checkpoint timed out')),8000);
      try {
        return await new Promise((resolve,reject)=>{
          pending={type,resolve,reject};
          write(type);
        });
      } finally {clearTimeout(timer);}
    },
    async stop() {
      if(stopping || signal.aborted) return closed;
      stopping=true;
      child.stdin.end('Q\n');
      const timer=setTimeout(()=>child.kill('SIGKILL'),1500);
      await closed;
      clearTimeout(timer);
    }
  };
}
