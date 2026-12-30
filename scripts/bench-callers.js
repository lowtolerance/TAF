import {setImmediate as turn} from 'node:timers/promises';
import {readFileSync} from 'node:fs';
import {cpus} from 'node:os';
import {parseArgs} from 'node:util';
import {exercise} from './caller-load.js';
import {regressions} from './load-budget.js';

const {values} = parseArgs({options:{
  callers:{type:'string',default:'200'},rounds:{type:'string',default:'3'},baseline:{type:'string'},
}});
const rounds = Number(values.rounds);
if (!Number.isInteger(rounds) || rounds<1 || rounds>10) throw RangeError('Expected 1 to 10 rounds');
const workload = {callers:Number(values.callers),sequential:100,burst:128};
const report = {schema:1,node:process.version,platform:process.platform,arch:process.arch,
  cpu:cpus()[0]?.model ?? 'unknown',cols:80,rows:25,gc:!!globalThis.gc,...workload,runs:[]};
const baseline = values.baseline ? JSON.parse(readFileSync(values.baseline,'utf8')) : undefined;
for (const mode of ['off','full']) await exercise({mode,callers:4,sequential:10,burst:32});
for (let i=0;i<rounds;i++) {
  for (const mode of i%2 ? ['full','off'] : ['off','full']) {
    const result = await exercise({...workload,mode});
    // Let the last promise continuations and cleared timer handles leave the
    // event loop before sampling retained memory. No GC in the timed path.
    await turn();
    globalThis.gc?.();
    await turn();
    globalThis.gc?.();
    report.runs.push({round:i+1,...result,heapAfterBytes:process.memoryUsage().heapUsed});
  }
}
if (baseline) {
  report.regressions = regressions(report,baseline);
  if (report.regressions.length) process.exitCode = 1;
}
console.log(JSON.stringify(report,null,2));
