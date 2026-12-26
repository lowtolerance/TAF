import { parentPort as port, workerData } from 'node:worker_threads';
import { pathToFileURL } from 'node:url';
import { EventEmitter } from 'node:events';
import { runApp } from '../runtime/index.js';
import { Disconnected, TerminalSession } from '../session/index.js';
import { previewAudio } from './preview-audio.js';
import { loadApp } from './load.js';
import { inspectSession } from './inspect.js';
import { presentation } from '../session/presentation.js';
import { sessionReader } from '../session/plain.js';

// Read the last committed tree only when the corresponding frame can be
// delivered. Intermediate draws must not consume or queue announcements.
let items;
const read = workerData.reader === true && sessionReader();

// A snapshot is already detached from the app. Encode changes of ink once
// per run, leaving one entry per cell (including empty wide continuations).
function encode({cols,rows,ch,fg,bg,at,cursor,pointerRevision,pointerDrag}) {
  const styles = [];
  for (let i = 0; i < ch.length; i++) {
    if (!i || fg[i] !== fg[i-1] || bg[i] !== bg[i-1] || at[i] !== at[i-1])
      styles.push([i,fg[i],bg[i],at[i]]);
  }
  const snapshot = {type:'frame',cols,rows,ch,styles,cursor};
  if (pointerRevision !== undefined) snapshot.pointerRevision = pointerRevision;
  if (pointerDrag) snapshot.pointerDrag = true;
  return snapshot;
}

const transport = Object.assign(new EventEmitter(), {
  cols:workerData.cols, rows:workerData.rows, cells:true,
  write(frame) {
    const snapshot = encode(frame);
    if (report) snapshot.inspector = report();
    if (read) {
      const language = items?.find(item => item.focused)?.language ?? items?.find(item => item.language)?.language;
      const spoken = read(items ?? []);
      if (items) snapshot.reader = {...spoken,language};
      items = undefined;
    }
    port.postMessage(snapshot);
    // Do not enqueue snapshots while the server is writing a previous one.
    // TerminalSession will coalesce any intervening animation ticks.
    return false;
  },
  close() { transport.emit('close'); },
});
const session = new TerminalSession(transport,{
  mouse:true, onSemantics:read ? snapshot => { items = snapshot; } : undefined,
});
if (workerData.reduced) presentation.get(session).reduced = true;
const report = workerData.inspect === true ? inspectSession(session) : undefined;
const send = data => port.postMessage(data);
let audio = workerData.app.icon === 'database' || workerData.audio ? null : previewAudio(send);
port.on('message', message => {
  if (message.type === 'close') { audio?.dispose(); session.close(); }
  if (message.type === 'motion') report?.control(message);
  if (message.type === 'audio') audio?.configure(message);
  if (message.type === 'soundFile') {
    const bytes = audio?.file?.(message.name);
    send({type:'soundFile',request:message.request,bytes});
  }
  if (message.type === 'audioDrain') audio?.drain();
  if (message.type === 'drain') transport.emit('drain');
  if (message.type === 'resize') transport.emit('resize',message);
  if (message.type === 'keys') for (const key of message.keys) transport.emit('key',key);
  if (message.type === 'mouse') transport.emit('pointer',message.event);
  if (['paste','pointer','database','export'].includes(message.type)) session.post({...message,name:message.type});
});

try {
  const app = await loadApp(workerData.app);
  if (workerData.audio && workerData.app.icon !== 'database') {
    try {
      const engine = await import(workerData.audio);
      const namespace = await import(pathToFileURL(workerData.app.entry).href);
      audio = engine.previewAudio(send,namespace);
    } catch { /* A missing engine or invalid bank cannot block the app. */ }
    if (audio) send({type:'soundAvailable'});
  }
  const services=workerData.app.icon==='database' ? {
    database:workerData.app.database, title:workerData.app.title,
    download:(filename,csv)=>port.postMessage({type:'download',filename,csv}),
    opened:(title,error)=>port.postMessage({type:'database',title,error}),
  } : audio ? {audio:audio.service} : {};
  if (workerData.locale) services.locale = workerData.locale;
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
