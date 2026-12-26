// Regressions are judged only between runs of the same work on the same kind of machine.
import {median,round} from './util.mjs';

const LIMIT = 1.10; // the charter's gate: no unexplained p95 growth above 10%
// Two runs of identical Office code differed by up to 0.11 ms, which is over 10% of so small a delay.
const NOISE_MS = 0.25;
const SAME = ['platform','arch','cpu','cores'];

function series(scenario) {
  const out = {};
  if (scenario.metrics?.inputLatencyMs?.roundsP95) out['input p95'] = scenario.metrics.inputLatencyMs.roundsP95;
  for (const [name,value] of Object.entries(scenario.metrics?.reported ?? {})) if (/p95$/.test(name)) out[name] = [].concat(value);
  return out;
}

export function compare(baseline,current) {
  const differs = SAME.filter(k => baseline.host[k] !== current.host[k]).map(k => `${k}: ${baseline.host[k]} / ${current.host[k]}`);
  const rows = [];
  for (const app of current.apps) for (const s of app.scenarios) {
    const was = baseline.apps.find(a => a.id === app.id), old = was?.scenarios.find(o => o.id === s.id && o.profile === s.profile);
    if (!old?.metrics || !s.metrics) continue;
    for (const [metric,now] of Object.entries(series(s))) {
      const before = series(old)[metric];
      if (!before) continue;
      const row = {app:app.id,scenario:s.id,profile:s.profile,metric,before:round(median(before),3),now:round(median(now),3)};
      if (differs.length) row.verdict = 'not comparable';
      else if (was.pin.node !== app.pin.node) row.verdict = 'not comparable';
      // One slow round proves nothing, so most rounds must be slower than the old median.
      else if (now.length < 3 || before.length < 3) row.verdict = 'too few rounds';
      else if (now.filter(v => v > row.before*LIMIT).length <= now.length/2) row.verdict = 'within 10%';
      else row.verdict = row.now-row.before < NOISE_MS ? 'within noise' : 'slower';
      rows.push(row);
    }
  }
  return {comparable:!differs.length,differs,rows,regressions:rows.filter(r => r.verdict === 'slower')};
}
