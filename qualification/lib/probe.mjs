import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {home} from './registry.mjs';
import {run} from './proc.mjs';
import {isolatedEnv} from './workspace.mjs';
import {distribution,percentile,round} from './util.mjs';

const p95 = v => percentile(v.slice().sort((a,b) => a-b),95);
const spread = v => ({mean:round(v.reduce((a,b) => a+b,0)/v.length,2),min:round(Math.min(...v),2),max:round(Math.max(...v),2)});

/** Turn the lines from drivers/host.mjs into one set of figures and one honest status. */
export function digestProbe(lines,exit,{animated} = {}) {
  const rounds = lines.filter(l => l.t === 'round'), end = lines.find(l => l.t === 'end'), start = lines.find(l => l.t === 'start');
  const errors = [...(lines.find(l => l.t === 'warmup')?.errors ?? []),...rounds.flatMap(r => r.errors)];
  const misses = rounds.reduce((s,r) => s+r.misses,0), latency = rounds.flatMap(r => r.latencyMs);
  const why = [];
  if (errors.length) why.push(`${errors.length} session error${errors.length > 1 ? 's' : ''}: ${errors[0]}`);
  if (misses) why.push(`${misses} key presses had no visible effect within 10 seconds`);
  if (exit.timedOut) why.push('timed out');
  else if (exit.code !== 0 && !exit.stopped) why.push('the probe process ended with '+(exit.signal ?? 'code '+exit.code));
  if (!latency.length) why.push('nothing was measured');
  if (rounds.some(r => r.left || r.openSessions)) why.push('sessions stayed open after their connections closed');
  if (exit.survivors?.length) why.push(`${exit.survivors.length} processes outlived the app`);
  const metrics = latency.length ? {
    method:start?.measures,calls:rounds.reduce((s,r) => s+r.callers,0),
    startupMs:distribution(rounds.flatMap(r => r.startupMs)),
    inputLatencyMs:{...distribution(latency),roundsP95:rounds.filter(r => r.latencyMs.length).map(r => round(p95(r.latencyMs),3))},
    bytesPerSecondPerCaller:spread(rounds.map(r => r.bytesPerSecond)),
    ...((animated ?? start?.animated) && {framesPerSecond:spread(rounds.map(r => r.framesPerSecond))}),
    blockedWrites:rounds.reduce((s,r) => s+r.blockedWrites,0),
    appCpuPercent:spread(rounds.map(r => r.cpuPercent)),eventLoopP99Ms:spread(rounds.map(r => r.loopP99Ms)),
    ...(rounds.at(-1).extra && {app:rounds.at(-1).extra}),
    process:exit.process,
    cleanup:end && {sessionsLeft:rounds.reduce((s,r) => s+r.left,0),processesLeft:exit.survivors?.length ?? null,
      heapGrowthBytes:end.heapAfter-end.heapBefore,heapAfterRounds:rounds.map(r => r.heapAfter).filter(Boolean),
      resourcesBefore:end.resourcesBefore,resourcesAfter:end.resourcesAfter},
  } : null;
  return {status:why.length ? 'failed' : 'passed',reason:why.join('. ') || undefined,metrics};
}

export async function probe({space,adapter,profile,name,callers = 1,rounds = 3,actions = 40,paceMs = 60,rampMs = 0,durationMs,seed = 42,sampleMs,timeoutMs = 300000,onLine,onSample,signal}) {
  const jobs = join(space.base,'jobs'), file = join(space.base,`job-${name}.json`), lines = [];
  writeFileSync(file,JSON.stringify({cwd:space.ws,adapter,profile,callers,rounds,actions,paceMs,rampMs,durationMs,seed,heapMs:30000}));
  const exit = await run(space.node,['--expose-gc','--disable-warning=ExperimentalWarning',join(home,'drivers','host.mjs'),file],{
    cwd:space.ws,env:isolatedEnv(jobs,{node:space.node}),timeoutMs,log:space.log('probe-'+name),signal,onSample,
    onLine(text) { try { const m = JSON.parse(text); lines.push(m); onLine?.(m); } catch { /* the app printed something. It is in the log */ } },
  });
  return {...digestProbe(lines,exit),durationMs:exit.durationMs,exit,lines};
}
