// Local Studio only. Never expose compilers or serial devices to hosted projects.
import {execFileSync,spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,rmSync,watch} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createInterface,emitKeypressEvents} from 'node:readline';
import {pathToFileURL} from 'node:url';
import {appDir} from './portable.mjs';
import {buildEmbedded,panelSource} from './compiler.mjs';
import {build,root,native,sources,targets} from './targets.mjs';
import {decodeCP437} from '../src/term/cp437.js';

export function compile(target,dir) {
  if (!targets.includes(target)) throw Error('Unknown preview target');
  buildEmbedded();
  const win=process.platform==='win32';
  const out=join(dir,win?'preview.exe':'preview');
  const flags=target.startsWith('a2')?['-DCONFIG_TAF_A2=1','-DCONFIG_TAF_I2S=1']:
    target==='esp32s3'?['-DCONFIG_TAF_I2S=1']:[];
  execFileSync(process.env.CC || (win?'gcc':'cc'),['-std=c11','-Wall','-Wextra','-Werror','-O2',
    ...flags,'-I',native,...sources.map(f=>join(native,f)),join(root,'esp32s3/native/studio.c'),'-o',out],
    {stdio:['ignore','pipe','pipe']});
  return out;
}
export function decode(line) {
  if (!/^\d+ \d+ \d+ \d+ [0-9a-f]{2400}$/.test(line)) throw Error('Malformed device frame');
  const [keys,paints,cells,peak,hex]=line.split(' ');
  return {keys:+keys,paints:+paints,cells:+cells,peak:+peak,grid:Buffer.from(hex,'hex')};
}
const glyphs=Array.from({length:256},(_,i)=>i<32||i===127?' ':decodeCP437([i]));
export function render(frame,target) {
  const {grid,keys,paints,cells,peak}=frame;
  let out='\x1b[HTAF Studio  /  '+target+'  /  Native preview  (silent)\x1b[K\r\n';
  for (let i=0;i<grid.length;i+=2) {
    const color=grid[i+1];
    if (i%80===0 || grid[i-1]!==color)
      out+='\x1b['+(30+(color&7)+(color&8?60:0))+';'+(40+((color>>4)&7)+(color&128?60:0))+'m';
    out+=glyphs[grid[i]];
    if (i%80===78) out+='\x1b[0m\x1b[K\r\n';
  }
  return out+'Keys '+keys+'  Paints '+paints+'  Cells '+cells+'  Peak '+peak+' us\x1b[K\r\n'+
    'Arrows / Enter / Esc / Tab   H Apps   B Bypass   R Reboot\x1b[K\r\n'+
    'C Compile firmware   Q Exit   Save JSX or C to reload\x1b[K\r\n';
}
async function preview(target) {
  const tty=process.stdin;
  if (!tty.isTTY || !process.stdout.isTTY) throw Error('Preview needs an interactive terminal');
  let active,debounce,message='',last,closed=false;
  const stop=async session=>{
    if (!session) return;
    session.child.stdin.end();
    await session.done;
    rmSync(session.dir,{recursive:true,force:true});
  };
  const paint=()=>{ if (last) process.stdout.write(render(last,target)+message+'\x1b[J'); };
  function reload() {
    const dir=mkdtempSync(join(tmpdir(),'taf-live-'));
    try {
      const child=spawn(compile(target,dir),[],{stdio:['pipe','pipe','inherit']});
      const session={child,dir,done:once(child,'close').catch(()=>{})};
      child.on('error',e=>{message=e.message;paint();});
      child.stdin.on('error',()=>{});
      createInterface({input:child.stdout}).on('line',line=>{
        if (session===active && !closed) { last=decode(line);paint(); }
      });
      void stop(active);
      active=session;
      message='Rebuilt '+new Date().toLocaleTimeString();
    } catch (e) {
      rmSync(dir,{recursive:true,force:true});
      message=String(e.stderr||e.message).replace(/[\x00-\x1f]/g,' ').slice(0,300);
      if (!active) throw Error(message);
      paint();
    }
  }
  const send=key=>{
    const pipe=active?.child.stdin;
    if (pipe?.writable && !pipe.writableNeedDrain) pipe.write(Math.floor(performance.now())+' '+key+'\n');
  };
  reload();
  const schedule=()=>{
    clearTimeout(debounce);
    debounce=setTimeout(reload,250);
  };
  const watcher=watch(native,(_,file)=>{
    if (!file || (!['portable_apps.h','pedal_program.h'].includes(file) && /\.[ch]$/.test(file))) schedule();
  });
  const jsxWatcher=watch(new URL('.',panelSource),(_,file)=>{
    if (!file || file==='app.jsx') schedule();
  });
  const appsWatcher=watch(appDir,(_,file)=>{
    if (!file || file.endsWith('.jsx')) schedule();
  });
  const tick=setInterval(()=>send(-1),50);
  emitKeypressEvents(tty);
  tty.setRawMode(true);
  process.stdout.write('\x1b[?1049h\x1b[?25l');
  try {
    await new Promise(resolve=>{
      const leave=()=>{tty.off('keypress',press);resolve();};
      function press(_,k) {
        if (k.name==='q'||(k.ctrl&&k.name==='c')) return leave();
        if (k.name==='c') {
          try { build(target); message='Firmware compiled for '+target; }
          catch (e) { message='Build failed. Run studio:embedded build '+target+' for the log.'; }
          paint();
          return;
        }
        const code=['up','down','left','right','return','escape','tab','backspace','b','h','r'].indexOf(k.name);
        if (code>=0) send(k.name==='tab'&&k.shift?7:code);
      }
      tty.on('keypress',press);
      tty.once('end',leave);
      process.once('SIGTERM',leave);
    });
  } finally {
    closed=true;
    clearTimeout(debounce); clearInterval(tick); watcher.close(); jsxWatcher.close(); appsWatcher.close();
    tty.setRawMode(false);tty.pause();
    process.stdout.write('\x1b[?25h\x1b[?1049l');
    await stop(active);
  }
}
export async function studio(args,execute=build) {
  const [action='preview',target,port,confirm]=args;
  if (action==='update' && args.length===5 && target==='a2-update' && port && confirm && args[4]==='--confirm-update') {
    if (!/^(COM[1-9]\d*|\/dev\/[a-zA-Z0-9_.-]+)$/.test(port)) throw Error('Expected an explicit serial port');
    return execFileSync(process.platform==='win32'||process.env.IDF_PATH?'python':'python3',
      [join(root,'update.py'),port,confirm,args[4]],{stdio:'inherit'});
  }
  if (action==='preview' && args.length<=2) return preview(target??'a2');
  if (action==='build' && args.length===2) return execute(target);
  if (action==='flash' && args.length===4 && port && confirm==='--confirm-flash') return execute(target,port);
  throw Error('Expected preview [board], build BOARD or flash BOARD PORT --confirm-flash or update a2-update PORT IMAGE --confirm-update');
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)
  await studio(process.argv.slice(2));
