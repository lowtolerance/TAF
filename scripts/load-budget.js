// Only compare repeated runs of the same workload on a matched host. No
// machine-dependent latency threshold is used in the regular test suite.
export function regressions(current,baseline) {
  const fields = ['schema','node','platform','arch','cpu','callers','sequential','burst','cols','rows','gc'];
  if (!fields.every(k=>current[k]!==undefined && current[k]===baseline[k]))
    throw Error('Baseline workload or environment differs');
  const failures = [];
  function sample(report,mode,phase) {
    const values = report.runs.filter(row=>row.mode===mode).map(row=>row[phase].p95);
    if (values.length<3 || values.some(x=>!Number.isFinite(x) || x<=0))
      throw Error('Require three valid runs per mode');
    return values;
  }
  for (const mode of ['off','full']) for (const phase of ['sequentialMs','burstMs']) {
    const past = sample(baseline,mode,phase).sort((a,b)=>a-b);
    const median = (past[Math.floor((past.length-1)/2)]+past[Math.floor(past.length/2)])/2;
    const values = sample(current,mode,phase);
    const slower = values.filter(value=>value>median*1.10).length;
    if (slower>values.length/2) failures.push({mode,phase,median,slower,values});
  }
  return failures;
}
