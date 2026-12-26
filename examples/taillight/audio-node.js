// Sound on the machine that runs the app. Playback goes through a player the
// system already has, so there are no native modules to build.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { locate, renderSong, rowSeconds, songSeconds } from './engine.js';

const has = name => spawnSync('sh',['-c','command -v '+name],{stdio:'ignore'}).status === 0;

// Each player starts one WAV and returns a function that ends it.
export function findPlayer(platform = process.platform) {
  const run = (cmd,args) => file => {
    const child = spawn(cmd,args(file),{stdio:'ignore',windowsHide:true});
    child.on('error',() => {});
    return () => child.kill();
  };
  if (platform === 'win32') return windowsPlayer();
  if (platform === 'darwin') return {label:'afplay', lag:.09, start:run('afplay',f => [f])};
  for (const [name,args] of [['pw-play',f => [f]],['paplay',f => [f]],['aplay',f => ['-q',f]],['ffplay',f => ['-nodisp','-autoexit','-loglevel','quiet',f]]])
    if (has(name)) return {label:name, lag:.08, start:run(name,args)};
  return null;
}

// PowerShell takes a moment to open, so keep one process and send it lines.
// Paths come from mkdtemp and contain no user text.
function windowsPlayer() {
  let child;
  const send = line => {
    if (!child) {
      child = spawn('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-Command','-'],{stdio:['pipe','ignore','ignore'],windowsHide:true});
      child.on('error',() => {});
      child.stdin.on('error',() => {});
      child.stdin.write('$p = New-Object System.Media.SoundPlayer\n');
    }
    child.stdin.write(line+'\n');
  };
  send('$null');
  return {
    label:'Windows', lag:.12,
    start(file) { send("$p.SoundLocation = '"+file.replaceAll("'","''")+"'; $p.Load(); $p.Play()"); return () => send('$p.Stop()'); },
    close() { child?.kill(); },
  };
}

export function localAudio({player = findPlayer(), now = () => performance.now()} = {}) {
  const dir = mkdtempSync(join(tmpdir(),'taillight-'));
  let current, job, muted = [], count = 0, timer, rev = 0, cached;
  const file = () => join(dir,(count++%6)+'.wav');

  function halt() {
    clearTimeout(timer);
    job?.abort(); job = undefined;
    current?.end?.();
    current = undefined;
    audio.status = undefined;
  }
  const audio = {
    label:player?.label ?? 'no player', live:false, status:undefined,
    play(song, from) {
      halt();
      if (!player) { current = {song,from,start:now()}; return; }
      const work = job = new AbortController();
      const loops = from.loop === 'pattern' ? 12 : 1;
      const steps = from.loop === 'pattern' ? song.patterns[song.order[from.order].p].rows*loops
        : Math.round(songSeconds(song)/rowSeconds(song));
      const seconds = steps*rowSeconds(song), key = [rev,from.order,from.row,from.loop,muted.map(Number).join('')].join();
      audio.status = 'Rendering 0%';
      const ready = cached?.key === key ? Promise.resolve(cached.data) : renderSong(song,{from,seconds,mute:muted.length ? muted : undefined,signal:work.signal,
        progress:p => { if (job === work) audio.status = 'Rendering '+Math.round(p*100)+'%'; }});
      ready.then(data => {
        if (job !== work) return;
        cached = {key,data};
        job = undefined;
        audio.status = undefined;
        const begin = () => {
          const path = file();
          writeFileSync(path,data);
          current = {song,from,start:now()+player.lag*1000,end:player.start(path)};
          timer = setTimeout(() => { current?.end(); begin(); },seconds*1000);
        };
        begin();
      }).catch(() => { if (job === work) { job = undefined; audio.status = undefined; } });
    },
    stop:halt,
    position() { return current ? locate(current.song,current.from,Math.max(0,now()-current.start)/1000) : null; },
    update() { rev++; },
    mute(list) { muted = [...list]; },
    note(inst, n, vel, song) {
      if (!player || current || job || !song) return;
      const one = {bpm:song.bpm, insts:[song.insts[inst]], order:[{p:0}], patterns:[{rows:64,tracks:Array.from({length:8},(_,ch) =>
        Array.from({length:64},(_,r) => ch || r ? null : {n,i:1,v:Math.round(vel*15),f:'',a:0}))}]};
      renderSong(one,{seconds:.9,tail:.3}).then(data => {
        if (current || job) return;
        const path = file();
        writeFileSync(path,data);
        audio.last?.();
        audio.last = player.start(path);
      }).catch(() => {});
    },
    close() { halt(); audio.last?.(); player?.close?.(); rmSync(dir,{recursive:true,force:true,maxRetries:5}); },
  };
  return audio;
}

// The TAF dev server restarts on JSON saves but ignores hidden folders.
export const fileStore = (dir = join(process.cwd(),'.taillight')) => ({
  async load() {
    try { return JSON.parse(readFileSync(join(dir,'song.json'),'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  },
  async save(data) {
    mkdirSync(dir,{recursive:true});
    const path = join(dir,'song.json');
    writeFileSync(path+'.tmp',JSON.stringify(data));
    renameSync(path+'.tmp',path);
    return '.taillight/song.json';
  },
});

export async function exportWav(song, path = 'taillight.wav') {
  writeFileSync(path,await renderSong(song,{seconds:songSeconds(song),tail:4}));
  return 'Wrote '+path;
}
