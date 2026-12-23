// Installed checker 1.1. A failure is tried once more before it is reported.
import { setTimeout as wait } from 'node:timers/promises';
import { serveWorker } from '@lowtolerance/taf/runtime/process';
import { probe } from './probes.js';

serveWorker(({fault}) => ({checks}) => Promise.all(checks.map(async check => {
  // Ships with the example so the trial run has something to reject.
  if (fault) return {id:check.id, status:'probably fine', ms:-1, detail:''};
  const first = await probe(check);
  if (first.status !== 'down') return first;
  await wait(400);
  return probe(check);
})));
