import { parentPort, workerData } from 'node:worker_threads';
import { projectPeer } from './peer.js';
import { loadApp } from './load.js';

const {app:entry,options,recording,trace} = workerData;
const sdk = await import(projectPeer(entry.entry,'testing') ?? '../testing/index.js');
if ((recording || trace || options.reducedMotion || options.seed !== undefined) && !sdk.replayApp)
  throw Error('Install a project SDK with recording support to use these options.');
const app = await loadApp(entry);
try {
  let report;
  if (recording) report = await sdk.recordApp(app,options);
  else if (trace) report = {capture:await sdk.replayApp(app,trace,{inspect:options.inspect})};
  else report = {capture:await sdk.captureApp(app,options)};
  // The app result can contain arbitrary, non-cloneable or private data.
  const {result,...capture} = report.capture;
  parentPort.postMessage({capture,trace:report.trace});
} catch (error) {
  if (error?.code !== 'TAF_REPLAY') throw error;
  const {message,step,diff,expectedExit,actualExit} = error;
  parentPort.postMessage({failure:{message,step,diff,expectedExit,actualExit}});
}
