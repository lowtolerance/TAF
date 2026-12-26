import {cpus,release,totalmem} from 'node:os';
import {join} from 'node:path';
import {home} from './registry.mjs';
import {git} from './workspace.mjs';
import {processSource} from './proc.mjs';
import {readJson,round} from './util.mjs';

export function hostInfo() {
  return {platform:process.platform,arch:process.arch,release:release(),cpu:cpus()[0]?.model.trim() ?? 'unknown',
    cores:cpus().length,memoryBytes:totalmem(),ci:process.env.GITHUB_ACTIONS === 'true' ? 'GitHub Actions' : null,processMetrics:processSource};
}
export function harnessInfo() {
  try { return {revision:git(['-C',home,'rev-parse','HEAD']),modified:!!git(['-C',home,'status','--porcelain','--','.'])}; }
  catch { return {revision:null,modified:null}; }
}

/** Pull named numbers out of what an existing load tool prints. A name that is not found is left out. */
export function extract(scenario,output) {
  const found = {};
  for (const [name,re] of Object.entries(scenario.extract ?? {})) {
    const hit = output.match(new RegExp(re));
    if (hit) found[name] = Number(hit[1]);
  }
  if (scenario.json) {
    let data;
    // The report is the last JSON value printed: one line, or an indented block at the end.
    for (const at of [...output.matchAll(/^\{/gm)].map(m => m.index).reverse()) {
      for (const text of [output.slice(at),output.slice(at).split('\n')[0]]) try { data = JSON.parse(text); break; } catch { /* keep looking */ }
      if (data) break;
    }
    const get = (value,path) => path.reduce((v,key) => v == null ? undefined : key === '*' ? v : Array.isArray(v) && !/^\d+$/.test(key) ? v.map(x => get(x,[key])) : v[key],value);
    for (const [name,path] of Object.entries(scenario.json)) {
      const v = data && get(data,path.split('.'));
      if (v !== undefined) found[name] = Array.isArray(v) ? v.map(x => round(x,3)) : round(v,3);
    }
  }
  return found;
}

/** Totals from node:test, added up when a command runs it more than once. Null when it was not used. */
export function testCounts(output) {
  const sum = name => {
    const hits = [...output.matchAll(new RegExp(`^(?:ℹ|#) ${name} (\\d+)`,'gm'))];
    return hits.length ? hits.reduce((s,m) => s+Number(m[1]),0) : null;
  };
  return sum('tests') === null ? null : {tests:sum('tests'),passed:sum('pass'),failed:sum('fail')+sum('cancelled'),skipped:sum('skipped')};
}
export const failedTests = output => [...new Set([...output.matchAll(/^\s*(?:✖|not ok \d+ -) (.+?)(?: \([\d.]+ms\))?\s*$/gm)].map(m => m[1]).filter(t => !/^failing tests:?/.test(t)))];

const EVIDENCE = ['schema','app','scenario','appRevision','tafRevision','date','person','client','clientVersion','os','encoding','result','notes'];
/**
 * A manual scenario passes only on a complete record, for the same app and TAF revisions, by a named person.
 * Anything less leaves it untested.
 */
export function judgeManual(scenario,app,info,records) {
  const mine = records.filter(r => r.app === app.id && r.scenario === scenario.id);
  if (!mine.length) return {status:'untested',reason:scenario.reason};
  const usable = mine.filter(r => EVIDENCE.every(f => r[f] !== undefined && r[f] !== '') && ['passed','failed'].includes(r.result));
  const same = usable.filter(r => r.appRevision === info.revision && [info.taf.revision,info.taf.equivalentTo].includes(r.tafRevision));
  if (!same.length) return {status:'untested',reason:usable.length ? 'The evidence on file is for other revisions' : 'The evidence on file is incomplete'};
  const failed = same.find(r => r.result === 'failed');
  return {status:failed ? 'failed' : 'passed',reason:failed?.notes,evidence:same.map(r => ({client:r.client+' '+r.clientVersion,os:r.os,date:r.date,person:r.person,result:r.result}))};
}
export function loadEvidence(read) {
  return read.filter(f => f.endsWith('.json')).map(f => readJson(join(home,'evidence',f)));
}

/** A copy fit for a public repository: private apps keep their pin and outcomes, and lose measurements and counts. */
export function publicCopy(result) {
  const copy = structuredClone(result);
  for (const app of copy.apps) if (app.visibility === 'private') {
    app.withheld = 'Measurements are left out because the repository is private';
    app.scenarios = app.scenarios.map(({id,title,kind,status,reason}) => ({id,title,kind,status,...(reason && {reason})}));
  }
  return copy;
}
