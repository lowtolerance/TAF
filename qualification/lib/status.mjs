// The four outcomes. Nothing else may appear in a result file.
//   passed    ran here, against the pinned revisions, and met its checks
//   failed    ran here and did not
//   blocked   should run here, but something it needs is missing. Never counts as passed
//   untested  nothing ran. Always says why
export const STATUSES = ['passed','failed','blocked','untested'];

export function tally(scenarios) {
  const counts = Object.fromEntries(STATUSES.map(s => [s,0]));
  for (const {status} of scenarios) {
    if (!STATUSES.includes(status)) throw Error('Unknown status '+status);
    counts[status]++;
  }
  return counts;
}

/** An app is only ever as good as its weakest scenario. An empty list proves nothing. */
export function verdict(scenarios) {
  const c = tally(scenarios);
  if (c.failed) return 'failed';
  if (c.blocked) return 'blocked';
  if (c.untested || !c.passed) return 'incomplete';
  return 'all scenarios passed';
}
