// Run a program, log its output, measure its whole process tree and prove that it is gone.
import {spawn,execFileSync} from 'node:child_process';
import {createWriteStream,readFileSync,readdirSync,mkdirSync} from 'node:fs';
import {dirname} from 'node:path';

const win = process.platform === 'win32';
const TICK = win ? 0 : Number(execFileSync('getconf',['CLK_TCK'],{encoding:'utf8'})) || 100;
const PAGE = win ? 0 : Number(execFileSync('getconf',['PAGESIZE'],{encoding:'utf8'})) || 4096;

// pid -> {pid, ppid, cpuMs, rss, born}. cpuMs includes children it has already reaped.
function linuxTable() {
  const table = new Map();
  for (const name of readdirSync('/proc')) {
    if (!/^\d+$/.test(name)) continue;
    try {
      const stat = readFileSync('/proc/'+name+'/stat','utf8');
      const f = stat.slice(stat.lastIndexOf(')')+2).split(' ');
      if (f[0] === 'Z') continue;
      table.set(+name,{pid:+name,ppid:+f[1],cpuMs:(+f[11]+ +f[12]+ +f[13]+ +f[14])*1000/TICK,rss:+f[21]*PAGE,born:f[19]});
    } catch { /* it exited while we looked */ }
  }
  return table;
}
export function parseWindowsTable(text) {
  const table = new Map();
  for (const line of text.split(/\r?\n/)) {
    const f = line.trim().split(',');
    if (f.length !== 6 || !/^\d+$/.test(f[0])) continue;
    table.set(+f[0],{pid:+f[0],ppid:+f[1],cpuMs:(+f[2]+ +f[3])/1e4,rss:+f[4],born:f[5]});
  }
  return table;
}
const PS = `$ErrorActionPreference='SilentlyContinue'
function T { Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId),$($_.ParentProcessId),$($_.KernelModeTime),$($_.UserModeTime),$($_.WorkingSetSize),$($_.CreationDate.Ticks)" }; 'END' }`;
const windowsOnce = () => parseWindowsTable(execFileSync('powershell',['-NoProfile','-NonInteractive','-Command',PS+'\nT'],{encoding:'utf8',maxBuffer:1 << 26}));

/** Where process figures come from here, or null where there is no source. */
export const processSource = process.platform === 'linux' ? '/proc' : win ? 'Win32_Process' : null;

export function descendants(table,root) {
  const kids = new Map(), out = [];
  for (const p of table.values()) (kids.get(p.ppid) ?? kids.set(p.ppid,[]).get(p.ppid)).push(p);
  const visit = p => {
    out.push(p);
    // Windows reuses parent ids, so a child must not be older than its parent.
    for (const k of kids.get(p.pid) ?? []) if (k.pid !== p.pid && (!win || BigInt(k.born || 0) >= BigInt(p.born || 0))) visit(k);
  };
  if (table.has(root)) visit(table.get(root));
  return out;
}

// Sample a tree until stopped. Peaks between two samples are missed, so the interval is reported.
function sampler(root,everyMs,onSample) {
  const seen = new Map(), start = performance.now();
  let cpuMs = 0, peakRss = 0, peakProcesses = 0, samples = 0, sum = 0, ps, timer;
  function take(table) {
    const tree = descendants(table,root);
    if (!tree.length) return;
    let rss = 0, cpu = 0;
    for (const p of tree) { rss += p.rss; cpu += p.cpuMs; seen.set(p.pid,p.born); }
    samples++; sum += rss;
    cpuMs = Math.max(cpuMs,cpu); peakRss = Math.max(peakRss,rss); peakProcesses = Math.max(peakProcesses,tree.length);
    onSample?.({seconds:(performance.now()-start)/1000,rss,cpuMs:cpu,processes:tree.length});
  }
  if (process.platform === 'linux') {
    take(linuxTable());
    timer = setInterval(() => take(linuxTable()),everyMs);
  } else if (win) {
    ps = spawn('powershell',['-NoProfile','-NonInteractive','-Command',PS+`\nwhile($true){T;Start-Sleep -Milliseconds ${everyMs}}`],{stdio:['ignore','pipe','ignore'],windowsHide:true});
    let text = '';
    ps.stdout.setEncoding('utf8').on('data',d => {
      text += d;
      for (let at; (at = text.indexOf('END')) >= 0; text = text.slice(at+3)) take(parseWindowsTable(text.slice(0,at)));
    });
    ps.on('error',() => {});
  }
  return {
    stop() {
      clearInterval(timer); ps?.kill();
      return {metrics:samples ? {source:processSource,sampleMs:everyMs,samples,cpuMs:Math.round(cpuMs),
        meanRssBytes:Math.round(sum/samples),peakRssBytes:peakRss,peakProcesses} : null,seen};
    },
  };
}

function survivors(seen) {
  if (!processSource || !seen.size) return processSource ? [] : null;
  const table = win ? windowsOnce() : linuxTable();
  return [...seen].filter(([pid,born]) => table.get(pid)?.born === born).map(([pid]) => pid);
}

function killTree(child) {
  try {
    if (win) execFileSync('taskkill',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore'});
    else process.kill(-child.pid,'SIGKILL');
  } catch { /* already gone */ }
}

/**
 * Never throws for a program that fails. Resolves to {code, signal, timedOut, stopped, error,
 * durationMs, output (last 256 KB), process, survivors}.
 */
export function run(command,args,{cwd,env,timeoutMs = 600000,log,sampleMs = win ? 2000 : 250,onLine,onSample,signal} = {}) {
  return new Promise(resolve => {
    const start = performance.now();
    // Its own group, so a timeout takes everything it started and nothing else.
    const child = spawn(command,args,{cwd,env,stdio:['ignore','pipe','pipe'],detached:!win,windowsHide:true});
    let output = '', timedOut = false, stopped = false, error, file, partial = '';
    if (log) { mkdirSync(dirname(log),{recursive:true}); file = createWriteStream(log); }
    const probe = child.pid ? sampler(child.pid,sampleMs,onSample) : null;
    const timer = setTimeout(() => { timedOut = true; killTree(child); },timeoutMs);
    const stop = () => { stopped = true; killTree(child); };
    signal?.addEventListener('abort',stop,{once:true});
    if (signal?.aborted) stop();
    for (const stream of [child.stdout,child.stderr]) stream.setEncoding('utf8').on('data',d => {
      file?.write(d);
      output = (output+d).slice(-262144);
      if (onLine && stream === child.stdout) {
        const lines = (partial+d).split('\n');
        partial = lines.pop();
        lines.forEach(l => onLine(l));
      }
    });
    child.on('error',e => { error = e.message; if (!child.pid) finish(null,null); });
    let done = false;
    async function finish(code,sig) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort',stop);
      const {metrics = null,seen = new Map()} = probe?.stop() ?? {};
      if (onLine && partial) onLine(partial);
      await new Promise(r => setTimeout(r,150));
      const left = survivors(seen);
      // They were seen inside this tree and still have the same birth time, so they are ours to stop.
      for (const pid of left ?? []) try { process.kill(pid,'SIGKILL'); } catch { /* just went */ }
      const result = {code,signal:sig,timedOut,stopped,error,durationMs:Math.round(performance.now()-start),output,process:metrics,survivors:left};
      if (file) file.end(() => resolve(result)); else resolve(result);
    }
    // A leftover grandchild can hold the pipes open, so do not wait for 'close' for ever.
    child.on('exit',(code,sig) => { setTimeout(() => finish(code,sig),2000).unref(); child.once('close',() => finish(code,sig)); });
  });
}
