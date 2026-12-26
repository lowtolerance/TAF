import { parentPort, workerData } from 'node:worker_threads';
import { projectPeer } from './peer.js';
import { loadApp } from './load.js';

const {captureApp} = await import(projectPeer(workerData.app.entry,'testing') ?? '../testing/index.js');
const app = await loadApp(workerData.app);
const {result, ...capture} = await captureApp(app,workerData.options);
parentPort.postMessage(capture);
