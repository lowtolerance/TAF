import { parentPort as port, workerData } from 'node:worker_threads';
import { EventEmitter } from 'node:events';
import { runApp } from '../runtime/index.js';
import { Disconnected, TerminalSession } from '../session/index.js';
import { previewAudio } from './preview-audio.js';
import { loadApp } from './load.js';
import { pathToFileURL } from 'node:url';

// A snapshot is already detached from the app. Encode changes of ink once
// per run, leaving one entry per cell (including empty wide continuations).
function encode({cols,rows,ch,fg,bg,at,cursor,pointerRevision}) {
  const styles = [];
  for (let i = 0; i < ch.length; i++) {
    if (!i || fg[i] !== fg[i-1] || bg[i] !== bg[i-1] || at[i] !== at[i-1])
      styles.push([i,fg[i],bg[i],at[i]]);
  }
  const snapshot = {type:'frame',cols,rows,ch,styles,cursor};
  if (pointerRevision !== undefined) snapshot.pointerRevision = pointerRevision;
  return snapshot;
}

const transport = Object.assign(new EventEmitter(), {
  cols:workerData.cols, rows:workerData.rows, cells:true,
  write(frame) {
    port.postMessage(encode(frame));
    // Do not enqueue snapshots while the server is writing a previous one.
    // TerminalSession will coalesce any intervening animation ticks.
    return false;
  },
  close() { transport.emit('close'); },
});
const session = new TerminalSession(transport,{mouse:true});
const send = data => port.postMessage(data);
let grant, audio = workerData.app.icon === 'database' || workerData.audio ? null : previewAudio(send);
port.on('message', message => {
  if (message.type === 'close') { audio?.dispose(); session.close(); }
  if (message.type === 'audio') { grant = message; audio?.configure(message); }
  if (message.type === 'audioDrain') audio?.drain();
  if (message.type === 'drain') transport.emit('drain');
  if (message.type === 'resize') transport.emit('resize',message);
  if (message.type === 'keys') for (const key of message.keys) transport.emit('key',key);
  if (message.type === 'mouse') transport.emit('pointer',message.event);
  if (['paste','pointer','database','export'].includes(message.type)) session.post({...message,name:message.type});
});

try {
  const app = await loadApp(workerData.app);
  if (workerData.audio) {
    // An app without its own sounds keeps the built-in percussion IDs silent.
    const engine = await import(workerData.audio);
    audio = engine.previewAudio(send,await import(pathToFileURL(workerData.app.entry).href));
    if (grant) audio?.configure(grant);
  }
  const services=workerData.app.icon==='database' ? {
    database:workerData.app.database, title:workerData.app.title,
    download:(filename,csv)=>port.postMessage({type:'download',filename,csv}),
    opened:(title,error)=>port.postMessage({type:'database',title,error}),
  } : audio ? {audio:audio.service} : {};
  await runApp(session,app,services);
  port.postMessage({type:'exit'});
} catch (error) {
  if (!(error instanceof Disconnected) || !session.closed)
    port.postMessage({type:'failure',message:String(error?.stack ?? error).slice(0,4000)});
} finally {
  audio?.dispose();
  session.close();
  port.close();
}
