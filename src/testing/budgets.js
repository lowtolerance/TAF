import {PROFILES} from '../term/caps.js';

// Reports may come from the CLI via JSON. Missing measurements must not turn
// into NaN and silently pass an upper bound.
function measure(value, name, integer = true) {
  if (!(integer ? Number.isSafeInteger(value) : Number.isFinite(value)) || value < 0)
    throw TypeError('Expected a nonnegative measurement for '+name);
  return value;
}

function check(code, failures) {
  if (!failures.length) return;
  const detail = failures.map(({metric,actual,limit}) => metric+' '+actual+' (expected '+limit+')');
  throw Object.assign(Error('Capture check failed: '+detail.join(', ')), {code,failures});
}

// The final screen and session diagnostics are captured *before* disconnect.
// A pending input read at that point is normal. Check its release only after
// the app's async finally blocks have had a chance to run.
export function assertCleanCapture({lifecycle,diagnostics}) {
  const failures = [];
  const expected = {sessionClosed:true,transportClosed:true,settled:true,reading:false,transferring:false};
  for (const [metric,limit] of Object.entries(expected)) {
    const actual = lifecycle?.[metric];
    if (typeof actual !== 'boolean') throw TypeError('Missing capture lifecycle flag '+metric);
    if (actual !== limit) failures.push({metric,actual,limit});
  }
  const before = measure(lifecycle.timersBefore,'timersBefore');
  const after = measure(lifecycle.timersAfter,'timersAfter');
  // Built-in clocks distinguish an app timer from a pre-existing timer that
  // fired during the run. Custom clocks can only report the net increase.
  const newTimers = lifecycle.newTimers === undefined ? Math.max(0,after-before) : lifecycle.newTimers;
  for (const [metric,actual] of Object.entries({
    newTimers,transportListeners:lifecycle.transportListeners,overflows:diagnostics?.overflows,
  })) {
    if (measure(actual,metric)) failures.push({metric,actual,limit:0});
  }
  for (const [name,actual] of Object.entries(lifecycle.resources ?? {})) {
    const metric = 'resources.'+name;
    if (measure(actual,metric)) failures.push({metric,actual,limit:0});
  }
  check('TAF_CAPTURE_LIFECYCLE',failures);
}

const totals = ['flushes','blockedWrites','deferredFlushes','overflows'];
const counters = [...totals,'wireBytes','queueHighWater'];
const timings = ['p95CallerMaxMs','maxInputToFlushMs'];

export function summarizeCaptures(captures) {
  if (!Array.isArray(captures) || !captures.length) throw TypeError('Expected a nonempty array of captures');
  const maxima = [], counts = new Map();
  const summary = {
    schema:1, environment:[process.platform,process.arch,process.version].join('/'),
    captures:captures.length, inputSamples:0, flushes:0, blockedWrites:0, deferredFlushes:0,
    overflows:0, wireBytes:0, queueHighWater:0,
  };
  for (const {profile,cols,rows,diagnostics:d,wireBase64} of captures) {
    if (typeof profile !== 'string' || !Object.hasOwn(PROFILES,profile) || !d ||
        typeof wireBase64 !== 'string' || !measure(cols,'cols') || !measure(rows,'rows'))
      throw TypeError('Invalid capture for summary');
    for (const key of totals) summary[key] += measure(d[key],key);
    summary.wireBytes += Buffer.byteLength(wireBase64,'base64');
    summary.queueHighWater = Math.max(summary.queueHighWater,measure(d.queueHighWater,'queueHighWater'));
    summary.inputSamples += measure(d.inputSamples,'inputSamples');
    if (d.inputSamples > 0) maxima.push(measure(d.maxInputToFlushMs,'maxInputToFlushMs',false));
    const group = profile+':'+cols+'x'+rows+':'+d.inputSamples;
    counts.set(group,(counts.get(group) ?? 0)+1);
  }
  // Nearest rank, one observed maximum per caller with samples. This is
  // deliberately different from pooling every key's latency across sessions.
  maxima.sort((a,b) => a-b);
  return {...summary, mix:Array.from(counts,([group,n]) => group+'*'+n).sort().join(','),
    timedCaptures:maxima.length, p95CallerMaxMs:maxima[Math.ceil(maxima.length*0.95)-1] ?? null,
    maxInputToFlushMs:maxima.at(-1) ?? null};
}

export function assertCaptureBudget(captures, limits) {
  if (!limits || typeof limits !== 'object' || !Object.keys(limits).length)
    throw TypeError('Expected at least one capture budget');
  const summary = summarizeCaptures(captures);
  const failures = [];
  function compare(metric,limit) {
    const actual = summary[metric];
    if (actual === null) throw Error('Timing budget requires input-to-flush samples');
    if (actual > limit) failures.push({metric,actual,limit});
  }
  for (const [metric,value] of Object.entries(limits)) {
    if (metric === 'baseline' || metric === 'maxRegressionPct') continue;
    if (!counters.includes(metric) && !timings.includes(metric))
      throw TypeError('Unknown capture budget '+metric);
    compare(metric,measure(value,metric,counters.includes(metric)));
  }
  if (Object.hasOwn(limits,'baseline') || Object.hasOwn(limits,'maxRegressionPct')) {
    const {baseline,maxRegressionPct} = limits;
    const match = ['schema','environment','mix','captures','timedCaptures','inputSamples'];
    if (!baseline || !match.every(key => baseline[key] === summary[key]))
      throw Error('Baseline environment, caller mix or sample count differs');
    const base = measure(baseline.p95CallerMaxMs,'baseline p95CallerMaxMs',false);
    if (!base) throw RangeError('Baseline p95CallerMaxMs must be positive');
    const pct = measure(maxRegressionPct,'maxRegressionPct',false);
    compare('p95CallerMaxMs',measure(base+base*(pct/100),'relative timing limit',false));
  }
  check('TAF_CAPTURE_BUDGET',failures);
  return summary;
}
