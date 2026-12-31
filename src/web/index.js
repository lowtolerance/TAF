// Host one application inside the page that contains it. There is no server:
// the app, its TerminalSession and this cell transport share one thread.
import {EventEmitter} from 'node:events';
import {actionKeys,bindMouse,frameScheduler,maxCols,maxRows} from '../dev/web/responsive.js';
import {touchKeys as controls,rowKey,keyPad,touchInput,bindTouch} from '../dev/web/touch.js';
import {encodeFrame,paintCells,paintImages} from '../dev/web/painter.js';
import {bindGamepad} from '../dev/web/gamepad.js';
import {touchPadConfig,renderTouchPad,bindTouchPad} from '../dev/web/touch-pad.js';
export {touchPadStyle} from '../dev/web/touch-pad-style.js';
import {pageServices} from './page-services.js';
import {runApp} from '../runtime/index.js';
import {createSettings} from '../services/settings.js';
import {TerminalSession} from '../session/index.js';
import {sessionReader} from '../session/plain.js';
import {presentation} from '../session/presentation.js';

const named = {ArrowLeft:'left',ArrowRight:'right',ArrowDown:'down',ArrowUp:'up',Enter:'enter',
  Escape:'escape',Tab:'tab',Backspace:'backspace',Delete:'delete',Insert:'insert',Home:'home',
  End:'end',PageDown:'pagedown',PageUp:'pageup'};
const character = ch => ({name:'char',ch});
const pasteLimit = 8192;

/** Translate a browser key. Undefined leaves the browser's own shortcut alone. */
export function browserKey({key,ctrlKey,shiftKey,altKey,metaKey,isComposing}) {
  if (isComposing || altKey || metaKey) return;
  const lower = key.toLowerCase();
  if (ctrlKey) {
    // Copy, paste, reload, new tab, close and zoom belong to the browser.
    if (shiftKey || !/^[a-z]$/.test(lower) || 'cvrtwn'.includes(lower)) return;
    return {name:lower,ctrl:true};
  }
  const name = named[key] ?? (/^F([1-9]|1[0-2])$/.test(key) ? lower : undefined);
  if (name === 'tab' && shiftKey) return {name:'backtab',shift:true};
  if (name) return shiftKey && /^(up|down|left|right|home|end)$/.test(name) ? {name,shift:true} : {name};
  if ([...key].length === 1) return character(key);
}

/** Choose a grid for a box in CSS pixels. Small screens shrink cells to keep minCols. */
export function gridSize(width,height,{cellWidth = 10,minCols = 40,minRows = 14} = {}) {
  const cols = Math.max(minCols,Math.min(maxCols,Math.floor(width/cellWidth)));
  // A box that has not been laid out yet has no size.
  const cell = Math.min(cellWidth,width/cols) || cellWidth;
  const rows = Math.max(minRows,Math.min(maxRows,Math.floor(height/(cell*1.9))));
  return {cols,rows};
}

/** Settings adapter over localStorage. Refuses a write when another tab got there first. */
export function pageStorage(prefix,storage = globalThis.localStorage) {
  return {
    load:key => storage.getItem(prefix+key) ?? undefined,
    save(key,previous,value) {
      if ((storage.getItem(prefix+key) ?? undefined) !== previous) return false;
      try { storage.setItem(prefix+key,value); return true; }
      catch { return false; } // Full, or blocked by the browser.
    },
  };
}
function pageSettings(id) {
  let adapter;
  // Merely reading localStorage throws in some private or embedded pages.
  try { adapter = pageStorage('taf:',localStorage); adapter.load('probe'); }
  catch { adapter = undefined; }
  return createSettings({adapter,maxBytes:262144}).open({tenant:'page',app:id,user:'visitor',kind:'data'});
}

export function mount(app,{root,id = 'app',services = {},touchKeys,touchPad,multiTouch,gamepad,audio,pixels = true,midi=false,share=false,cellWidth,minCols,minRows,onExit,onError} = {}) {
  const document = root.ownerDocument, window = document.defaultView;
  const part = name => root.querySelector('[data-taf='+name+']');
  const canvas = part('screen'), reading = part('reading'), live = part('live'), typing = part('typing');
  const context = canvas.getContext('2d',{alpha:false});
  if (!context) throw Error('A 2D canvas is unavailable in this browser.');
  const boot = part('boot');
  const listeners = new AbortController(), {signal} = listeners;
  const on = (target,type,listener,options) => target.addEventListener(type,listener,{signal,...options});

  const touch = multiTouch===true ? touchInput() : undefined;
  const row = part('keys'), layout = touchPadConfig(touchPad), keys = controls(touchKeys);
  // Keep the original DOM for a later mount that has no custom controls.
  const original = row && (layout || keys) ? [...row.childNodes] : undefined;
  const className = layout ? 'touch-pad' : 'custom';
  const addClass = original && !row.classList.contains(className);
  // Measure with the actual controls in place. The exported file keeps inert
  // keys hidden if its viewer never executes the bundle.
  if (boot && row) row.hidden = false;
  const groups = row && layout && renderTouchPad(row,layout);
  if (original && !groups) {
    const type=original.find(button=>button.dataset?.tafKey==='type');
    row.replaceChildren(...keys.map(({key,label})=>{
      const button=document.createElement('button');
      button.type='button';
      button.dataset.tafKey=key;
      button.textContent=label;
      return button;
    }));
    if (type) row.append(type);
  }
  if (addClass) row.classList.add(className);
  let frame, painted, paintedDpr, blink = true, paintedBlink, delivered = true, closed = false;
  // Size the backing store and the app's pixel grid from one measurement.
  // clientWidth would round fractional CSS sizes before scaling by DPR.
  function measure() {
    const {width,height} = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    return {grid:gridSize(width,height,{cellWidth,minCols,minRows}),dpr,
      width:Math.round(width*dpr),height:Math.round(height*dpr)};
  }
  let size = measure();
  const wire = Object.assign(new EventEmitter(),{
    cells:true,...size.grid,closed:false,
    // One frame in flight. The session keeps only the newest while we paint.
    write(next) {
      frame = encodeFrame(next);
      if (touch) frame.multiTouch = true;
      delivered = false;
      schedule();
      return false;
    },
    close() { if (!this.closed) { this.closed = true; this.emit('close'); } },
  });
  // Bitmaps keep their pixels here. Report the real size of a cell, so an app
  // can render at the detail this screen has.
  if (pixels) Object.defineProperty(wire,'pixels',{get() {
    return {width:size.width/wire.cols,height:size.height/wire.rows};
  }});
  let buffers;
  const drained = () => { if (!delivered) { delivered = true; queueMicrotask(() => wire.emit('drain')); } };
  function paint() {
    if (!frame || closed) return;
    // A scheduled frame can arrive after rotation. Keep the previous canvas
    // at its original aspect until a frame for the new grid is available.
    if (frame.cols!==wire.cols || frame.rows!==wire.rows) return drained();
    const {dpr,width,height} = size;
    if (width && height) {
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; painted = undefined; }
      paintCells(context,frame,{before:paintedDpr === dpr ? painted : undefined,blink,blinkChanged:blink !== paintedBlink,dpr});
      if (frame.images || buffers?.length) buffers = paintImages(context,frame,buffers,(w,h) => Object.assign(document.createElement('canvas'),{width:w,height:h}));
      if (boot && !boot.hidden) {
        boot.hidden = true;
        root.removeAttribute?.('data-taf-pending');
      }
      painted = frame; paintedDpr = dpr; paintedBlink = blink;
    }
    drained();
  }
  // An embedded page can be visible while its animation frames are suspended.
  // Race one deadline against the pending frame, including the first paint.
  // A late callback must never consume the next frame's acknowledgement.
  let cancelPaint;
  const schedule = frameScheduler(run => {
    if (closed) return;
    let pending=true, ticket;
    // Leave room for a normal 30 Hz display, but keep the fallback
    // responsive enough for action clips lasting only a few ticks.
    const timer=setTimeout(fire,document.hidden ? 100 : 35);
    function cancel() {
      pending=false;
      clearTimeout(timer);
      if (ticket!==undefined) window.cancelAnimationFrame?.(ticket);
    }
    function fire() {
      if (!pending) return;
      cancel();
      run();
    }
    cancelPaint=cancel;
    if (!document.hidden) ticket=window.requestAnimationFrame?.(fire);
  },paint);

  const read = sessionReader();
  let spoken;
  function onSemantics(items) {
    const {text,announcement} = read(items);
    const language = items.find(item => item.focused)?.language ?? items.find(item => item.language)?.language ?? 'en';
    if (reading.textContent !== text) reading.textContent = text;
    reading.lang = live.lang = language;
    if (!announcement) return;
    clearTimeout(spoken);
    live.textContent = '';
    spoken = setTimeout(() => { live.textContent = announcement; },120);
  }
  const session = new TerminalSession(wire,{mouse:true,keyPhases:true,onSemantics});
  const output=presentation.get(session);
  output.localCanvas=true;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) output.reduced = true;

  // Sound needs a gesture, and a hidden page gives it up. Ask on every one.
  // Safari on a phone ignores a finger landing and accepts it lifting.
  const wake = () => { audio?.start(); };
  function send(message) {
    if (closed) return;
    if (message.type === 'keys') for (const key of message.keys) wire.emit('key',key);
    else if (message.type==='touch') touch?.receive(message.event);
    else wire.emit('pointer',message.event);
  }
  const visible = () => painted?.cols === wire.cols && painted.rows === wire.rows ? painted : undefined;
  const physical = actionKeys(visible,send), focus = () => canvas.focus({preventScroll:true});
  on(canvas,'pointerdown',() => { wake(); focus(); },{capture:true});
  for (const type of ['pointerup','touchend']) {
    on(canvas,type,wake,{capture:true});
    if (row) on(row,type,wake,{capture:true});
  }
  bindMouse(canvas,visible,send,{signal});
  const cancelTouches = touch && bindTouch(canvas,visible,send,{signal});
  const controller=bindGamepad(canvas,gamepad,physical,visible,{signal});
  const activate=()=>{ wake(); focus(); };
  const pad=keyPad(physical,send,activate,signal);
  const game=groups && bindTouchPad(groups,physical,visible,send,activate,signal);
  const resetPad=()=>{ pad.reset(); game?.reset(); };
  const cancel=()=>{ resetPad(); physical.cancel(); cancelTouches?.(); };
  const press = event => {
    const key = browserKey(event);
    if (!key) return;
    event.preventDefault();
    wake();
    physical.down(event,key);
  };
  on(canvas,'keydown',press);
  on(typing,'keydown',event => { if (event.key.length > 1) press(event); });
  on(document,'keyup',physical.up);
  on(canvas,'blur',cancel);
  on(window,'blur',cancel);
  on(window,'pagehide',cancel);
  on(document,'visibilitychange',() => { if (document.hidden) cancel(); else { painted = undefined; schedule(); } });
  on(document,'paste',event => {
    if (event.target !== canvas && event.target !== typing) return;
    event.preventDefault();
    const text = event.clipboardData.getData('text/plain');
    if (text && text.length <= pasteLimit) session.post({name:'paste',text});
    else if (text) live.textContent = 'That is too long to paste.';
  });
  // Soft keyboards report text, not keys.
  on(typing,'input',event => {
    if (event.isComposing) return;
    const keys = [...typing.value].filter(ch => !/[\x00-\x1f\x7f-\x9f]/.test(ch)).map(character);
    typing.value = '';
    if (keys.length) send({type:'keys',keys});
  });
  on(typing,'compositionend',() => typing.dispatchEvent(new window.Event('input')));
  for (const button of root.querySelectorAll('[data-taf-key]')) {
    if (game && row.contains(button)) continue;
    const name = button.dataset.tafKey;
    if (name==='type') on(button,'click',()=>{ wake(); typing.focus(); });
    else pad.bind(button,rowKey(name));
  }

  function resize() {
    if (closed) return;
    const before = size;
    size = measure();
    const next = size.grid;
    // A fixed grid can still gain or lose pixels. Ask the app to choose a
    // new source resolution even for a static view with no animation loop.
    if (next.cols !== wire.cols || next.rows !== wire.rows ||
        (pixels && (before.width !== size.width || before.height !== size.height))) {
      controller?.reset();
      resetPad();
      physical.reset();
      cancelTouches?.();
      Object.assign(wire,next);
      wire.emit('resize',next);
    }
    schedule();
  }
  const observer = new window.ResizeObserver(resize);
  observer.observe(canvas);
  // Moving a window between displays can change DPR without a CSS resize.
  function watchScale() {
    const query = window.matchMedia('(resolution: ' + size.dpr + 'dppx)');
    if (query.addEventListener) on(query,'change',() => { resize(); watchScale(); },{once:true});
  }
  watchScale();
  on(window,'resize',resize);
  const timer = setInterval(() => {
    if (frame?.cursor.visible || frame?.styles.some(style => style[3]&16)) { blink = !blink; schedule(); }
  },520);
  on(canvas,'contextrestored',() => { painted = undefined; schedule(); });

  function close() {
    if (closed) return;
    closed = true;
    listeners.abort();
    resetPad();
    physical.reset();
    touch?.close();
    if (original) row.replaceChildren(...original);
    if (addClass) row.classList.remove(className);
    observer.disconnect();
    clearInterval(timer);
    clearTimeout(spoken);
    cancelPaint?.();
    audio?.close?.();
    session.close();
  }
  focus();
  // Some browser builds report POSIX suffixes such as en-US@posix.
  // Normalize the browser hint only. Explicit host locale settings win.
  let locale='en';
  try {
    const hint=window.navigator.language.split(/[.@]/,1)[0].replaceAll('_','-');
    locale=Intl.getCanonicalLocales(hint)[0] || locale;
  } catch { /* Unsupported browser hint. */ }
  const extras=pageServices({part,window,document,signal,on,id,midi:midi===true,share:share===true,wake,focus});
  const provided = {page:true,...extras,locale,...(controller && {gamepad:controller.service}),...(touch && {touch:touch.service}),data:pageSettings(id),...(audio && {audio:audio.service}),...services};
  const done = runApp(session,app,provided).then(result => {
    if (closed) return;
    paint();
    close();
    onExit?.(result);
  },error => {
    if (closed) return; // Closing the page's session is not a crash.
    close();
    if (onError) onError(error); else throw error;
  });
  return {close,done,focus};
}

/** The generated page. Shows its own ending, so a finished app is never a dead canvas. */
export function start(app,{root,createAudio,...options}) {
  const notice = root.querySelector('[data-taf=notice]'), message = notice.querySelector('p'), again = notice.querySelector('button');
  function open() {
    notice.hidden = true;
    let audio;
    try { audio = createAudio?.(); }
    catch (error) { console.warn('TAF: this page is silent. '+error.message); }
    const ended = text => {
      const boot = root.querySelector('[data-taf=boot]');
      if (boot) boot.hidden = true;
      root.removeAttribute?.('data-taf-pending');
      message.textContent = text;
      notice.hidden = false;
      again.focus();
    };
    mount(app,{root,audio,...options,onExit:() => ended('Session ended.'),
      onError(error) { console.error(error); ended('The app stopped. '+error.message); }});
  }
  again.addEventListener('click',open);
  open();
}
