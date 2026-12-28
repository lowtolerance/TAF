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
import { gamepadMap } from './web/gamepad.js';
import { touchKeys, touchInput } from './web/touch.js';
import { encodeFrame } from './web/painter.js';

// Read the last committed tree only when the corresponding frame can be
// delivered. Intermediate draws must not consume or queue announcements.
let items, prepared, preparing, keys, touch, gamepad;
const embedded = workerData.embedded === true;
const read = workerData.reader === true && sessionReader();

const display = embedded && workerData.display;
const transport = Object.assign(new EventEmitter(), {
  cols:workerData.cols, rows:workerData.rows, cells:true, caps:display || undefined,
  write(frame) {
    const snapshot = embedded ? {type:'frame',frame,semantics:items ?? []} : encodeFrame(frame);
    if (keys) snapshot.touchKeys = keys;
    if (gamepad) snapshot.gamepad = gamepad;
    if (touch) snapshot.multiTouch = true;
    if (embedded) items = undefined;
    if (debug) snapshot.debug = debug.snapshot();
    if (report) snapshot.inspector = report();
    if (read) {
      const language = items?.find(item => item.focused)?.language ?? items?.find(item => item.language)?.language;
      const spoken = read(items ?? []);
      if (items) snapshot.reader = {...spoken,language};
      items = undefined;
    }
    port.postMessage(snapshot);
    if (preview && !prepared && !preparing) preparing = setTimeout(prepare,0);
    // Do not enqueue snapshots while the server is writing a previous one.
    // TerminalSession will coalesce any intervening animation ticks.
    return false;
  },
  close() { transport.emit('close'); },
});
const session = new TerminalSession(transport,{
  keyPhases:!embedded, mouse:display ? display.pointer : true, onSemantics:read || embedded ? snapshot => { items = snapshot; } : undefined,
});
if (display) {
  const output = presentation.get(session);
  const fps = output.fps;
  output.fps = () => Math.min(display.maxFPS,fps());
}
const clock = embedded && workerData.clock === true ?
  (await import('./playback-clock.js')).playbackClock() : undefined;
if (clock) presentation.get(session).viewClock = clock;
if (workerData.reduced) presentation.get(session).reduced = true;
// A candidate must produce a real frame and return control to its input
// reader. Failed imports, initial renders and immediate exits stay invisible.
const preview = workerData.hot ? (await import('./preview-state.js')).createPreviewState(workerData.restore) : undefined;
if (preview) presentation.get(session).preview = preview;
function prepare() {
  if (session.closed) return;
  if (!session.reading || session.queue.length) {
    // The server buffers only the newest staged frame. A loading screen
    // must not trip the normal five-second blocked-client deadline.
    transport.emit('drain');
    preparing = setTimeout(prepare,16);
    return;
  }
  prepared = true;
  port.postMessage({type:'prepared',status:preview.status});
}
const debug = workerData.debug ?
  (await import('./debug.js')).debugSession(session,{generation:workerData.generation}) : undefined;
let step = 0;
const report = workerData.inspect === true ? inspectSession(session,{includeMotion:embedded}) : undefined;
const send = data => port.postMessage(data);
let audio = workerData.app.icon === 'database' || workerData.audio ? null : previewAudio(send);
// The child can repaint between two queued reports. A changed sibling may
// renew the token while the original surface still owns this exact drag.
// Retain only its final release/cancel until the new hit map is presented.
let deferred;
function finishDrag(event, capture) {
  const mouse = presentation.get(session).mouse;
  if (!capture || mouse.capturedDrag!==capture) return;
  if (!mouse.revision) deferred = {event,capture};
  else mouse.continueDrag({...event,revision:mouse.revision},finishDrag);
}
port.on('message', message => {
  if (debug && ['keys','paste','mouse','pointer','resize','motion','audio','database','export'].includes(message.type))
    debug.step(++step);
  if (message.type === 'checkpoint' && preview) {
    const reply = {type:'checkpoint',token:message.token};
    try {
      if (!session.reading || session.queue.length || (preview.canSave && !preview.canSave()))
        return send({...reply,busy:true});
      return send({...reply,state:preview.save?.()});
    } catch {
      return send({...reply,error:'Cannot transfer this state. Use bounded JSON values or restart this tab.'});
    }
  }
  if (embedded && ['keys','paste','mouse','resize'].includes(message.type)) send({type:'ack'});
  if (clock && (message.type==='speed' || message.type==='advance')) {
    if (message.type==='speed') clock.speed(message.rate);
    else clock.advance(message.ms);
    return send({type:'ack'});
  }
  if (message.type === 'close') { touch?.close(); audio?.dispose(); session.close(); }
  if (message.type === 'touch') touch?.receive(message.event);
  if (message.type === 'resize') touch?.cancel();
  if (message.type === 'motion') report?.control(message);
  if (message.type === 'audio') audio?.configure(message);
  if (message.type === 'soundFile') {
    const bytes = audio?.file?.(message.name);
    send({type:'soundFile',request:message.request,bytes});
  }
  if (message.type === 'audioDrain') audio?.drain();
  if (message.type === 'drain') {
    transport.emit('drain');
    if (deferred) {
      const {event,capture} = deferred;
      deferred = undefined;
      finishDrag(event,capture);
    }
  }
  if (deferred && ['resize','keys','paste','mouse','close'].includes(message.type)) deferred = undefined;
  if (message.type === 'resize') transport.emit('resize',message);
  if (message.type === 'keys') for (const key of message.keys) transport.emit('key',key);
  if (message.type === 'mouse') {
    const {event} = message;
    const mouse = embedded && message.continuation && presentation.get(session).mouse;
    if (mouse && mouse.revision!==event.revision) finishDrag(event,mouse.capturedDrag);
    else if (mouse) mouse.continueDrag(event,finishDrag);
    else transport.emit('pointer',event);
  }
  if (['paste','pointer','database','export'].includes(message.type)) session.post({...message,name:message.type});
});

let result;
try {
  // The project path comes only from the trusted CLI. Construct a separate
  // read-only Studio workspace inside each browser session.
  const app = workerData.studioDirectory
    ? (await import('../../examples/studio/app.js')).projectStudio({
      directory:workerData.studioDirectory,trust:true,writable:false,previewOnly:true,
    })
    : await loadApp(workerData.app,workerData.files);
  workerData.files = workerData.restore = undefined;
  if (embedded && workerData.liveAudio) {
    const {workerAudio}=await import('./embedded-audio.js');
    const {sounds}=await import(pathToFileURL(workerData.app.entry).href);
    audio=await workerAudio(port,sounds);
  }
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
  if (!embedded && !workerData.studioDirectory && workerData.app.icon!=='database') {
    const appModule = await import(pathToFileURL(workerData.app.entry).href);
    keys = touchKeys(appModule.touchKeys);
    gamepad = gamepadMap(appModule.gamepad);
    if (appModule.multiTouch===true) {
      touch = touchInput();
      services.touch = touch.service;
    }
  }
  if (workerData.destination) services.destination = workerData.destination;
  if (workerData.locale) services.locale = workerData.locale;
  await runApp(session,preview ? ui=>{
    preview.root = ui;
    return app(ui);
  } : app,services);
  result = {type:'exit'};
} catch (error) {
  if (!(error instanceof Disconnected) || !session.closed)
    result = {type:'failure',message:String((preview || embedded || workerData.studioDirectory ? error?.message : error?.stack) ?? error).slice(0,4000)};
} finally {
  clearTimeout(preparing);
  touch?.close();
  audio?.dispose();
  session.close();
  clock?.close();
  debug?.close();
  if (result) port.postMessage(debug ? {...result,debug:debug.snapshot()} : result);
  port.close();
}
