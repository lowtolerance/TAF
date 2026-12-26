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
  else if (trace) report = {capture:await sdk.replayApp(app,trace,{inspect:options.inspect,debug:options.debug})};
  else report = {capture:await sdk.captureApp(app,options)};
  if (options.debug && !report.capture.debug)
    throw Error('Install a project SDK with debugging support to use --debug.');
  // The app result can contain arbitrary, non-cloneable or private data.
  const {result,...capture} = report.capture;
  parentPort.postMessage({capture,trace:report.trace});
} catch (error) {
  if (error?.code !== 'TAF_REPLAY' && !(options.debug && error?.code==='TAF_CAPTURE' && error.debug)) throw error;
  const {code,message,step,diff,expectedExit,actualExit} = error;
  parentPort.postMessage({failure:{code,message,step,diff,expectedExit,actualExit,
    ...(options.debug && error.debug && {debug:error.debug})}});
}
