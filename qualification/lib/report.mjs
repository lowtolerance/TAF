import {tally,verdict} from './status.mjs';
import {round} from './util.mjs';

const cell = v => v === null || v === undefined || v === '' ? '–' : String(v).replaceAll('|','\\|').replaceAll('\n',' ');
const table = (head,rows) => rows.length ? ['| '+head.join(' | ')+' |','|'+head.map(() => ' --- |').join(''),...rows.map(r => '| '+r.map(cell).join(' | ')+' |')].join('\n') : '';
const short = sha => sha ? '`'+sha.slice(0,10)+'`' : '–';
const mb = b => b == null ? null : round(b/1048576,0)+' MB';
const kb = b => b == null ? null : b < 10240 ? round(b/1024,1)+' KB' : Math.round(b/1024).toLocaleString('en-US')+' KB';
const list = v => Array.isArray(v) ? v.join(', ') : v;

function tafCell(taf) {
  if (!taf) return '–';
  if (taf.equivalentTo) return `${taf.version} ${short(taf.revision)}, same code as ${short(taf.equivalentTo)}`;
  return `${taf.version} ${short(taf.revision)}${taf.alsoUpdated ? ', put in place of its own' : ''}`;
}

export function report(result) {
  const all = result.apps.flatMap(a => a.scenarios), c = tally(all), {host} = result, out = [];
  const title = result.kind === 'mixed' ? 'Mixed workload: '+result.workload.name : 'Qualification run';
  out.push(`# ${title}`,'',`**${c.passed} passed, ${c.failed} failed, ${c.blocked} blocked, ${c.untested} untested.** ${result.laneTitle}. Started ${result.startedAt}.`,'');
  if (!result.finishedAt) out.push('**This run did not finish.** What follows is only what it reached.','');
  out.push('No app is qualified by this report. Profiles are emulated: no physical or third-party terminal was connected, unless a scenario lists evidence. Figures describe this machine only.','');
  if (result.workload) {
    const asked = result.workload.seconds;
    out.push(`Ran for ${result.completedSeconds ?? 0} seconds, set-up of callers included. ${asked} were asked for.`,'');
  }
  out.push('## Apps','',table(['App','Revision','TAF','Node','Passed','Failed','Blocked','Untested','Result'],result.apps.map(a => {
    const t = tally(a.scenarios);
    return [a.name,short(a.pin?.revision),tafCell(a.pin?.taf),a.pin?.node,t.passed,t.failed,t.blocked,t.untested,verdict(a.scenarios)];
  })),'');
  const kept = result.apps.filter(a => a.withheld).map(a => a.name);
  if (kept.length) out.push(`Measurements for ${kept.join(' and ')} are left out of this copy, because their repositories are private.`,'');
  for (const [status,heading] of [['failed','Failed'],['blocked','Blocked']]) {
    const rows = result.apps.flatMap(a => a.scenarios.filter(s => s.status === status).map(s => [a.name,s.id+(s.profile ? ' / '+s.profile : ''),s.reason]));
    if (rows.length) out.push('## '+heading,'',table(['App','Scenario','Why'],rows),'');
  }
  const ran = result.apps.flatMap(a => a.scenarios.filter(s => s.kind === 'suite' && s.status !== 'untested').map(s => [a.name,s.title,s.status,s.tests ? `${s.tests.passed} of ${s.tests.tests}`+(s.tests.skipped ? `, ${s.tests.skipped} skipped` : '') : null,s.durationMs == null ? null : round(s.durationMs/1000)+' s',mb(s.metrics?.process?.peakRssBytes)]));
  if (ran.length) out.push('## Existing test suites','',table(['App','Suite','Status','Tests passed','Time','Peak memory'],ran),'');
  const probes = result.apps.flatMap(a => a.scenarios.filter(s => s.kind === 'probe' && s.metrics).map(s => {
    const m = s.metrics, i = m.inputLatencyMs;
    return [a.name,(s.callers ? s.callers+' × ' : '')+s.profile+(s.support === 'degraded' ? ' (degraded)' : ''),s.status,i.p50,i.p95,i.p99,kb(m.bytesPerSecondPerCaller.mean),m.framesPerSecond?.mean,m.appCpuPercent.mean+'%',mb(m.process?.peakRssBytes),m.cleanup?.sessionsLeft,m.cleanup?.processesLeft];
  }));
  if (probes.length) out.push('## Terminal profiles','','Input delay is in milliseconds, from the key press until the bytes that show its effect have left on a simulated line. It leaves out the network and the terminal\'s own drawing. Frames are given only for an app that draws all the time. CPU is a share of one core and includes the harness.','',
    table(['App','Profile','Status','p50','p95','p99','Sent per second','Frames per second','CPU','Peak memory','Sessions left','Processes left'],probes),'',
    ...[...new Map(result.apps.flatMap(a => a.scenarios.filter(s => s.metrics?.method).map(s => [a.name,s.metrics.method])))].map(([n,m]) => `- **${n}:** ${m}`),'');
  const loads = result.apps.flatMap(a => a.scenarios.filter(s => s.metrics?.reported).flatMap(s => Object.entries(s.metrics.reported).map(([k,v],i) => [i ? '' : a.name,i ? '' : s.title,k,list(v)])));
  if (loads.length) out.push('## Load tools','','These numbers come from each repository\'s own tool. Names keep that tool\'s meaning, so do not compare them across apps.','',table(['App','Workload','Measure','Value'],loads),'');
  if (result.kind === 'mixed') out.push('## Memory over time','','Live heap is what stays in use after a forced collection, so steady growth there matters. Process size also counts memory that Node keeps for later, and adds shared pages once per process.','',table(['App','Part','Peak process size','Trend of','After warm-up','At the end','Trend'],result.apps.filter(a => !a.withheld).flatMap(a => a.scenarios.map(s => {
    const t = s.metrics?.memoryTrend, has = t?.megabytesPerHour != null;
    return [a.name,s.title,mb(s.metrics?.process?.peakRssBytes),t?.of,has ? t.firstMB+' MB' : null,has ? t.lastMB+' MB' : null,has ? `${t.megabytesPerHour} MB an hour, over ${t.fittedSeconds} s` : t?.note];
  }))),'');
  const not = result.apps.flatMap(a => a.scenarios.filter(s => s.status === 'untested' && s.reason !== 'Not selected for this run').map(s => [a.name,s.title,s.reason]));
  if (not.length) out.push('## Untested','',table(['App','Scenario','Why'],not),'');
  const adjusted = result.apps.flatMap(a => a.scenarios.flatMap(s => (s.adjusted ?? []).map(why => [a.name,why])));
  if (adjusted.length) out.push('## Settings changed for this run','',table(['App','Change'],adjusted),'');
  const evidence = result.apps.flatMap(a => a.scenarios.flatMap(s => (s.evidence ?? []).map(e => [a.name,s.title,e.client,e.os,e.date,e.person,e.result])));
  if (evidence.length) out.push('## Evidence from real terminals','',table(['App','Scenario','Client','System','Date','Person','Result'],evidence),'');
  if (result.tafCandidate) out.push('## Candidate','',`TAF ${result.tafCandidate.version}, commit ${short(result.tafCandidate.revision)} on \`${result.tafCandidate.ref}\`. Package digest \`${result.tafCandidate.packageDigest}\`.`,'');
  out.push('## Machine','',`${host.cpu}, ${host.cores} cores, ${mb(host.memoryBytes)} memory. ${host.platform} ${host.arch} ${host.release}${host.ci ? ', '+host.ci : ''}. Harness ${short(result.harness.revision)}${result.harness.modified ? ' with local changes' : ''}. Process figures from ${host.processMetrics ?? 'nowhere: this system is not supported'}.`,'');
  return out.join('\n');
}

export function comparisonReport(c) {
  const out = ['# Comparison with the baseline',''];
  if (!c.comparable) out.push('**Not comparable.** The machines differ, so no verdict is given.','',...c.differs.map(d => '- '+d),'');
  else out.push(c.regressions.length ? `**${c.regressions.length} measures are more than 10% slower in most rounds.**` : '**No measure is more than 10% slower in most rounds.**','');
  out.push(table(['App','Scenario','Measure','Baseline','Now','Verdict'],c.rows.map(r => [r.app,r.scenario+(r.profile ? ' / '+r.profile : ''),r.metric,r.before,r.now,r.verdict])),'');
  return out.join('\n');
}

export function auditReport(a) {
  const out = ['# Repository audit','',`Taken ${a.takenAt}. TAF candidate ${short(a.candidate.revision)}, version ${a.candidate.version}.`,''];
  out.push(table(['Repository','Default branch','Head','Branches','Open PRs','Draft','TAF pin on default','On the candidate?'],a.repositories.map(r => [r.repository,r.defaultBranch,short(r.head),r.branches.total,r.pullRequests?.open ?? 'not read',r.pullRequests?.draft,r.defaultPin ? `${r.defaultPin.version ?? ''} ${short(r.defaultPin.revision)}` : '–',r.defaultPin?.relation])),'');
  for (const r of a.repositories) {
    out.push('## '+r.repository,'');
    if (r.withheld) out.push('Private. Branch names, titles and commits are left out of this copy.','');
    if (r.dependencies) out.push(table(['Dependency','Asked for','Kind'],r.dependencies.map(d => [d.name,d.range,d.kind])),'');
    if (r.pins?.length) out.push(table(['TAF version','Commit','Branches','Relation to the candidate'],r.pins.map(p => [p.version,short(p.revision),p.branches,p.relation])),'');
    if (r.branches.list) out.push(table(['Branch','Commit','Last commit','TAF','Not in default','Open PR'],r.branches.list.map(b => [b.name,short(b.sha),b.date.slice(0,10),b.taf ? `${b.taf.version ?? ''} ${short(b.taf.revision)}` : b.version ? b.version+' (is TAF)' : null,b.ahead,b.pullRequest ? '#'+b.pullRequest : null])),'');
    if (r.pullRequests?.list) out.push(table(['PR','Title','From','Into','Draft','Checks'],r.pullRequests.list.map(p => ['#'+p.number,p.title,p.head,p.base,p.draft ? 'yes' : 'no',p.checks])),'');
  }
  return out.join('\n');
}
