// Installed checker 1.0. One attempt per check, all checks in a batch at once.
import { serveWorker } from '@lowtolerance/taf/runtime/process';
import { probe } from './probes.js';

serveWorker(() => ({checks}) => Promise.all(checks.map(probe)));
